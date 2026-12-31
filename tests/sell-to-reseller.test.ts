import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {embedded,one,rows} from '../lib/db'
import {addTestStock,confirmPayment,customerOrder,savePoDefaults,saveProduct,sellToReseller,reserve,setResellerPrice,undoOrder} from '../lib/commerce'
import {snapshot} from '../lib/snapshot'

async function setup() {
  const db = await embedded()
  const [admin, eva, tester] = [randomUUID(), randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,is_tester) values($1,'Admin','a@test.local','ADMIN',false),($2,'Eva','e@test.local','RESELLER',false),($3,'Tester','t@test.local','RESELLER',true)",
    [admin, eva, tester],
  )
  const product = await db.tx((q) =>
    saveProduct(q, { name: 'Key', game: 'POE 2', category: 'Game Key', subtype: 'Key', description: '', cost: 5000, price: 8000, threshold: 0, qty: 6, raw: 'K1\nK2\nK3\nK4\nK5\nK6' }),
  )
  const sale = (more: object = {}) => ({ request: randomUUID(), reseller: eva, product: product.id, qty: 2, price: 7500, method: 'Cash', paid: false, ...more })
  const sell = (input: object, who = admin) => db.tx((q) => sellToReseller(q, who, input))
  const available = async () => (await one(db, "select count(*)::int n from inventory_items where product_id=$1 and state='Available'", [product.id]))!.n
  return { db, admin, eva, tester, product, sale, sell, available }
}

test('Admin sells straight to a reseller: units land in their stock, revenue only once paid', async () => {
  const { db, admin, eva, product, sale, sell, available } = await setup()
  const request = sale()
  const { id } = await sell(request)
  assert.equal((await sell(request)).id, id, 'a repeated click does not sell twice')
  assert.equal(await available(), 4)
  const held = await rows(db, 'select state,price from reseller_inventory where owner_id=$1 and order_id=$2', [eva, id])
  assert.deepEqual(held, [{ state: 'Available', price: 7500 }, { state: 'Available', price: 7500 }])
  const order = (await one(db, 'select * from purchase_orders where id=$1', [id]))!
  const payment = async (o: string) => (await one(db, 'select status from payments where order_id=$1', [o]))!.status
  const revenue = async (o: string) => (await rows(db, 'select revenue::int revenue,cost::int cost from transactions where purchase_id=$1', [o]))
  assert.equal(order.status, 'Completed')
  assert.equal(await payment(id), 'Unpaid')
  assert.deepEqual(await revenue(id), [])
  await db.tx((q) => confirmPayment(q, order))
  assert.deepEqual(await revenue(id), [{ revenue: 15000, cost: 10000 }])

  const paid = await sell(sale({ qty: 1, paid: true, method: 'GCash' }))
  assert.equal(await payment(paid.id), 'Paid')
  assert.deepEqual(await revenue(paid.id), [{ revenue: 7500, cost: 5000 }])

  // The reseller can sell on what she received, and an untouched sale can be undone while testing.
  await db.tx((q) => customerOrder(q, eva, { request: randomUUID(), product: product.id, qty: 1, price: 9000, discount: 0, buyer: 'Buyer', method: 'Cash', instructions: '', notes: '' }))
  await db.tx((q) => undoOrder(q, paid.id))
  assert.equal(await available(), 4)
  await assert.rejects(sell(sale({ qty: 5 })), /Insufficient/)
  await assert.rejects(sell(sale(), eva), /Access denied/)
  assert.equal(await available(), 4)
})

test('Direct sales keep testers on test stock and real resellers on real stock', async () => {
  const { db, tester, product, sale, sell, available } = await setup()
  const copy = await db.tx((q) => addTestStock(q, { product: product.id, qty: 2 }))
  await assert.rejects(sell(sale({ reseller: tester })), /test stock/)
  await assert.rejects(sell(sale({ product: copy.id })), /unavailable/)
  await sell(sale({ reseller: tester, product: copy.id }))
  assert.equal(await available(), 6)
})

test('Saved price and quantity limits belong to one seller and are enforced', async () => {
  const { db, admin, eva, product, sale, sell } = await setup()
  const save = (who: string, minQty: number, maxQty: number | null) => db.tx((q) => savePoDefaults(q, who, { product: product.id, sellPrice: 9900, minQty, maxQty }))
  await assert.rejects(save(admin, 5, 2), /cannot be more/)
  await save(admin, 2, 3)
  await assert.rejects(sell(sale({ qty: 1 })), /minimum for this item is 2/)
  await assert.rejects(sell(sale({ qty: 4 })), /maximum for this item is 3/)
  await sell(sale({ qty: 3 }))
  const order = (who: string, qty: number) => db.tx((q) => customerOrder(q, who, { request: randomUUID(), product: product.id, qty, price: 9900, discount: 0, buyer: 'Buyer', method: 'Cash', instructions: '', notes: '' }))
  await assert.rejects(order(admin, 1), /minimum/)
  await order(eva, 1)
  await save(admin, 1, null)
  await order(admin, 1)
  assert.equal((await one(db, 'select price from products where id=$1', [product.id]))!.price, 8000, 'the reseller buying price is not changed')
})

test('A preset price belongs to one reseller, applies when they buy, and can be reset', async () => {
  const { db, admin, eva, product } = await setup()
  const other = randomUUID()
  await db.query("insert into profiles(id,name,email,role) values($1,'Other','o@test.local','RESELLER')", [other])
  const set = (id: string, price: number | null) => db.tx((q) => setResellerPrice(q, { id, product: product.id, price }))
  const paysFor = async (who: string) => Number((await db.tx((q) => reserve(q, who, { product: product.id, qty: 1, method: 'GCash', request: randomUUID() }))).order.total)
  await set(eva, 7000)
  await set(eva, 7200)
  assert.equal(await paysFor(eva), 7200)
  assert.equal(await paysFor(other), 8000)
  await set(eva, null)
  assert.equal(await paysFor(eva), 8000)
  await assert.rejects(set(admin, 7000), /Reseller unavailable/)
})

test('Each reseller sees only their own price for an item', async () => {
  const { db, admin, eva, product } = await setup()
  ;(globalThis as any).stockpulse = Promise.resolve(db)
  const [bea, cara] = [randomUUID(), randomUUID()]
  await db.query("insert into profiles(id,name,email,role) values($1,'Bea','b@test.local','RESELLER'),($2,'Cara','c@test.local','RESELLER')", [bea, cara])
  await db.tx((q) => setResellerPrice(q, { id: eva, product: product.id, price: 7000 }))
  await db.tx((q) => setResellerPrice(q, { id: bea, product: product.id, price: 9000 }))
  const view = async (id: string) => snapshot(await one(db, 'select * from profiles where id=$1', [id]))
  for (const [who, price] of [[eva, 7000], [bea, 9000], [cara, 8000]] as const) {
    const seen = await view(who)
    assert.deepEqual(seen.products.map((p: any) => p.price), [price])
    assert.deepEqual(seen.pricing, [], 'other resellers\' prices are never sent')
  }
  const a = await view(admin)
  assert.equal(a.products[0].price, 8000)
  assert.equal(a.pricing.length, 2)
})
