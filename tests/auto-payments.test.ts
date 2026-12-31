import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {before, beforeEach, test} from 'node:test'
import {addTestStock, expire, release, reserve, saveProduct, setTester} from '../lib/commerce'
import {embedded, one, type Database} from '../lib/db'
import {applyEvent, autoPayFor, checkPayment, claimCheck, createQR, sweepPayments} from '../lib/paymongo'

let db: Database, real: string, fake: string
const tester = randomUUID(), regular = randomUUID()
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
const mode = (value: string) => {
  process.env.PAYMONGO_MODE = value
  process.env.PAYMONGO_SECRET_KEY = value === 'test' ? 'sk_test_x' : 'sk_live_x'
  process.env.PAYMONGO_WEBHOOK_SECRET = 'whsk_x'
}
const buy = (owner: string, product: string) => db.tx((q) => reserve(q, owner, { product, qty: 1, method: 'QR Ph', request: randomUUID() }))
const free = async (product: string) => Number((await one(db, "select count(*) n from inventory_items where product_id=$1 and state='Available'", [product])).n)
const status = async (id: string) => (await one(db, 'select status from purchase_orders where id=$1', [id])).status
const notices = async (id: string, title: string) => Number((await one(db, 'select count(*) n from notifications where body=$1 and title=$2', [id, title])).n)
const intent = (id: string, payments: unknown[], livemode = true) => async () => ({ id, attributes: { livemode, payments } })
const paid = (id: string, amount = 700) => ({ id, type: 'payment', attributes: { amount, currency: 'PHP', status: 'paid' } })
/** A real-stock order waiting for payment in live mode. */
async function waiting(name: string) {
  mode('live')
  const { order } = await buy(regular, real)
  await db.query("update payments set intent=$2,status='Awaiting Payment' where order_id=$1", [order.id, name])
  await db.query("update purchase_orders set status='Awaiting Payment' where id=$1", [order.id])
  return order
}

before(async () => {
  db = await embedded()
  for (const [id, name] of [[tester, 'Tester'], [regular, 'Regular'], [randomUUID(), 'Boss']])
    await db.query('insert into profiles(id,name,email,role,approval) values($1,$2,$3,$4,$5)', [id, name, name + '@example.test', name === 'Boss' ? 'ADMIN' : 'RESELLER', 'approved'])
  real = (await db.tx((q) => saveProduct(q, { name: 'Key', game: 'Game', category: 'Keys', subtype: 'Standard', description: '', cost: 300, price: 700, threshold: 1, qty: 20, raw: '' }))).id
  await db.tx((q) => setTester(q, { id: tester, tester: true }))
  fake = (await db.tx((q) => addTestStock(q, { product: real, qty: 5 }))).id
})
beforeEach(() => mode('test'))

test('only tester accounts can pay automatically until live mode', async () => {
  const before = await free(real)
  for (const m of ['test', 'trial', 'Live', '']) {
    mode(m)
    await assert.rejects(buy(regular, real), /still being tested/)
    await assert.rejects(buy(tester, real), /Product unavailable/)
    const { order } = await buy(tester, fake)
    await db.tx((q) => release(q, order, 'Cancelled'))
  }
  mode('live')
  await assert.rejects(buy(tester, fake), /cannot use automatic/)
  assert.equal(await free(real), before)
})

test('the payment choice shows up only for the right accounts and matching keys', () => {
  assert.equal(autoPayFor({ is_tester: true }), 'test')
  assert.equal(autoPayFor({ is_tester: false }), '')
  mode('trial')
  assert.equal(autoPayFor({ is_tester: true }), 'trial')
  mode('live')
  assert.equal(autoPayFor({ is_tester: true }), '')
  assert.equal(autoPayFor({ is_tester: false }), 'live')
  process.env.PAYMONGO_SECRET_KEY = 'sk_test_x'
  assert.equal(autoPayFor({ is_tester: false }), '')
})

