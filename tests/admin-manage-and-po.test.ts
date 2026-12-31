import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {AppError,embedded,one,rows} from '../lib/db'
import {customerOrder,customerStatus,deliver,releaseCustomerOrder,reserve,saveProduct,updateProductPrice} from '../lib/commerce'
process.env.PAYMONGO_MODE = 'live'

test('updateProductPrice enforces locked cost (403) and applies new sell price only to unsold stock', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role) values($1,'Admin','a@test.local','ADMIN'),($2,'Reseller','r@test.local','RESELLER')",
    [admin, reseller],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Divines',
      game: 'POE 2',
      category: 'Currency',
      subtype: 'Divines',
      description: '',
      cost: 10000,
      price: 15000,
      threshold: 2,
      minUnits: 1,
      maxUnits: 10,
      qty: 3,
      raw: '(CODE) div1 : pw1\n(CODE) div2 : pw2\n(CODE) div3 : pw3',
      formatCredentials: true,
    }),
  )

  // Sell 1 unit to reseller at original price (15000)
  const { order: oldOrder } = await db.tx((q) =>
    reserve(q, reseller, { product: prod.id, qty: 1, method: 'QR Ph', request: randomUUID() }),
  )
  await db.tx(async (q) => deliver(q, await one(q, 'select * from purchase_orders where id=$1 for update', [oldOrder.id]), 'pay_old'))

  // Attempting to overwrite cost in updateProductPrice MUST fail with 403
  await assert.rejects(
    db.tx((q) => updateProductPrice(q, { id: prod.id, price: 20000, cost: 5000 })),
    (err: unknown) => err instanceof AppError && err.status === 403,
  )

  // Update selling price to 20000
  const updated = await db.tx((q) => updateProductPrice(q, { id: prod.id, price: 20000 }))
  assert.equal(Number(updated.price), 20000)
  assert.equal(Number(updated.cost), 10000)

  // Previously sold order & historical transaction MUST remain at 15000 (profit = 5000)
  const oldTx = await one(db, 'select revenue, cost, revenue - cost profit from transactions where purchase_id=$1', [oldOrder.id])
  assert.equal(Number(oldTx.revenue), 15000)
  assert.equal(Number(oldTx.profit), 5000)

  // Unsold stock now sells at the new price (20000)
  const { order: newOrder } = await db.tx((q) =>
    reserve(q, reseller, { product: prod.id, qty: 1, method: 'QR Ph', request: randomUUID() }),
  )
  assert.equal(Number(newOrder.total), 20000)
})

test('Admin 3-stage Customer PO deducts inventory_items directly and releases labeled Delivery Card', async () => {
  const db = await embedded()
  const admin = randomUUID()
  await db.query(
    "insert into profiles(id,name,email,role,vouch_url) values($1,'Admin','admin@test.local','ADMIN','https://vouch.example.test/admin')",
    [admin],
  )

  const qr = await one(
    db,
    "insert into payment_qr_channels(owner_id,slot,label,account_name,account_number,qr_path,enabled) values($1,1,'GCash','Admin Shop','09170001111','',true) returning id",
    [admin],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'AION 2 – Key',
      game: 'AION 2',
      category: 'Game Key',
      subtype: 'Key',
      description: '',
      cost: 8000,
      price: 12000,
      threshold: 1,
      minUnits: 1,
      maxUnits: 10,
      qty: 2,
      raw: 'MTES-3LZB-Z66H-9XC6-7BBZ\nMTBT-FBNW-BPMN-ZJRN-D92D',
      formatCredentials: true,
    }),
  )

  const defaultInstr = 'Redeem your AION 2 key in the launcher.'
  await db.query('insert into reseller_instructions(owner_id,product_id,instructions) values($1,$2,$3)', [
    admin,
    prod.id,
    defaultInstr,
  ])

  // Stage 1: Admin creates Customer PO (Waiting for Payment)
  const co = await db.tx((q) =>
    customerOrder(q, admin, {
      request: randomUUID(),
      product: prod.id,
      qty: 1,
      price: 12000,
      discount: 1000,
      buyer: 'Direct Buyer',
      method: 'GCash (QR 1)',
      instructions: '',
      notes: 'Enjoy your game!',
      vouchUrl: '',
      qrChannelId: qr.id,
      stageFlow: true,
    }),
  )
  assert.equal(co.status, 'Waiting for Payment')
  assert.equal(Number(co.total), 11000)
  assert.equal(co.instructions, defaultInstr)
  assert.equal(co.vouch_url, 'https://vouch.example.test/admin')

  // Stage 2 -> Stage 3: Admin clicks PAID -> transitions to Delivering, marks inventory_items Sold, returns Delivery Card
  const card = await db.tx((q) => releaseCustomerOrder(q, admin, co.id, 'GCASH-555'))
  assert.equal(card.status, 'Delivering')
  assert.equal(card.codes.length, 1)
  assert.ok(['MTES-3LZB-Z66H-9XC6-7BBZ', 'MTBT-FBNW-BPMN-ZJRN-D92D'].includes(card.codes[0]))
  assert.equal(card.instructions, defaultInstr)
  assert.equal(card.notes, 'Enjoy your game!')
  assert.equal(card.vouch_url, 'https://vouch.example.test/admin')

  // Verify 1 item Sold, 1 Available, and profit = 11000 - 8000 = 3000
  const avail = await rows(db, "select * from inventory_items where product_id=$1 and state='Available'", [prod.id])
  assert.equal(avail.length, 1)
  const tx = await one(db, 'select revenue, cost, revenue - cost profit from transactions where customer_id=$1', [co.id])
  assert.equal(Number(tx.revenue), 11000)
  assert.equal(Number(tx.cost), 8000)
  assert.equal(Number(tx.profit), 3000)

  // Cancelling a second pending Admin PO returns the reserved item to Available
  const co2 = await db.tx((q) =>
    customerOrder(q, admin, {
      request: randomUUID(),
      product: prod.id,
      qty: 1,
      price: 12000,
      discount: 0,
      buyer: 'Buyer 2',
      method: 'Cash',
      instructions: '',
      notes: '',
      stageFlow: true,
    }),
  )
  await db.tx((q) => customerStatus(q, admin, co2.id, 'Cancelled', ''))
  const availAfterCancel = await rows(db, "select * from inventory_items where product_id=$1 and state='Available'", [prod.id])
  assert.equal(availAfterCancel.length, 1)
})
