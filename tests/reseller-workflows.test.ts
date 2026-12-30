import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {embedded,one,rows} from '../lib/db'
import {addChatGroupMember,createChatGroup,customerOrder,deliver,dmRoomKey,refundDefective,releaseCustomerOrder,removeChatGroupMember,replaceDefective,reportDefective,reserve,saveOrderNotes,saveProduct,searchChatUsers,sendChatMessage,shopOrder,updateResellerStockItem} from '../lib/commerce'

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

test('Pre-approved reseller orders auto-confirm immediately and notify Admin', async () => {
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
    "select title, body from notifications where owner_id=$1 and title='Pre-approved order auto-confirmed'",
    [admin],
  )
  assert.equal(adminNotifs.length, 1)
  assert.ok(adminNotifs[0].body.includes(order.id))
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