test('test mode gives the test page and never keeps the real QR code', async () => {
  const post = (extra: object) => async (path: string) =>
    path === 'payment_intents' ? { id: 'pi_t' + Math.random(), attributes: { client_key: 'k' } } : path === 'payment_methods' ? { id: 'pm' } : { attributes: { next_action: { code: { image_url: png, ...extra } } } }
  const user = { name: 'T', email: 't@example.test' }
  const { order } = await buy(tester, fake)
  await createQR(order, user, Promise.resolve(db), post({ test_url: 'https://secure-authentication.paymongo.com/x' }))
  const saved = await one(db, 'select p.qr,o.recipient from payments p join purchase_orders o on o.id=p.order_id where o.id=$1', [order.id])
  assert.equal(saved.qr, null)
  assert.equal(saved.recipient.test_url, 'https://secure-authentication.paymongo.com/x')
  for (const extra of [{}, { test_url: 'https://evil.example/paymongo.com' }, { test_url: 'javascript:alert(1)' }]) {
    const next = (await buy(tester, fake)).order
    await assert.rejects(createQR(next, user, Promise.resolve(db), post(extra)), /test payment page/)
    await db.tx((q) => release(q, next, 'Cancelled'))
  }
  mode('trial')
  const trial = (await buy(tester, fake)).order
  await createQR(trial, user, Promise.resolve(db), post({}))
  assert.match((await one(db, 'select qr from payments where order_id=$1', [trial.id])).qr, /^data:image/)
})

test('a test payment can never release real stock', async () => {
  const order = await waiting('pi_guard')
  mode('test')
  const event = { data: { id: 'evt_guard', attributes: { type: 'payment.paid', livemode: false, data: { id: 'pay_guard', attributes: { payment_intent_id: 'pi_guard', amount: 700, currency: 'PHP', status: 'paid' } } } } }
  await assert.rejects(db.tx((q) => applyEvent(q, event, false)), /only release test stock/)
  await assert.rejects(checkPayment(db, order.id, intent('pi_guard', [paid('pay_guard')], false)), /only release test stock/)
  mode('live')
  await assert.rejects(checkPayment(db, order.id, intent('pi_guard', [paid('pay_guard')], false)), /environment/)
  assert.equal(await status(order.id), 'Awaiting Payment')
})

test('a missed message is found, delivered once, and a late message changes nothing', async () => {
  const order = await waiting('pi_missed')
  await checkPayment(db, order.id, intent('pi_missed', []))
  assert.equal(await status(order.id), 'Awaiting Payment')
  await assert.rejects(checkPayment(db, order.id, intent('pi_missed', [paid('pay_missed', 100)])), /do not match/)
  await assert.rejects(checkPayment(db, order.id, intent('pi_other', [paid('pay_missed')])), /environment/)
  await Promise.all([1, 2].map(() => checkPayment(db, order.id, intent('pi_missed', [paid('pay_missed')]))))
  await db.tx((q) => applyEvent(q, { data: { id: 'evt_late', attributes: { type: 'payment.paid', livemode: true, data: { id: 'pay_missed', attributes: { payment_intent_id: 'pi_missed', amount: 700, currency: 'PHP', status: 'paid' } } } } }, true))
  assert.equal(await status(order.id), 'Completed')
  assert.equal(await notices(order.id, 'Payment received'), 1)
  assert.equal(Number((await one(db, 'select count(*) n from reseller_inventory where order_id=$1', [order.id])).n), 1)
  assert.equal(Number((await one(db, 'select count(*) n from transactions where purchase_id=$1', [order.id])).n), 1)
})

test('orders that just ran out are checked before their stock is let go', async () => {
  await db.query("update purchase_orders set status='Cancelled' where status in ('Pending','Awaiting Payment')")
  await db.query('update payments set intent=null where provider_id is null')
  const good = await waiting('pi_good'), unpaid = await waiting('pi_unpaid'), down = await waiting('pi_down')
  await db.query("update purchase_orders set expires_at=now()-interval '1 minute' where id=any($1::text[])", [[good.id, unpaid.id, down.id]])
  assert.equal(await db.tx(expire), 0)
  const read = async (id: string) => {
    if (id === 'pi_down') throw Error('offline')
    return intent(id, id === 'pi_good' ? [paid('pay_good')] : [])()
  }
  assert.deepEqual(await sweepPayments(db, '1 hour', read), { checked: 3, failed: 1 })
  assert.deepEqual([await status(good.id), await status(unpaid.id), await status(down.id)], ['Completed', 'Expired', 'Awaiting Payment'])
  // Checked a moment ago, so open screens do not ask again.
  assert.equal((await sweepPayments(db, '1 hour', read)).checked, 0)
  assert.equal(await claimCheck(db, down.id), false)
  // If PayMongo stays unreachable the stock is still freed after the extra time.
  await db.query("update purchase_orders set expires_at=now()-interval '11 minutes' where id=$1", [down.id])
  assert.equal(await db.tx(expire), 1)
  await checkPayment(db, down.id, intent('pi_down', [paid('pay_down')]))
  assert.equal(await status(down.id), 'Payment Review')
  assert.equal(await notices(down.id, 'Late payment needs reconciliation'), 1)
})
