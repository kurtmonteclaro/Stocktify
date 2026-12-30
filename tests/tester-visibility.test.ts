import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {embedded,one} from '../lib/db'
import {addTestStock,confirmPayment,reserve,saveProduct} from '../lib/commerce'
import {getPublicCatalog} from '../lib/public-catalog'
import {snapshot} from '../lib/snapshot'

test('Test stock is visible only to testers and never counts in Admin figures', async () => {
  const db = await embedded()
  ;(globalThis as any).stockpulse = Promise.resolve(db)
  const [admin, tester, regular, customer] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,pre_approved,is_tester) values($1,'Admin','a@test.local','ADMIN',false,false),($2,'Tester','t@test.local','RESELLER',true,true),($3,'Regular','r@test.local','RESELLER',true,false),($4,'Customer','c@test.local','CUSTOMER',false,false)",
    [admin, tester, regular, customer],
  )
  const real = await db.tx((q) =>
    saveProduct(q, { name: 'Real Key', game: 'POE 2', category: 'Game Key', subtype: 'Key', description: '', cost: 5000, price: 8000, threshold: 0, qty: 2, raw: 'REAL-1\nREAL-2' }),
  )
  const copy = await db.tx((q) => addTestStock(q, { product: real.id, qty: 2 }))
  const view = async (id: string) => snapshot(await one(db, 'select * from profiles where id=$1', [id]))
  const ids = (list: any[]) => list.map((p) => p.id)

  for (const [who, product] of [[tester, copy.id], [regular, real.id]] as const) {
    const { order } = await db.tx((q) => reserve(q, who, { product, qty: 1, method: 'GCash', request: randomUUID(), finalize: true }))
    await db.tx((q) => confirmPayment(q, order))
  }

  assert.deepEqual(ids((await view(tester)).products), [copy.id])
  assert.deepEqual(ids((await view(regular)).products), [real.id])
  assert.deepEqual(ids(await getPublicCatalog()), [real.id])
  assert.deepEqual((await view(customer)).shopListings.map((l: any) => l.product_id), [real.id])

  const a = await view(admin)
  assert.deepEqual(ids(a.products), [real.id])
  assert.deepEqual(a.testProducts.map((p: any) => [p.id, p.available]), [[copy.id, 1]])
  const byOwner = (id: string) => a.orders.find((o: any) => o.owner_id === id)
  assert.equal(byOwner(tester).test, true)
  assert.equal(byOwner(tester).delivered, false)
  assert.equal(byOwner(regular).delivered, true)
})
