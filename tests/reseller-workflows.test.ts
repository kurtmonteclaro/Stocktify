import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {embedded,one,rows} from '../lib/db'
import {addTestStock,customerStatus,releaseUnpaid,setTester,addChatGroupMember,confirmPayment,createChatGroup,customerOrder,deliver,dmRoomKey,refundDefective,releaseCustomerOrder,removeChatGroupMember,release,replaceDefective,reportDefective,reserve,saveOrderNotes,saveProduct,searchChatUsers,sendChatMessage,shopOrder,submitPayment,undoOrder,updateResellerStockItem} from '../lib/commerce'

test('Flow 1-3: Buying Stock (Maya Admin QR) -> Saved Instructions -> 3-stage Customer PO & Delivery Card', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role,vouch_url) values($1,'Admin','admin@test.local','ADMIN',''),($2,'Mika Reseller','mika@test.local','RESELLER','https://vouch.example.test/mika')",
    [admin, reseller],
  )

  // Admin configures Maya QR channel
  const adminMayaQr = `${admin}/qr/${randomUUID()}.png`
  await db.query(
    "insert into payment_qr_channels(owner_id,slot,label,account_name,account_number,qr_path,enabled) values($1,2,'Maya','Admin Maya','09171112222',$2,true)",
    [admin, adminMayaQr],
  )

  // Reseller configures labeled QR 1 (MariBank)
  const resellerQrPath = `${reseller}/qr/${randomUUID()}.png`
  const resellerQr = await one(
    db,
    "insert into payment_qr_channels(owner_id,slot,label,account_name,account_number,qr_path,enabled) values($1,1,'MariBank','Mika Shop','1234-5678',$2,true) returning id",
    [reseller, resellerQrPath],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'Twitch Drop – Full Pack',
      game: 'POE 2',
      category: 'Twitch Drop',
      subtype: 'Full Pack',
      description: '',
      cost: 10000,
      price: 15000,
      threshold: 2,
      qty: 2,
      raw: 'POE2-DROP-001\nPOE2-DROP-002',
    }),
  )

  // Flow 1: Reseller places finalized order with Maya -> status Pending Verification
  const { order: po } = await db.tx((q) =>
    reserve(q, reseller, {
      product: prod.id,
      qty: 2,
      method: 'Maya',
      request: randomUUID(),
      finalize: true,
      reference: 'MAYA-8899',
    }),
  )
  assert.equal(po.status, 'Pending Verification')
  assert.equal(po.recipient.label, 'Maya')
  assert.equal(po.recipient.qr_path, adminMayaQr)

  // Admin verifies & approves -> stock transfers to reseller_inventory
  await db.tx(async (q) => deliver(q, await one(q, 'select * from purchase_orders where id=$1 for update', [po.id]), null))
  const resellerStock = await rows(
    db,
    `select r.item_id, g.name game, c.name category, s.name subtype
     from reseller_inventory r
     join inventory_items i on i.id=r.item_id
     join products p on p.id=i.product_id
     join games g on g.id=p.game_id
     join categories c on c.id=p.category_id
     join subtypes s on s.id=p.subtype_id
     where r.owner_id=$1 and r.state='Available'`,
    [reseller],
  )
  assert.equal(resellerStock.length, 2)
  assert.equal(resellerStock[0].game, 'POE 2')
  assert.equal(resellerStock[0].category, 'Twitch Drop')
  assert.equal(resellerStock[0].subtype, 'Full Pack')

  // Flow 2: Reseller saves default instructions for the item
  const savedInstr = 'Twitch Drop – Full Pack: Link your POE 2 account and claim within 24 hours.'
  await db.query(
    'insert into reseller_instructions(owner_id,product_id,instructions) values($1,$2,$3)',
    [reseller, prod.id, savedInstr],
  )

  // Flow 3 Stage 1: Create Customer PO with discount, labeled QR, custom message, auto-filled instructions & vouch URL
  const co = await db.tx((q) =>
    customerOrder(q, reseller, {
      request: randomUUID(),
      product: prod.id,
      qty: 1,
      price: 22000,
      discount: 2000,
      buyer: 'Customer One',
      method: 'MariBank (QR 1)',
      instructions: '',
      notes: 'Thanks for purchasing!',
      vouchUrl: '',
      qrChannelId: resellerQr.id,
      stageFlow: true,
    }),
  )
  assert.equal(co.status, 'Waiting for Payment')
  assert.ok(Number(co.order_number) >= 110001)
  assert.equal(Number(co.total), 20000)
  assert.equal(co.instructions, savedInstr)
  assert.equal(co.vouch_url, 'https://vouch.example.test/mika')

  // Flow 3 Stage 2 -> Stage 3: Mark PAID -> transitions to Delivering, deducts stock, returns Delivery Card
  const card = await db.tx((q) => releaseCustomerOrder(q, reseller, co.id, 'MB-REF-123'))
  assert.equal(card.status, 'Delivering')
  assert.equal(card.codes.length, 1)
  assert.ok(['POE2-DROP-001', 'POE2-DROP-002'].includes(card.codes[0]))
  assert.equal(card.instructions, savedInstr)
  assert.equal(card.notes, 'Thanks for purchasing!')
  assert.equal(card.vouch_url, 'https://vouch.example.test/mika')

  // Verify stock deducted and exact profit recorded (20000 - 15000 = 5000)
  const remaining = await rows(
    db,
    "select * from reseller_inventory where owner_id=$1 and state='Available'",
    [reseller],
  )
  assert.equal(remaining.length, 1)
  const tx = await one(db, 'select revenue, cost, revenue - cost profit from transactions where customer_id=$1', [co.id])
  assert.equal(Number(tx.revenue), 20000)
  assert.equal(Number(tx.cost), 15000)
  assert.equal(Number(tx.profit), 5000)

  // Reseller transaction notes persist on both Purchase and Customer orders, and reject other users
  const pNote = await db.tx((q) => saveOrderNotes(q, reseller, { id: po.id, kind: 'Purchase', notes: 'Paid via Maya morning batch' }))
  assert.equal(pNote.notes, 'Paid via Maya morning batch')
  const cNote = await db.tx((q) => saveOrderNotes(q, reseller, { id: co.id, kind: 'Customer', notes: 'Buyer confirmed receipt' }))
  assert.equal(cNote.notes, 'Buyer confirmed receipt')
  await assert.rejects(
    db.tx((q) => saveOrderNotes(q, admin, { id: po.id, kind: 'Purchase', notes: 'Should fail for non-owner' })),
  )
})

