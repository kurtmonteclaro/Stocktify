import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {wrapPool} from '../lib/db'

/** Stands in for the connection pool: the first `dead` uses hit a dropped connection. */
function fakePool(dead: number, failOn = '') {
  const pool: any = new EventEmitter(), ran: string[] = [], released: unknown[] = []
  const run = async (sql: string) => {
    ran.push(sql)
    if (dead > 0) { dead--; throw Error('Connection terminated unexpectedly') }
    if (sql === failOn) throw Error('bad request')
    return {rows: [{ok: 1}]}
  }
  return Object.assign(pool, {ran, released, query: run, connect: async () => ({query: run, release: (broken?: unknown) => released.push(Boolean(broken))})})
}

test('a page load survives connections dropped while the site was idle', async () => {
  const pool = fakePool(4), db = wrapPool(pool)
  assert.deepEqual((await db.query('select 1')).rows, [{ok: 1}])
  assert.equal(pool.ran.length, 5)
  assert.doesNotThrow(() => pool.emit('error', Error('dropped')))
  await assert.rejects(wrapPool(fakePool(99)).query('select 1'), /terminated/)
})

test('a transaction restarts only if it had not begun, and writes are never repeated', async () => {
  const pool = fakePool(2)
  assert.equal(await wrapPool(pool).tx(async (q) => (await q.query('update x')).rows.length), 1)
  assert.deepEqual(pool.ran, ['begin', 'begin', 'begin', 'update x', 'commit'])
  assert.deepEqual(pool.released, [true, true, false])
  const write = fakePool(1)
  await assert.rejects(wrapPool(write).query('insert into x'), /terminated/)
  assert.equal(write.ran.length, 1)
  const bad = fakePool(0, 'update x')
  await assert.rejects(wrapPool(bad).tx((q) => q.query('update x')), /bad request/)
  assert.deepEqual(bad.ran, ['begin', 'update x', 'rollback'])
})
