import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {AppError,embedded,one,rows} from '../lib/db'
import {assertRole,roleHome,validatePublicSignupRole} from '../lib/rbac'
import {createSessionToken,hashPassword,isConfiguredAdminEmail,verifyAdminCredentials,verifyPasswordHash,verifySessionToken} from '../lib/session'
import {deliver,reserve,saveProduct,shopOrder,shopOrderCancel,shopOrderPay} from '../lib/commerce'
process.env.PAYMONGO_MODE = 'live'

test('public signup role whitelist rejects ADMIN (403) and invalid roles (400)', () => {
  assert.equal(validatePublicSignupRole('RESELLER'), 'RESELLER')
  assert.equal(validatePublicSignupRole('customer'), 'CUSTOMER')

  assert.throws(
    () => validatePublicSignupRole('ADMIN'),
    (err: unknown) => err instanceof AppError && err.status === 403,
  )
  assert.throws(
    () => validatePublicSignupRole('admin'),
    (err: unknown) => err instanceof AppError && err.status === 403,
  )
  assert.throws(
    () => validatePublicSignupRole('SUPERUSER'),
    (err: unknown) => err instanceof AppError && err.status === 400,
  )
  assert.throws(
    () => validatePublicSignupRole(''),
    (err: unknown) => err instanceof AppError && err.status === 400,
  )

  assert.equal(roleHome('ADMIN'), '/restock')
  assert.equal(roleHome('RESELLER'), '/reseller')
  assert.equal(roleHome('CUSTOMER'), '/shop')

  assert.throws(
    () => assertRole({ role: 'CUSTOMER' }, 'ADMIN'),
    (err: unknown) => err instanceof AppError && err.status === 403,
  )
  assert.throws(
    () => assertRole({ role: 'RESELLER' }, ['ADMIN', 'CUSTOMER']),
    (err: unknown) => err instanceof AppError && err.status === 403,
  )
})

test('fixed two-admin credentials and HMAC session tokens validate strictly', () => {
  const env = {
    NODE_ENV: 'production',
    AUTH_SECRET: '0123456789abcdef0123456789abcdef',
    ADMIN_EMAIL_1: 'owner1@stockpulse.test',
    ADMIN_PASSWORD_1: 'SuperSecretPass1!',
    ADMIN_EMAIL_2: 'owner2@stockpulse.test',
    ADMIN_PASSWORD_2: 'SuperSecretPass2!',
  }

  const a1 = verifyAdminCredentials('OWNER1@stockpulse.test', 'SuperSecretPass1!', env)
  const a2 = verifyAdminCredentials('owner2@stockpulse.test', 'SuperSecretPass2!', env)
  assert.equal(a1?.slot, 1)
  assert.equal(a1?.name, 'jazlasaleta')
  assert.equal(a2?.slot, 2)
  assert.equal(a2?.name, 'mirai')
  assert.equal(verifyAdminCredentials('owner1@stockpulse.test', 'WrongPass', env), null)
  assert.equal(verifyAdminCredentials('random@gmail.com', 'SuperSecretPass1!', env), null)

  const hashed = hashPassword('SuperSecretPass1!')
  assert.ok(hashed.startsWith('scrypt$'))
  assert.equal(verifyPasswordHash('SuperSecretPass1!', hashed), true)
  assert.equal(verifyPasswordHash('WrongPass', hashed), false)

  assert.equal(isConfiguredAdminEmail('owner1@stockpulse.test', env), true)
  assert.equal(isConfiguredAdminEmail('owner2@stockpulse.test', env), true)
  assert.equal(isConfiguredAdminEmail('other@gmail.com', env), false)

  const token = createSessionToken('user-123', 'ADMIN', env)
  const payload = verifySessionToken(token, env)
  assert.equal(payload?.sub, 'user-123')
  assert.equal(payload?.role, 'ADMIN')
  assert.equal(verifySessionToken(token + 'tampered', env), null)
})

test('database enforces max two ADMIN accounts and supports CUSTOMER shop orders', async () => {
  const db = await embedded()
  const admin1 = randomUUID()
  const admin2 = randomUUID()
  const admin3 = randomUUID()
  const reseller = randomUUID()
  const customer = randomUUID()

  await db.query("insert into profiles(id,name,email,role) values($1,'Admin One','a1@test.local','ADMIN')", [admin1])
  await db.query("insert into profiles(id,name,email,role) values($1,'Admin Two','a2@test.local','ADMIN')", [admin2])

  // Attempting to create a 3rd ADMIN must fail at the database level
  await assert.rejects(
    db.query("insert into profiles(id,name,email,role) values($1,'Admin Three','a3@test.local','ADMIN')", [admin3]),
  )

  await db.query(
    "insert into profiles(id,name,email,role,store_name,payment_qr_url) values($1,'Mika','mika@test.local','RESELLER','Mika Store','https://example.test/mika-qr.png'),($2,'Jamie','jamie@test.local','CUSTOMER','','')",
    [reseller, customer],
  )

  const product = await db.tx((q) =>
    saveProduct(q, {
      name: 'Valorant Points',
      game: 'Valorant',
      category: 'Digital Voucher',
      subtype: 'Standard',
      description: '',
      cost: 2000,
      price: 3000,
      threshold: 2,
      qty: 2,
      raw: 'VP-1\nVP-2',
    }),
  )

  // CUSTOMER cannot buy directly from admin
  await assert.rejects(
    db.tx((q) => reserve(q, customer, { product: product.id, qty: 1, method: 'QR Ph', request: randomUUID() })),
  )

  // Reseller buys from admin and receives confirmed stock
  const { order: po } = await db.tx((q) =>
    reserve(q, reseller, { product: product.id, qty: 2, method: 'QR Ph', request: randomUUID() }),
  )
  await db.tx(async (q) => deliver(q, await one(q, 'select * from purchase_orders where id=$1 for update', [po.id]), 'pay_1'))

  // CUSTOMER places a shop order from reseller's confirmed inventory
  const co = await db.tx((q) =>
    shopOrder(q, customer, {
      request: randomUUID(),
      reseller,
      product: product.id,
      qty: 1,
      method: 'GCash',
      notes: 'Deliver to ign#1234',
    }),
  )
  assert.equal(co.customer_id, customer)
  assert.equal(co.owner_id, reseller)
  assert.equal(Number(co.total), 3000)

  // CUSTOMER submits payment reference
  await db.tx((q) => shopOrderPay(q, customer, co.id, 'gcash-ref-777'))
  const updated = await one(db, 'select reference from customer_orders where id=$1', [co.id])
  assert.equal(updated.reference, 'GCASH-REF-777')

  // CUSTOMER cancels pending order and stock returns to reseller's available pool
  await db.tx((q) => shopOrderCancel(q, customer, co.id))
  const avail = await rows(
    db,
    "select * from reseller_inventory where owner_id=$1 and state='Available'",
    [reseller],
  )
  assert.equal(avail.length, 2)
})