test('Pre-approved reseller gets stock at once but stays unpaid until Admin confirms', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role) values($1,'Admin','admin@test.local','ADMIN')",
    [admin],
  )
  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'VIP Reseller','vip@test.local','RESELLER',true)",
    [reseller],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Key',
      game: 'POE 2',
      category: 'Game Key',
      subtype: 'Key',
      description: '',
      cost: 5000,
      price: 8000,
      threshold: 2,
      qty: 2,
      raw: 'MTES-3LZB-Z66H-9XC6-7BBZ\nMTBT-FBNW-BPMN-ZJRN-D92D',
      formatCredentials: true,
    }),
  )

  const { order, autoApproved } = await db.tx((q) =>
    reserve(q, reseller, {
      product: prod.id,
      qty: 1,
      method: 'GCash',
      request: randomUUID(),
      finalize: true,
    }),
  )

  assert.equal(autoApproved, true)
  assert.equal(order.status, 'Completed')

  const owned = await rows(db, "select * from reseller_inventory where owner_id=$1 and state='Available'", [reseller])
  assert.equal(owned.length, 1)

  const adminNotifs = await rows(
    db,
    "select title, body from notifications where owner_id=$1 and title='Pre-approved order delivered · verify payment'",
    [admin],
  )
  assert.equal(adminNotifs.length, 1)
  assert.ok(adminNotifs[0].body.includes(order.id))

  const pay = () => one(db, 'select status, paid_at from payments where order_id=$1', [order.id])
  const ledger = () => rows(db, 'select revenue from transactions where purchase_id=$1', [order.id])
  assert.equal((await pay()).status, 'Unpaid')
  assert.equal((await pay()).paid_at, null)
  assert.equal((await ledger()).length, 0)

  const confirm = () => db.tx(async (q) => confirmPayment(q, await one(q, 'select * from purchase_orders where id=$1 for update', [order.id])))
  await confirm()
  assert.equal((await pay()).status, 'Paid')
  assert.equal(Number((await ledger())[0].revenue), 8000)
  await assert.rejects(confirm(), /not awaiting confirmation/)
  assert.equal((await ledger()).length, 1)
})

