import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {embedded,one,rows} from '../lib/db'
import {action} from '../lib/actions'
import {approveReseller,declineReseller,reserve,saveProduct,searchChatUsers,sellToReseller,setAccountRole} from '../lib/commerce'
import {snapshot} from '../lib/snapshot'

async function setup() {
  const db = await embedded()
  ;(globalThis as any).stockpulse = Promise.resolve(db)
  const [admin, admin2, old, fresh] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,role_confirmed) values($1,'Admin','a@test.local','ADMIN',true),($2,'Admin 2','a2@test.local','ADMIN',true),($3,'Old','o@test.local','RESELLER',true),($4,'Fresh','f@test.local','CUSTOMER',false)",
    [admin, admin2, old, fresh],
  )
  const make = (name: string) => db.tx((q) => saveProduct(q, { name, game: 'POE 2', category: 'Game Key', subtype: name, description: '', cost: 5000, price: 8000, threshold: 0, qty: 4, raw: [1, 2, 3, 4].map((n) => name + n).join('\n') }))
  const [a, b] = [await make('A'), await make('B')]
  const user = (id: string) => one(db, 'select * from profiles where id=$1', [id])
  const titles = async (id: string) => (await rows(db, 'select title from notifications where owner_id=$1', [id])).map((n) => n.title)
  return { db, admin, admin2, old, fresh, a, b, user, titles }
}

test('A new reseller is locked out until Admin accepts them with prices, and both sides are notified', async () => {
  const { db, admin, admin2, old, fresh, a, b, user, titles } = await setup()
  await db.tx((q) => setAccountRole(q, fresh, 'RESELLER', 'Fresh Store'))
  await db.tx((q) => setAccountRole(q, fresh, 'RESELLER'))
  assert.equal((await user(fresh)).approval, 'pending')
  for (const id of [admin, admin2]) assert.equal((await titles(id)).filter((t) => t === 'New reseller registration').length, 1)

  const buy = (who: string) => db.tx((q) => reserve(q, who, { product: a.id, qty: 1, method: 'GCash', request: randomUUID() }))
  await assert.rejects(buy(fresh), /not approved/)
  await assert.rejects(snapshot(await user(fresh)), /not approved/)
  await assert.rejects(action(await user(fresh), 'chatSend', { roomType: 'group', body: 'hi' }), /not approved/)
  await assert.rejects(db.tx((q) => sellToReseller(q, admin, { request: randomUUID(), reseller: fresh, product: a.id, qty: 1, price: 8000, method: 'Cash', paid: false })), /not approved/)
  assert.deepEqual(await db.tx((q) => searchChatUsers(q, old, 'Fresh')), [])
  await buy(old)

  await assert.rejects(action(await user(old), 'approveReseller', { id: fresh, prices: [] }), /Access denied/)
  await assert.rejects(action(await user(admin), 'approveReseller', { id: fresh, prices: [{ product: a.id, price: 5 }] }))
  assert.equal((await user(fresh)).approval, 'pending', 'a wrong price does not half-approve')
  await action(await user(admin), 'approveReseller', { id: fresh, prices: [{ product: a.id, price: 7000 }] })
  const seen = await snapshot(await user(fresh))
  assert.deepEqual(seen.products.map((p: any) => [p.id, p.price]), [[a.id, 7000], [b.id, 8000]])
  assert.ok((await titles(fresh)).includes('Reseller account approved'))
  for (const id of [admin, admin2]) assert.ok((await titles(id)).includes('Reseller approved'))
  await assert.rejects(db.tx((q) => approveReseller(q, { id: fresh, prices: [] })), /already approved/)
  await buy(fresh)
})

test('Declined resellers stay locked out when they apply again, until Admin accepts them', async () => {
  const { db, fresh, user } = await setup()
  await db.tx((q) => setAccountRole(q, fresh, 'RESELLER'))
  await db.tx((q) => declineReseller(q, { id: fresh }))
  await db.tx((q) => setAccountRole(q, fresh, 'CUSTOMER'))
  await db.tx((q) => setAccountRole(q, fresh, 'RESELLER'))
  assert.equal((await user(fresh)).approval, 'declined')
  await db.tx((q) => approveReseller(q, { id: fresh, prices: [] }))
  assert.equal((await user(fresh)).approval, 'approved')
})

