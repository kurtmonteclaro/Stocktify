import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {parseRestockInput} from '../lib/restock'
import {embedded,one,rows} from '../lib/db'
import {customerOrder,customerStatus,deliver,reserve,saveProduct} from '../lib/commerce'

test('parseRestockInput auto-detects quantity from pasted stock codes and quantity text', () => {
  const lines = parseRestockInput('CODE-001\nCODE-002\n\nCODE-003\n')
  assert.equal(lines.mode, 'codes')
  assert.equal(lines.qty, 3)
  assert.equal(lines.duplicates, 0)
  assert.deepEqual(lines.codes, ['CODE-001', 'CODE-002', 'CODE-003'])

  const dupes = parseRestockInput('KEY-A\nKEY-B\nKEY-A')
  assert.equal(dupes.mode, 'codes')
  assert.equal(dupes.qty, 3)
  assert.equal(dupes.duplicates, 1)

  const csvCodes = parseRestockInput('C-1, C-2, C-3, C-4')
  assert.equal(csvCodes.mode, 'codes')
  assert.equal(csvCodes.qty, 4)
  assert.deepEqual(csvCodes.codes, ['C-1', 'C-2', 'C-3', 'C-4'])

  const suffixQty = parseRestockInput('Divine Orb x 25')
  assert.equal(suffixQty.mode, 'quantity')
  assert.equal(suffixQty.qty, 25)

  const prefixQty = parseRestockInput('12x Steam Wallet')
  assert.equal(prefixQty.mode, 'quantity')
  assert.equal(prefixQty.qty, 12)

  const multiLineQty = parseRestockInput('Divine Orb x 5\nDivine Orb x 7')
  assert.equal(multiLineQty.mode, 'quantity')
  assert.equal(multiLineQty.qty, 12)

  const labelQty = parseRestockInput('Qty: 18')
  assert.equal(labelQty.mode, 'quantity')
  assert.equal(labelQty.qty, 18)

  const unitsQty = parseRestockInput('30 units')
  assert.equal(unitsQty.mode, 'quantity')
  assert.equal(unitsQty.qty, 30)

  const hexCode = parseRestockInput('0x123456\nABCD-1234-XY99')
  assert.equal(hexCode.mode, 'codes')
  assert.equal(hexCode.qty, 2)
})

test('resellers only see available stock and keep separate payment QR settings from admin', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role) values($1,'Admin','admin@test.local','ADMIN'),($2,'Reseller One','r1@test.local','RESELLER')",
    [admin, reseller],
  )

  const inStock = await db.tx((q) =>
    saveProduct(q, {
      name: 'Divine Orb',
      game: 'Path of Exile 2',
      category: 'Currency',
      subtype: 'Standard',
      description: '',
      cost: 1000,
      price: 1500,
      threshold: 5,
      qty: 2,
      raw: 'ORB-1\nORB-2',
    }),
  )
  await db.tx((q) =>
    saveProduct(q, {
      name: 'Empty Voucher',
      game: 'Steam',
      category: 'Digital Voucher',
      subtype: 'Standard',
      description: '',
      cost: 500,
      price: 800,
      threshold: 5,
      qty: 0,
      raw: '',
    }),
  )

  const resellerCatalog = await rows(
    db,
    `select p.id, p.name, count(i.id) filter(where state='Available')::int available
     from products p
     left join inventory_items i on i.product_id=p.id
     where not p.archived
     group by p.id
     having count(i.id) filter(where state='Available') > 0`,
  )
  assert.equal(resellerCatalog.length, 1)
  assert.equal(resellerCatalog[0].id, inStock.id)

  const adminQr = `${admin}/qr/${randomUUID()}.png`
  const resellerQr = `${reseller}/qr/${randomUUID()}.png`

  await db.query(
    "insert into payment_settings(owner_id,enabled,gcash_name,gcash_number,gcash_qr) values($1,true,'Admin Shop','09170000001',$2)",
    [admin, adminQr],
  )
  await db.query(
    "insert into payment_settings(owner_id,enabled,gcash_name,gcash_number,gcash_qr) values($1,true,'Reseller Shop','09170000002',$2)",
    [reseller, resellerQr],
  )

  const merchantRow = await one(
    db,
    "select s.gcash_qr from payment_settings s join profiles p on p.id=s.owner_id where p.role='ADMIN' and s.enabled",
  )
  const selfRow = await one(db, 'select gcash_qr from payment_settings where owner_id=$1', [reseller])
  assert.equal(merchantRow.gcash_qr, adminQr)
  assert.equal(selfRow.gcash_qr, resellerQr)
  assert.notEqual(merchantRow.gcash_qr, selfRow.gcash_qr)

  const { order } = await db.tx((q) =>
    reserve(q, reseller, { product: inStock.id, qty: 2, method: 'Manual GCash', request: randomUUID() }),
  )
  assert.equal(order.recipient.gcash_qr, adminQr)

  await db.query("update purchase_orders set status='Pending Verification' where id=$1", [order.id])
  await db.query("update payments set reference='GCASH-9988', status='Pending Verification' where order_id=$1", [order.id])

  assert.equal((await rows(db, 'select * from reseller_inventory where owner_id=$1', [reseller])).length, 0)

  await db.tx(async (q) => deliver(q, await one(q, 'select * from purchase_orders where id=$1 for update', [order.id]), null))

  const transferred = await rows(db, 'select * from reseller_inventory where owner_id=$1', [reseller])
  assert.equal(transferred.length, 2)

  const sale = await db.tx((q) =>
    customerOrder(q, reseller, {
      request: randomUUID(),
      product: inStock.id,
      qty: 1,
      price: 2000,
      discount: 0,
      buyer: 'End Customer',
      method: 'GCash',
      instructions: 'Pay via reseller QR',
      notes: '',
    }),
  )
  await db.tx((q) => customerStatus(q, reseller, sale.id, 'Paid', 'CUST-REF-1'))
  await db.tx((q) => customerStatus(q, reseller, sale.id, 'Completed', ''))

  const remaining = await rows(
    db,
    "select * from reseller_inventory where owner_id=$1 and state='Available'",
    [reseller],
  )
  assert.equal(remaining.length, 1)
})