test('Buy popup holds stock while scanning, then delivers only to pre-approved resellers', async () => {
  const db = await embedded()
  const [admin, vip, regular] = [randomUUID(), randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Admin','a@test.local','ADMIN',false),($2,'VIP','v@test.local','RESELLER',true),($3,'Regular','r@test.local','RESELLER',false)",
    [admin, vip, regular],
  )
  const prod = await db.tx((q) =>
    saveProduct(q, { name: 'POE 2 Key', game: 'POE 2', category: 'Game Key', subtype: 'Key', description: '', cost: 5000, price: 8000, threshold: 0, qty: 6, raw: 'HOLD-1\nHOLD-2\nHOLD-3\nHOLD-4\nHOLD-5\nHOLD-6' }),
  )
  const hold = async (who: string) => (await db.tx((q) => reserve(q, who, { product: prod.id, qty: 1, method: 'GCash', request: randomUUID() }))).order
  const owned = async (who: string) => (await rows(db, 'select 1 from reseller_inventory where owner_id=$1', [who])).length
  const status = async (id: string) => (await one(db, 'select status from purchase_orders where id=$1', [id])).status

  const a = await hold(vip)
  const b = await hold(regular)
  assert.equal(a.status, 'Pending')
  assert.equal(await owned(vip), 0)
  assert.equal((await rows(db, 'select 1 from notifications where owner_id=$1', [admin])).length, 0)

  await assert.rejects(db.tx((q) => submitPayment(q, regular, a.id, '', '')), /unavailable/)
  assert.deepEqual(await db.tx((q) => submitPayment(q, vip, a.id, '', '')), { delivered: true })
  assert.equal(await status(a.id), 'Completed')
  assert.equal(await owned(vip), 1)

  assert.deepEqual(await db.tx((q) => submitPayment(q, regular, b.id, 'ref-1234', '')), { delivered: false })
  assert.equal(await status(b.id), 'Pending Verification')
  assert.equal(await owned(regular), 0)

  // An unpaid delivery pauses instant delivery on both paths until Admin confirms it
  const c = await hold(vip)
  assert.deepEqual(await db.tx((q) => submitPayment(q, vip, c.id, '', '')), { delivered: false })
  assert.equal(await status(c.id), 'Pending Verification')
  const direct = await db.tx((q) => reserve(q, vip, { product: prod.id, qty: 1, method: 'GCash', request: randomUUID(), finalize: true }))
  assert.equal(direct.autoApproved, false)
  assert.equal(direct.order.status, 'Pending Verification')
  assert.equal(await owned(vip), 1)

  await db.tx(async (q) => confirmPayment(q, await one(q, 'select * from purchase_orders where id=$1 for update', [a.id])))
  const again = await hold(vip)
  assert.deepEqual(await db.tx((q) => submitPayment(q, vip, again.id, '', '')), { delivered: true })
  assert.equal(await owned(vip), 2)

  const late = await hold(vip)
  await db.query("update purchase_orders set expires_at=now()-interval '1 minute' where id=$1", [late.id])
  await assert.rejects(db.tx((q) => submitPayment(q, vip, late.id, '', '')), /no longer on hold/)
  assert.equal(await owned(vip), 2)
})

