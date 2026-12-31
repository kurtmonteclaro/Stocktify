import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {detectStockCodeMode,parseCredentialCodes,parseStockCodes} from '../lib/restock'
import {embedded,rows} from '../lib/db'
import {reserve,saveProduct} from '../lib/commerce'
process.env.PAYMONGO_MODE = 'live'

test('parseCredentialCodes strips prefixes/numbering and formats strictly as USER : PASS', () => {
  const input = [
    '',
    '---',
    '(CODE) player01 : Pass123',
    '1. [CODE] player02:Secret:456!',
    '#2 ACCOUNT: player03 : MyPass789',
    '  player04 : CleanPass  ',
    '',
  ].join('\n')

  const result = parseCredentialCodes(input)
  assert.equal(result.invalid.length, 0)
  assert.equal(result.duplicates, 0)
  assert.equal(result.qty, 4)
  assert.deepEqual(result.entries, [
    'player01 : Pass123',
    'player02 : Secret:456!',
    'player03 : MyPass789',
    'player04 : CleanPass',
  ])

  const withIssues = parseCredentialCodes('(CODE) dup : p1\ndup:p1\nnot-a-valid-line')
  assert.equal(withIssues.entries.length, 2)
  assert.equal(withIssues.duplicates, 1)
  assert.deepEqual(withIssues.invalid, ['not-a-valid-line'])
})

test('saveProduct persists formatted USER : PASS stock and enforces min/max unit order limits', async () => {
  const db = await embedded()
  const reseller = randomUUID()
  await db.query("insert into profiles(id,name,email,role) values($1,'Reseller','r@test.local','RESELLER')", [reseller])

  // Invalid min > max must fail
  await assert.rejects(
    db.tx((q) =>
      saveProduct(q, {
        name: 'Bad Limits',
        game: 'POE 2',
        category: 'Twitch Drop',
        subtype: 'Full Pack',
        description: '',
        cost: 1000,
        price: 1500,
        threshold: 5,
        minUnits: 10,
        maxUnits: 5,
        qty: 1,
        raw: '',
        formatCredentials: false,
      }),
    ),
  )

  // Save with (CODE) USER : PASS entries and min=2, max=3
  const product = await db.tx((q) =>
    saveProduct(q, {
      name: 'POE 2 – Twitch Drop',
      game: 'POE 2',
      category: 'Twitch Drop',
      subtype: 'Full Pack',
      description: '',
      cost: 10000,
      price: 15000,
      threshold: 2,
      minUnits: 2,
      maxUnits: 3,
      qty: 4,
      raw: '(CODE) acc1 : pw1\n1) acc2:pw2\n[CODE] acc3 : pw3\nacc4 : pw4',
      formatCredentials: true,
    }),
  )

  const items = await rows(db, 'select secret, state from inventory_items where product_id=$1 order by secret', [product.id])
  assert.equal(items.length, 4)
  assert.deepEqual(
    items.map((i) => i.secret),
    ['acc1 : pw1', 'acc2 : pw2', 'acc3 : pw3', 'acc4 : pw4'],
  )
  assert.ok(items.every((i) => i.state === 'Available'))

  // Reseller ordering below min (1) or above max (4) must be rejected
  await assert.rejects(
    db.tx((q) => reserve(q, reseller, { product: product.id, qty: 1, method: 'QR Ph', request: randomUUID() })),
  )
  await assert.rejects(
    db.tx((q) => reserve(q, reseller, { product: product.id, qty: 4, method: 'QR Ph', request: randomUUID() })),
  )

  // Reseller ordering within [2, 3] succeeds
  const { order } = await db.tx((q) =>
    reserve(q, reseller, { product: product.id, qty: 2, method: 'QR Ph', request: randomUUID() }),
  )
  assert.equal(Number(order.total), 30000)
})

test('parseStockCodes handles 16/20-char alphanumeric Game Keys and raw Twitch Drop credentials', () => {
  assert.equal(detectStockCodeMode('Game Key', 'Key'), 'key')
  assert.equal(detectStockCodeMode('Twitch Drop', 'Full Pack'), 'credential')

  const rawKeys = [
    'MTES-3LZB-Z66H-9XC6-7BBZ',
    '1. mtbt-fbnw-bpmn-zjrn-d92d',
    'abcd1234efgh5678',
    'KEY: MTKB45FVXX6H5UGCDKGY',
  ].join('\n')
  const keyRes = parseStockCodes(rawKeys, 'key')
  assert.equal(keyRes.invalid.length, 0)
  assert.equal(keyRes.qty, 4)
  assert.deepEqual(keyRes.entries, [
    'MTES-3LZB-Z66H-9XC6-7BBZ',
    'MTBT-FBNW-BPMN-ZJRN-D92D',
    'ABCD-1234-EFGH-5678',
    'MTKB-45FV-XX6H-5UGC-DKGY',
  ])

  const rawTwitch = [
    'Username: dropUser1 Password: SecretPassword1',
    'User: dropUser2 | Pass: SecretPassword2',
    'dropUser3\tSecretPassword3',
    'dropUser4 SecretPassword4',
    'Username: dropUser5',
    'Password: SecretPassword5',
  ].join('\n')
  const credRes = parseStockCodes(rawTwitch, 'credential')
  assert.equal(credRes.invalid.length, 0)
  assert.equal(credRes.qty, 5)
  assert.deepEqual(credRes.entries, [
    'dropUser1 : SecretPassword1',
    'dropUser2 : SecretPassword2',
    'dropUser3 : SecretPassword3',
    'dropUser4 : SecretPassword4',
    'dropUser5 : SecretPassword5',
  ])
})