test('Only Admin receives the online status of resellers', async () => {
  const { db, admin, old, fresh, user } = await setup()
  await db.query("update profiles set role_confirmed=true where id=$1", [fresh])
  const online = async () => (await snapshot(await user(admin))).resellers.find((r: any) => r.id === old).online
  assert.equal(await online(), false)
  const mine = await snapshot(await user(old))
  assert.equal(await online(), true)
  for (const view of [mine, await snapshot(await user(fresh))]) {
    assert.deepEqual(view.resellers, [])
    assert.doesNotMatch(JSON.stringify({ ...view, user: {} }), /last_seen|"online"/)
  }
  await db.query("update profiles set last_seen_at=now()-interval '1 minute' where id=$1", [old])
  assert.equal(await online(), false)
})

test('Sending stock in chat delivers it once and posts the order in that conversation', async () => {
  const { db, admin, old, a, user } = await setup()
  const sale = { request: randomUUID(), reseller: old, product: a.id, qty: 2, price: 7500, method: 'Cash', paid: false }
  const { id } = (await action(await user(admin), 'sendStockInChat', sale)) as any
  await action(await user(admin), 'sendStockInChat', sale)
  const view = await snapshot(await user(old))
  assert.equal(view.stock.length, 2)
  assert.deepEqual(view.chatMessages.map((m: any) => [m.order_id, m.body]), [[id, 'Sent you 2 × A']])
  await assert.rejects(action(await user(old), 'sendStockInChat', sale), /Access denied/)
})

test('The sign-up trigger marks new resellers as pending and keeps existing accounts approved', async () => {
  const { db, admin, old, user, titles } = await setup()
  await db.exec!('create schema auth; create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb); create function public.on_signup() returns trigger language plpgsql as $$ begin return new; end $$;')
  await db.exec!(await readFile('supabase/migrations/022_reseller_approval.sql', 'utf8'))
  await db.exec!('create trigger t after insert on auth.users for each row execute function public.on_signup()')
  const [r, c, x] = [randomUUID(), randomUUID(), randomUUID()]
  for (const [id, meta] of [[r, { name: 'R', role: 'RESELLER', store_name: 'Shop' }], [c, { name: 'C', role: 'CUSTOMER' }], [x, { name: 'X', role: 'ADMIN', approval: 'approved' }]] as const)
    await db.query('insert into auth.users values($1,$2,$3)', [id, id.slice(0, 8) + '@test.local', JSON.stringify(meta)])
  assert.deepEqual([(await user(r)).role, (await user(r)).approval, (await user(r)).store_name], ['RESELLER', 'pending', 'Shop'])
  assert.deepEqual([(await user(c)).role, (await user(c)).approval], ['CUSTOMER', 'approved'])
  assert.equal((await user(x)).role, 'CUSTOMER')
  assert.equal((await user(old)).approval, 'approved')
  await db.tx((q) => setAccountRole(q, r, 'RESELLER'))
  assert.equal((await titles(admin)).filter((t) => t === 'New reseller registration').length, 1, 'one notice per request')
})

test('Admin can cancel stock sent in chat only while the reseller still has all of it', async () => {
  const { db, admin, old, a, user, titles } = await setup()
  const as = async (who: string, op: string, input: unknown) => (await action(await user(who), op, input)) as any
  const send = async (paid: boolean, op = 'sendStockInChat') => (await as(admin, op, { request: randomUUID(), reseller: old, product: a.id, qty: 1, price: 7500, method: 'Cash', paid })).id
  const left = async () => (await one(db, "select count(*)::int n from inventory_items where product_id=$1 and state='Available'", [a.id]))!.n
  const env = process.env as Record<string, string | undefined>, before = env.NODE_ENV
  env.NODE_ENV = 'production'
  try {
    for (const paid of [false, true]) {
      const id = await send(paid)
      assert.equal(await left(), 3)
      await assert.rejects(as(old, 'cancelSentStock', { id }), /Access denied/)
      await as(admin, 'cancelSentStock', { id })
      assert.equal(await left(), 4)
      assert.equal((await one(db, 'select status from purchase_orders where id=$1', [id]))!.status, 'Cancelled')
      assert.equal((await rows(db, 'select 1 from transactions where purchase_id=$1', [id])).length, 0)
      assert.equal((await snapshot(await user(old))).stock.length, 0)
      await assert.rejects(as(admin, 'cancelSentStock', { id }), /already be cancelled/)
    }
    assert.ok((await titles(old)).includes('Order cancelled by Admin · stock returned'))
    const sold = await send(false)
    await db.query("update reseller_inventory set state='Sold' where order_id=$1", [sold])
    await assert.rejects(as(admin, 'cancelSentStock', { id: sold }), /already sold/)
    const other = await send(false, 'sellToReseller')
    await assert.rejects(as(admin, 'cancelSentStock', { id: other }), /sent through messages/)
    assert.equal(await left(), 2)
  } finally {
    env.NODE_ENV = before
  }
})