test('Reseller default selling price applies to shopOrder while preserving wholesale acquisition cost', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()
  const customer = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Admin','admin@test.local','ADMIN',false),($2,'Shop Reseller','seller@test.local','RESELLER',true),($3,'Buyer One','buyer@test.local','CUSTOMER',false)",
    [admin, reseller, customer],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'AION 2 – Divines',
      game: 'AION 2',
      category: 'Currency',
      subtype: 'Divines',
      description: '',
      cost: 10000,
      price: 15000,
      threshold: 2,
      qty: 2,
      raw: '(CODE) aion1 : p1\n(CODE) aion2 : p2',
      formatCredentials: true,
    }),
  )

  // Reseller buys 2 units at wholesale 15000 (auto-approved)
  await db.tx((q) =>
    reserve(q, reseller, {
      product: prod.id,
      qty: 2,
      method: 'GCash',
      request: randomUUID(),
      finalize: true,
    }),
  )

  // Reseller sets default selling price to 25000 and default instructions
  await db.query(
    'insert into reseller_instructions(owner_id,product_id,instructions,sell_price) values($1,$2,$3,$4)',
    [reseller, prod.id, 'Redeem in-game within 1 hour.', 25000],
  )

  // Customer places a shop order -> should charge 25000, record 15000 cost, and attach instructions
  const order = await db.tx((q) =>
    shopOrder(q, customer, {
      request: randomUUID(),
      reseller,
      product: prod.id,
      qty: 1,
      method: 'GCash',
      notes: 'Fast delivery please',
    }),
  )

  assert.equal(Number(order.total), 25000)
  assert.equal(order.instructions, 'Redeem in-game within 1 hour.')
  const item = await one(db, 'select price, cost from customer_order_items where order_id=$1', [order.id])
  assert.equal(Number(item.price), 25000)
  assert.equal(Number(item.cost), 15000)
})

test('Reseller reports defective item -> notifies Admin -> Admin replaces with stock or logs supplier refund', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Admin','admin@test.local','ADMIN',false),($2,'Defective Tester','tester@test.local','RESELLER',true)",
    [admin, reseller],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Twitch Drop',
      game: 'POE 2',
      category: 'Twitch Drop',
      subtype: 'Full Pack',
      description: '',
      cost: 8000,
      price: 12000,
      threshold: 1,
      qty: 3,
      raw: '(CODE) u1 : p1\n(CODE) u2 : p2\n(CODE) u3 : p3',
      formatCredentials: true,
    }),
  )

  // Reseller buys 2 units (leaving 1 fresh unit in Admin stock for replacement)
  const { order: po } = await db.tx((q) =>
    reserve(q, reseller, {
      product: prod.id,
      qty: 2,
      method: 'GCash',
      request: randomUUID(),
      finalize: true,
    }),
  )

  // 1. Reseller reports 1 defective unit with notes
  const rep1 = await db.tx((q) =>
    reportDefective(q, reseller, {
      orderId: po.id,
      orderKind: 'Purchase',
      qty: 1,
      notes: 'Invalid login credentials upon testing',
    }),
  )
  assert.equal(rep1.status, 'Pending')
  assert.equal(Number(rep1.refund_due), 12000)
  assert.equal(rep1.reseller_notes, 'Invalid login credentials upon testing')
  assert.ok(rep1.defective_code.includes(':'))

  // Admin receives automatic notification
  const adminNotifs = await rows(
    db,
    "select title, body from notifications where owner_id=$1 and title='Defective item reported'",
    [admin],
  )
  assert.equal(adminNotifs.length, 1)
  assert.ok(adminNotifs[0].body.includes(po.id))

  // 2. Admin replaces the defective item with the remaining fresh Admin stock
  const replaced = await db.tx((q) =>
    replaceDefective(q, admin, {
      id: rep1.id,
      adminNotes: 'Replaced from remaining batch; supplier claim filed',
    }),
  )
  assert.equal(replaced.status, 'Replaced')
  assert.ok(replaced.replacement_code.includes(':'))
  assert.notEqual(replaced.replacement_code, rep1.defective_code)

  // Reseller now has 2 Available units again (1 original + 1 replacement) and 1 Defective
  const avail = await rows(db, "select * from reseller_inventory where owner_id=$1 and state='Available'", [reseller])
  const def = await rows(db, "select * from reseller_inventory where owner_id=$1 and state='Defective'", [reseller])
  assert.equal(avail.length, 2)
  assert.equal(def.length, 1)

  // 3. Reseller reports a second defective unit -> Admin has 0 stock left, so Admin marks it Refunded
  const rep2 = await db.tx((q) =>
    reportDefective(q, reseller, {
      orderId: po.id,
      orderKind: 'Purchase',
      qty: 1,
      notes: 'Account locked by provider',
    }),
  )
  await assert.rejects(
    db.tx((q) => replaceDefective(q, admin, { id: rep2.id, adminNotes: '' })),
  )
  const refunded = await db.tx((q) =>
    refundDefective(q, admin, { id: rep2.id, adminNotes: 'Refunded via GCash ref #998877' }),
  )
  assert.equal(refunded.status, 'Refunded')
  assert.equal(refunded.admin_notes, 'Refunded via GCash ref #998877')
})

