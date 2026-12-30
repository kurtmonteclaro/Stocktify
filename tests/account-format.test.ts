import {test} from 'node:test'
import assert from 'node:assert/strict'
import {formatCodes,parseAccount} from '../lib/account-format'
import {parseStockCodes} from '../lib/restock'
import {embedded,rows} from '../lib/db'
import {saveProduct} from '../lib/commerce'

test('accounts show as Username / Password without the extra pasted text', () => {
  const want = {username:'player01',password:'Secret#12'}
  for (const raw of [
    'player01 : Secret#12',
    'player01:Secret#12',
    'Twitch ✅ player01:Secret#12',
    'Twitch ✅ player01 : Secret#12 ✅ 19 items',
    'Twitch ✅ : player01:Secret#12',
    'Twitch ✅player01:Secret#12',
    '✅ : player01:Secret#12',
    'Twitch ✅ | player01 | Secret#12 | Full Pack',
    'Twitch ✅ player01 Secret#12',
    '3. [CODE] Twitch Drop - player01:Secret#12 (full pack)',
    'Twitch ✅ Username: player01 Password: Secret#12 Items: 19',
    'Twitch ✅ Login: player01 | Pass: Secret#12 | POE2',
    'Account: Twitch ✅ Username: player01\nPassword: Secret#12',
    'USER:PASS player01:Secret#12',
    'player01\tSecret#12',
  ]) assert.deepEqual(parseAccount(raw), want, raw)
})

test('passwords are kept whole and unclear text is left exactly as saved', () => {
  assert.equal(parseAccount('player02 : Secret:4|5;6!')?.password, 'Secret:4|5;6!')
  assert.equal(parseAccount('player02 : pass:word')?.password, 'pass:word')
  assert.equal(parseAccount('player02 : two words')?.password, 'two words')
  assert.equal(parseAccount('Username: player02 Password: a|b,c')?.password, 'a|b,c')
  for (const raw of [
    'ABCD-EFGH-1234-5678',
    'TEST-0B0E6C1C-1111-2222-3333-444455556666',
    'Email: a@b.co Password: one Email password: two',
    'Username: player02 Password: two words here',
    'POE2 - Twitch Drop - 19 items ( Full Pack ) #1',
    'Twitch ✅',
    '',
  ]) assert.equal(parseAccount(raw), null, raw)
  assert.equal(formatCodes('ABCD-EFGH-1234-5678\nABCD-EFGH-1234-9999'), 'ABCD-EFGH-1234-5678\nABCD-EFGH-1234-9999')
})

test('several accounts are separated by a blank line', () => {
  const text = 'Username: a1\nPassword: b1\n\nUsername: a2\nPassword: b2'
  assert.equal(formatCodes(['a1 : b1', 'a2 : b2']), text)
  assert.equal(formatCodes('a1 : b1\na2 : b2'), text)
})

// Same layout as the supplier's text, with made-up values.
const supplierText = (u: string, p: string) => `Twitch☑️Логин(login): ${u}☑️ Пароль(password): ${p}☑️`

test('Russian/English supplier text keeps only the login and password', () => {
  const want = {username:'sampleuser',password:'SamplePw5698'}
  const raw = supplierText('sampleuser','SamplePw5698')
  assert.deepEqual(parseAccount(raw), want)
  // How the same text was saved before this fix
  assert.deepEqual(parseAccount('Twitch☑️Логин(login) : sampleuser☑️ Пароль(password): SamplePw5698☑️'), want)
  for (const mode of ['credential','auto'] as const) {
    const parsed = parseStockCodes([raw, '', supplierText('second','Other123')].join('\n'), mode)
    assert.deepEqual(parsed.entries, ['sampleuser : SamplePw5698','second : Other123'])
    assert.deepEqual(parsed.invalid, [])
  }
  assert.deepEqual(parseStockCodes(raw.replace('☑️ ', '☑️\n'), 'credential').entries, ['sampleuser : SamplePw5698'])
  assert.equal(formatCodes(raw), 'Username: sampleuser\nPassword: SamplePw5698')
  assert.equal(parseAccount(raw + ' Пароль от почты: Mail123'), null)
})

test('pasted supplier text is saved clean, and an account already saved uncleaned is refused', async () => {
  const db = await embedded()
  const product = {name:'Drop',game:'POE 2',category:'Twitch Drop',subtype:'Full Pack',description:'',cost:100,price:200,threshold:1,qty:1}
  const save = (raw: string, formatCredentials: boolean) => db.tx(q => saveProduct(q, {...product, raw, formatCredentials}))
  const p = await save(supplierText('one','Pass111'), true)
  await save(supplierText('two','Pass222'), false)
  const saved = await rows(db, "select secret from inventory_items where secret in ('one : Pass111','two : Pass222')")
  assert.equal(saved.length, 2)
  await db.query('insert into inventory_items(product_id,secret,cost) values($1,$2,100)', [p.id, 'Twitch☑️Логин(login) : old☑️ Пароль(password): Pass333☑️'])
  await assert.rejects(save(supplierText('old','Pass333'), true), /already in your inventory/)
})
