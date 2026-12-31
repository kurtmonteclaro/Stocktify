import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {before, test} from 'node:test'
import {buyerSheet, customerOrder, getDeliveryCard, releaseCustomerOrder, saveBuyerLink, saveProduct, sellToReseller} from '../lib/commerce'
import {embedded, one, type Database} from '../lib/db'
import {facebookLink} from '../lib/facebook'

let db: Database, product: string
const admin = randomUUID(), mika = randomUUID(), other = randomUUID()
const sale = (owner: string, extra: object = {}) =>
  db.tx((q) => customerOrder(q, owner, { request: randomUUID(), product, qty: 1, price: 900, discount: 0, buyer: 'Juan', method: 'Cash', instructions: '', notes: '', stageFlow: true, ...extra }))
const link = async (id: string) => (await one(db, 'select buyer_link from customer_orders where id=$1', [id])).buyer_link

before(async () => {
  db = await embedded()
  for (const [id, name, role] of [[admin, 'Boss', 'ADMIN'], [mika, 'Mika', 'RESELLER'], [other, 'Other', 'RESELLER']])
    await db.query("insert into profiles(id,name,email,role,approval) values($1,$2,$3,$4,'approved')", [id, name, name + '@example.test', role])
  product = (await db.tx((q) => saveProduct(q, { name: 'Key', game: 'Game', category: 'Keys', subtype: 'Standard', description: '', cost: 300, price: 700, threshold: 1, qty: 8, raw: '' }))).id
  await db.tx((q) => sellToReseller(q, admin, { request: randomUUID(), reseller: mika, product, qty: 4, price: 700, method: 'Cash', paid: true }))
})

test('only real Facebook and Messenger links are accepted', () => {
  assert.equal(facebookLink(' facebook.com/juan.cruz '), 'https://facebook.com/juan.cruz')
  assert.equal(facebookLink('http://www.facebook.com/profile.php?id=100#x'), 'https://www.facebook.com/profile.php?id=100')
  assert.equal(facebookLink('m.me/juan'), 'https://m.me/juan')
  for (const bad of ['', 'juan', 'https://facebook.com', 'https://facebook.com.evil.test/juan', 'https://notfacebook.com/juan', 'javascript:alert(1)//facebook.com/x', 'https://facebook.com@evil.test/x', 'https://a:b@facebook.com/x', 'facebook.com/a b'])
    assert.equal(facebookLink(bad), null, bad)
})

test('a reseller saves the link with the sale or later, only on their own orders', async () => {
  const first = await sale(mika, { buyerLink: 'facebook.com/juan' })
  assert.equal(await link(first.id), 'https://facebook.com/juan')
  await assert.rejects(sale(mika, { buyerLink: 'https://evil.test/juan' }), /Facebook/)
  const later = await sale(mika)
  assert.equal(await link(later.id), '')
  await db.tx((q) => saveBuyerLink(q, mika, { id: later.id, link: 'm.me/juan' }))
  assert.equal(await link(later.id), 'https://m.me/juan')
  await assert.rejects(db.tx((q) => saveBuyerLink(q, other, { id: later.id, link: 'm.me/x' })), /unavailable/)
  await assert.rejects(db.tx((q) => saveBuyerLink(q, mika, { id: later.id, link: 'nope' })), /Facebook/)
  await db.tx((q) => saveBuyerLink(q, mika, { id: later.id, link: '' }))
  assert.equal(await link(later.id), '')
  // The link stays between seller and admin: the card sent to the buyer never has it.
  await db.tx((q) => releaseCustomerOrder(q, mika, first.id, ''))
  assert.ok(!JSON.stringify(await db.tx((q) => getDeliveryCard(q, mika, first.id))).includes('facebook'))
})

test('the admin sheet lists reseller sales without codes or profit', async () => {
  await sale(admin, { buyer: 'Direct customer' })
  const { rows, total } = await db.tx((q) => buyerSheet(q))
  assert.equal(total, 2)
  assert.ok(rows.every((r) => r.reseller === 'Mika' && r.buyer === 'Juan'))
  assert.ok(rows.some((r) => r.buyer_link === 'https://facebook.com/juan'))
  for (const hidden of ['secret', 'codes', 'cost', 'profit']) assert.ok(!(hidden in rows[0]), hidden)
})