test('Reseller stock sheet dropdown flags FOR REPLACEMENT / FOR REFUND and notifies Admin immediately', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Admin','admin@test.local','ADMIN',false),($2,'Sheet Reseller','sheet@test.local','RESELLER',true)",
    [admin, reseller],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Key',
      game: 'POE 2',
      category: 'Game Key',
      subtype: 'Key',
      description: '',
      cost: 5000,
      price: 9000,
      threshold: 1,
      qty: 2,
      raw: 'MTES-3LZB-Z66H-9XC6-7BBZ\nMTBT-FBNW-BPMN-ZJRN-D92D',
      formatCredentials: true,
    }),
  )

  await db.tx((q) =>
    reserve(q, reseller, {
      product: prod.id,
      qty: 1,
      method: 'GCash',
      request: randomUUID(),
      finalize: true,
    }),
  )

  const stockRow = await one(db, 'select item_id from reseller_inventory where owner_id=$1', [reseller])

  // Switch dropdown to FOR REPLACEMENT with note
  const res1 = await db.tx((q) =>
    updateResellerStockItem(q, reseller, {
      itemId: stockRow.item_id,
      state: 'For Replacement',
      notes: 'Key already claimed',
    }),
  )
  assert.equal(res1.state, 'For Replacement')
  assert.equal(res1.report.request_type, 'FOR REPLACEMENT')
  assert.equal(res1.report.reseller_notes, 'Key already claimed')
  assert.equal(Number(res1.report.refund_due), 9000)

  // Switch same pending item to FOR REFUND -> updates existing pending defective report cleanly
  const res2 = await db.tx((q) =>
    updateResellerStockItem(q, reseller, {
      itemId: stockRow.item_id,
      state: 'For Refund',
      notes: 'Buyer prefers refund',
    }),
  )
  assert.equal(res2.report.id, res1.report.id)
  assert.equal(res2.report.request_type, 'FOR REFUND')

  const notifs = await rows(db, "select title from notifications where owner_id=$1 and title like 'Stock flagged:%'", [admin])
  assert.equal(notifs.length, 2)
})

test('Reseller item gallery persists reference images and supports up to 10 saved QR channels', async () => {
  const db = await embedded()
  const reseller = randomUUID()
  await db.query(
    "insert into profiles(id,name,email,role) values($1,'Gallery Reseller','gallery@test.local','RESELLER')",
    [reseller],
  )
  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Skin Pack',
      game: 'POE 2',
      category: 'Game Key',
      subtype: 'Key',
      description: '',
      cost: 5000,
      price: 9000,
      threshold: 1,
      qty: 1,
      raw: 'MTES-3LZB-Z66H-9XC6-7BBZ',
      formatCredentials: true,
    }),
  )

  const img = await one(
    db,
    'insert into reseller_item_gallery(owner_id,product_id,image_path,caption) values($1,$2,$3,$4) returning *',
    [reseller, prod.id, `${reseller}/gallery/${randomUUID()}.png`, 'In-game skin preview'],
  )
  assert.equal(img.caption, 'In-game skin preview')

  for (let slot = 1; slot <= 10; slot++) {
    await db.query(
      'insert into payment_qr_channels(owner_id,slot,label,enabled) values($1,$2,$3,true)',
      [reseller, slot, `Method ${slot}`],
    )
  }
  const channels = await rows(db, 'select slot from payment_qr_channels where owner_id=$1 order by slot', [reseller])
  assert.equal(channels.length, 10)
})

test('Chat supports Group & Private DM and attaches pending order for Admin approval', async () => {
  const db = await embedded()
  const admin = randomUUID()
  const reseller = randomUUID()

  await db.query(
    "insert into profiles(id,name,email,role) values($1,'Admin','admin@test.local','ADMIN'),($2,'Chat Reseller','chat@test.local','RESELLER')",
    [admin, reseller],
  )

  const prod = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Key',
      game: 'POE 2',
      category: 'Game Key',
      subtype: 'Key',
      description: '',
      cost: 5000,
      price: 9000,
      threshold: 1,
      qty: 1,
      raw: 'MTES-3LZB-Z66H-9XC6-7BBZ',
      formatCredentials: true,
    }),
  )

  // Reseller places pending stock purchase
  const { order: po } = await db.tx((q) =>
    reserve(q, reseller, {
      product: prod.id,
      qty: 1,
      method: 'GCash',
      request: randomUUID(),
      finalize: true,
      reference: 'GCASH-7788',
    }),
  )

  // Group chat message
  const grp = await db.tx((q) => sendChatMessage(q, admin, { roomType: 'group', body: 'Fresh POE 2 keys restocked!' }))
  assert.equal(grp.room_key, 'group:general')

  // Reseller sends private DM to Admin with pending order attached
  const dm = await db.tx((q) =>
    sendChatMessage(q, reseller, {
      roomType: 'dm',
      recipientId: admin,
      body: 'Hi Admin, please verify my order',
      orderId: po.id,
    }),
  )
  assert.equal(dm.room_key, dmRoomKey(reseller, admin))
  assert.equal(dm.order_id, po.id)

  const adminNotif = await rows(db, "select title from notifications where owner_id=$1 and title='Order shared in chat for approval'", [admin])
  assert.equal(adminNotif.length, 1)

  // Customer can search existing users and DM anyone; only Admin can create group chats
  const customer = randomUUID()
  await db.query("insert into profiles(id,name,email,role) values($1,'Buyer Jane','jane@test.local','CUSTOMER')", [customer])

  const found = await searchChatUsers(db, customer, 'Chat Reseller')
  assert.equal(found.length, 1)
  assert.equal(found[0].id, reseller)

  const custDm = await db.tx((q) => sendChatMessage(q, customer, { roomType: 'dm', recipientId: reseller, body: 'Is POE 2 key available?' }))
  assert.equal(custDm.room_key, dmRoomKey(customer, reseller))

  // Non-admins cannot create group chats, and Admin must pick at least 2 members
  await assert.rejects(db.tx((q) => createChatGroup(q, reseller, { name: 'Reseller Group', memberIds: [admin, customer] })))
  await assert.rejects(db.tx((q) => createChatGroup(q, customer, { name: 'Customer Group', memberIds: [admin, reseller] })))
  await assert.rejects(db.tx((q) => createChatGroup(q, admin, { name: 'Too Small', memberIds: [reseller] })))

  // Admin creates a group chat with specific members
  const grp2 = await db.tx((q) => createChatGroup(q, admin, { name: 'VIP Support', memberIds: [reseller, customer] }))
  assert.ok(grp2.room_key.startsWith('group:'))
  const grpMsg = await db.tx((q) => sendChatMessage(q, customer, { roomType: 'group', roomKey: grp2.room_key, body: 'Thanks for adding me!' }))
  assert.equal(grpMsg.room_key, grp2.room_key)

  // Admin can add & remove members in an existing group chat
  const extraUser = randomUUID()
  await db.query("insert into profiles(id,name,email,role) values($1,'Extra Buyer','extra@test.local','CUSTOMER')", [extraUser])
  await db.tx((q) => addChatGroupMember(q, admin, { groupId: grp2.id, userId: extraUser }))
  const afterAdd = await rows(db, 'select user_id from chat_group_members where group_id=$1', [grp2.id])
  assert.ok(afterAdd.some((m) => m.user_id === extraUser))
  await db.tx((q) => removeChatGroupMember(q, admin, { groupId: grp2.id, userId: extraUser }))
  const afterRemove = await rows(db, 'select user_id from chat_group_members where group_id=$1', [grp2.id])
  assert.ok(!afterRemove.some((m) => m.user_id === extraUser))
})

test('Admin test undo returns delivered stock, removes revenue, and refuses sold or production orders', async () => {
  const db = await embedded()
  const [admin, vip] = [randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Admin','a@test.local','ADMIN',false),($2,'VIP','v@test.local','RESELLER',true)",
    [admin, vip],
  )
  const prod = await db.tx((q) =>
    saveProduct(q, { name: 'Undo Key', game: 'POE 2', category: 'Game Key', subtype: 'Key', description: '', cost: 5000, price: 8000, threshold: 0, qty: 2, raw: 'UNDO-1\nUNDO-2' }),
  )
  const buy = async () => (await db.tx((q) => reserve(q, vip, { product: prod.id, qty: 2, method: 'GCash', request: randomUUID(), finalize: true }))).order
  const available = async () => (await rows(db, "select 1 from inventory_items where product_id=$1 and state='Available'", [prod.id])).length
  const undo = (id: string) => db.tx((q) => undoOrder(q, id))
  const confirm = (id: string) => db.tx(async (q) => confirmPayment(q, await one(q, 'select * from purchase_orders where id=$1 for update', [id])))

  // Unpaid delivery: undone, stock is back, and the reseller regains instant delivery
  const first = await buy()
  assert.equal(await available(), 0)
  await undo(first.id)
  assert.equal(await available(), 2)
  assert.equal((await rows(db, 'select 1 from reseller_inventory where owner_id=$1', [vip])).length, 0)
  assert.equal((await one(db, 'select status from purchase_orders where id=$1', [first.id])).status, 'Cancelled')
  await assert.rejects(undo(first.id), /Only delivered/)

  // Paid order: recorded revenue goes too, and the same units can be bought again
  const second = await buy()
  assert.equal(second.status, 'Completed')
  await confirm(second.id)
  await undo(second.id)
  assert.equal((await rows(db, 'select 1 from transactions where purchase_id=$1', [second.id])).length, 0)
  assert.equal(await available(), 2)

  // Stock already sold to a customer stays put
  const third = await buy()
  await db.tx((q) =>
    customerOrder(q, vip, { request: randomUUID(), product: prod.id, qty: 1, price: 9000, discount: 0, buyer: 'Buyer', method: 'GCash', instructions: '', notes: '', stageFlow: true }),
  )
  await assert.rejects(undo(third.id), /already sold or reserved/)
  assert.equal(await available(), 0)

  const env = process.env as Record<string, string | undefined>
  const before = env.NODE_ENV
  env.NODE_ENV = 'production'
  try {
    await assert.rejects(undo(third.id), /only available while testing/)
  } finally {
    if (before === undefined) delete env.NODE_ENV
    else env.NODE_ENV = before
  }
})

test('Tester accounts use only test stock and never touch real Admin supply', async () => {
  const db = await embedded()
  const [admin, tester, regular, customer] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Admin','a@test.local','ADMIN',false),($2,'Tester','t@test.local','RESELLER',true),($3,'Regular','r@test.local','RESELLER',true),($4,'Customer','c@test.local','CUSTOMER',false)",
    [admin, tester, regular, customer],
  )
  const real = await db.tx((q) =>
    saveProduct(q, { name: 'Real Key', game: 'POE 2', category: 'Game Key', subtype: 'Key', description: '', cost: 5000, price: 8000, threshold: 0, qty: 3, raw: 'REAL-1\nREAL-2\nREAL-3' }),
  )
  const buy = (who: string, product: string, method = 'GCash') => db.tx((q) => reserve(q, who, { product, qty: 1, method, request: randomUUID(), finalize: true }))
  const available = async (id: string) => (await rows(db, "select 1 from inventory_items where product_id=$1 and state='Available'", [id])).length

  // Switching is refused while an order still holds real stock
  const held = (await db.tx((q) => reserve(q, tester, { product: real.id, qty: 1, method: 'GCash', request: randomUUID() }))).order
  await assert.rejects(db.tx((q) => setTester(q, { id: tester, tester: true })), /open orders/)
  await db.tx((q) => release(q, held, 'Cancelled'))
  // Real stock bought and reported before the switch
  const old = (await buy(tester, real.id)).order
  const report = await db.tx((q) => reportDefective(q, tester, { orderId: old.id, orderKind: 'Purchase', qty: 1, notes: 'Broken code' }))
  await db.tx((q) => confirmPayment(q, old))
  await db.tx((q) => setTester(q, { id: tester, tester: true }))
  assert.equal(await available(real.id), 2)

  const copy = await db.tx((q) => addTestStock(q, { product: real.id, qty: 2 }))
  assert.equal((await db.tx((q) => addTestStock(q, { product: real.id, qty: 1 }))).id, copy.id)
  assert.equal(await available(copy.id), 3)

  await assert.rejects(buy(tester, real.id), /Product unavailable/)
  await assert.rejects(buy(regular, copy.id), /Product unavailable/)
  process.env.PAYMONGO_MODE = 'live'
  await assert.rejects(buy(tester, copy.id, 'QR Ph'), /automatic payments/)
  await assert.rejects(db.tx((q) => replaceDefective(q, admin, { id: report.id })), /cannot receive real stock/)
  assert.equal(await available(real.id), 2)

  const { order } = await buy(tester, copy.id)
  assert.equal(order.status, 'Completed')
  const codes = await rows(db, 'select i.secret from reseller_inventory r join inventory_items i on i.id=r.item_id where r.order_id=$1', [order.id])
  assert.ok(codes.length === 1 && codes[0].secret.startsWith('TEST-'))
  await assert.rejects(
    db.tx((q) => shopOrder(q, customer, { request: randomUUID(), reseller: tester, product: copy.id, qty: 1, method: 'GCash' })),
    /Insufficient stock/,
  )
  await db.tx((q) => undoOrder(q, order.id))
  assert.equal(await available(copy.id), 3)
  assert.equal(await available(real.id), 2)
})

test('Code given before payment stays unpaid, and is never resold if the buyer does not pay', async () => {
  const db = await embedded()
  const [reseller, other] = [randomUUID(), randomUUID()]
  await db.query(
    "insert into profiles(id,name,email,role,pre_approved) values($1,'Seller','s@test.local','RESELLER',true),($2,'Other','o@test.local','RESELLER',false)",
    [reseller, other],
  )
  const prod = await db.tx((q) =>
    saveProduct(q, { name: 'Early Key', game: 'POE 2', category: 'Game Key', subtype: 'Key', description: '', cost: 5000, price: 8000, threshold: 0, qty: 3, raw: 'EARLY-1\nEARLY-2\nEARLY-3' }),
  )
  await db.tx((q) => reserve(q, reseller, { product: prod.id, qty: 3, method: 'GCash', request: randomUUID(), finalize: true }))
  const sell = () =>
    db.tx((q) => customerOrder(q, reseller, { request: randomUUID(), product: prod.id, qty: 1, price: 10000, discount: 0, buyer: 'Buyer', method: 'Cash', instructions: '', notes: '', stageFlow: true }))
  const ledger = async (id: string) => (await rows(db, 'select 1 from transactions where customer_id=$1', [id])).length
  const states = async (id: string) => (await rows(db, 'select state from reseller_inventory where customer_order=$1', [id])).map((r) => r.state)

  const paid = await sell()
  await assert.rejects(db.tx((q) => releaseUnpaid(q, other, paid.id)), /waiting for payment/)
  const card = await db.tx((q) => releaseUnpaid(q, reseller, paid.id))
  assert.equal(card.codes.length, 1)
  assert.equal(card.status, 'Waiting for Payment')
  assert.equal(await ledger(paid.id), 0)
  assert.deepEqual(await states(paid.id), ['Reserved'])
  const after = await db.tx((q) => releaseCustomerOrder(q, reseller, paid.id))
  assert.deepEqual(after.codes, card.codes)
  assert.equal(await ledger(paid.id), 1)
  assert.deepEqual(await states(paid.id), ['Sold'])

  const unpaid = await sell()
  await db.tx((q) => releaseUnpaid(q, reseller, unpaid.id))
  await db.tx((q) => customerStatus(q, reseller, unpaid.id, 'Cancelled', ''))
  assert.deepEqual(await states(unpaid.id), ['Sold'])
  assert.equal(await ledger(unpaid.id), 0)
  await assert.rejects(db.tx((q) => releaseUnpaid(q, reseller, unpaid.id)), /waiting for payment/)

  // Cancelling before the code is opened still returns the stock
  const untouched = await sell()
  await db.tx((q) => customerStatus(q, reseller, untouched.id, 'Cancelled', ''))
  assert.equal((await rows(db, "select 1 from reseller_inventory where owner_id=$1 and state='Available'", [reseller])).length, 1)
})
