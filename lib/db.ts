import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Pool,type PoolConfig} from 'pg'
import type {PGlite} from '@electric-sql/pglite'
export interface Query { query(sql:string,params?:any[]):Promise<{rows:Record<string,any>[]}> }
export type Database = Query & {tx<T>(fn:(conn:Query)=>Promise<T>):Promise<T>; exec?(sql:string):Promise<unknown>; close?():Promise<void>}
const SCHEMA_VERSION = 23

export function buildPoolConfig(rawConnectionString: string): PoolConfig {
  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/.test(rawConnectionString)
  let connectionString = rawConnectionString.trim()
  if (!isLocal) {
    try {
      const parsed = new URL(connectionString)
      // Remove sslmode query param so pg does not override ssl.rejectUnauthorized=false on Supabase pooler certs
      parsed.searchParams.delete('sslmode')
      parsed.searchParams.delete('pgbouncer')
      connectionString = parsed.toString()
    } catch {
      // Fall back to raw connection string if URL parsing fails
    }
  }
  return {
    connectionString,
    max: 4,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  }
}

const LOST = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', '57P01', '08003', '08006'])
const connectionLost = (e: any) => LOST.has(e?.code) || /connection terminated|client has encountered a connection error|not queryable/i.test(e?.message || '')
/** Dropped connections are only found when next used. Each try discards one, so this outlasts a whole pool of them. */
async function reconnecting<T>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run()
    } catch (e) {
      if (attempt > 5 || !connectionLost(e)) throw e
    }
  }
}

export function wrapPool(pool: Pool): Database {
  // Without a listener, a connection dropped while idle would crash the whole server process.
  pool.on('error', (e) => console.error('Idle database connection dropped', (e as any).code || e.name))
  // The pool stops listening while a connection is in use; the query itself still reports the failure.
  pool.on('connect', (c) => c.on('error', () => {}))
  const begin = async () => {
    const c = await pool.connect()
    try {
      await c.query('begin')
      return c
    } catch (e) {
      c.release(true)
      throw e
    }
  }
  return {
    // Only plain reads are tried again: a write may have been saved before its connection dropped.
    query: (s, v) => (/^\s*select\b/i.test(s) ? reconnecting(() => pool.query(s, v)) : pool.query(s, v)),
    tx: async (fn) => {
      const c = await reconnecting(begin)
      let broken = false
      try {
        const r = await fn(c)
        await c.query('commit')
        return r
      } catch (e) {
        // Keep the original error, and never reuse a connection that could not roll back.
        await c.query('rollback').catch(() => {
          broken = true
        })
        throw e
      } finally {
        c.release(broken)
      }
    },
    close: () => pool.end(),
  }
}

export async function ensureSchema(db: Database) {
  const runSql = (sql: string) => (db.exec ? db.exec(sql) : db.query(sql))
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='store_name'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/004_rbac.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from pg_tables where schemaname='public' and tablename='payment_qr_channels'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/005_reseller_workflows.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='products' and column_name='min_units'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/006_add_stock.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='inventory_items' and column_name='customer_order'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/007_admin_customer_po.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='purchase_orders' and column_name='notes'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/008_transaction_notes.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='role_confirmed'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/009_two_admins.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='admin_slot'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/010_admin_slots_and_qr_url.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='pre_approved'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/011_reseller_preapproval.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='reseller_instructions' and column_name='sell_price'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/012_reseller_sell_price.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from pg_tables where schemaname='public' and tablename='defective_reports'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/013_defective_reports.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='defective_reports' and column_name='request_type'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/014_reseller_stock_sheet.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from pg_tables where schemaname='public' and tablename='reseller_item_gallery'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/015_reseller_gallery.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from pg_tables where schemaname='public' and tablename='chat_messages'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/016_chat_messages.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from pg_tables where schemaname='public' and tablename='reseller_message_presets'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/017_reseller_message_presets.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from pg_tables where schemaname='public' and tablename='chat_groups'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/018_chat_groups_and_search.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='is_tester'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/019_tester_accounts.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='customer_orders' and column_name='released_at'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/020_release_before_payment.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='reseller_instructions' and column_name='max_qty'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/021_po_defaults.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='profiles' and column_name='approval'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/022_reseller_approval.sql'), 'utf8'))
  }
  if (!(await db.query("select 1 from information_schema.columns where table_schema='public' and table_name='customer_orders' and column_name='buyer_link'")).rows.length) {
    await runSql(await readFile(join(process.cwd(), 'supabase/migrations/023_buyer_link.sql'), 'utf8'))
  }
}

function getPooledUrl() {
  return process.env.DATABASE_URL || process.env.POSTGRES_PRISMA_URL || process.env.POSTGRES_URL || ''
}

function getDirectUrl() {
  return process.env.DIRECT_URL || process.env.POSTGRES_URL_NON_POOLING || getPooledUrl()
}

/** Direct PostgreSQL connection (uses DIRECT_URL / POSTGRES_URL_NON_POOLING for migrations/seeding). */
export async function directDatabase(): Promise<Database> {
  const url = getDirectUrl()
  if (!url) throw Error('Configure DIRECT_URL or DATABASE_URL for your Supabase PostgreSQL project.')
  const db = wrapPool(new Pool(buildPoolConfig(url)))
  await ensureSchema(db)
  return db
}

/** Embedded PGlite helper used exclusively by automated unit tests. */
export async function embedded(persist=false,seed=false):Promise<Database>{
 const {PGlite}=await import('@electric-sql/pglite')
 const p:PGlite=new PGlite(persist?join(process.cwd(),'.stockpulse-local'):undefined)
 if(!(await p.query("select 1 from pg_tables where schemaname='public' and tablename='profiles'")).rows.length){
 await p.transaction(async tx=>{
 await tx.exec(await readFile(join(process.cwd(),'supabase/migrations/001_core.sql'),'utf8'))
 if(seed)await tx.exec(await readFile(join(process.cwd(),'supabase/migrations/sample.sql.fixture'),'utf8'))
 })
 }
 if(!(await p.query("select 1 from pg_tables where schemaname='public' and tablename='payment_refunds'")).rows.length)await p.exec(await readFile(join(process.cwd(),'supabase/migrations/003_reliability.sql'),'utf8'))
 const db:Database={query:(s,v)=>p.query(s,v),exec:(s)=>p.exec(s),tx:fn=>p.transaction(t=>fn(t as Query))}
 await ensureSchema(db)
 return db
}

async function connect():Promise<Database>{
 const pooledUrl=getPooledUrl()
 if(!pooledUrl)throw Error('Configure DATABASE_URL (or POSTGRES_PRISMA_URL) for your PostgreSQL / Supabase project.')
 const db=wrapPool(new Pool(buildPoolConfig(pooledUrl)))
 try{
  const directUrl=process.env.DIRECT_URL||process.env.POSTGRES_URL_NON_POOLING
  if(directUrl){
   const direct=wrapPool(new Pool(buildPoolConfig(directUrl)))
   try{await ensureSchema(direct)}finally{await direct.close?.()}
  }else{
   await ensureSchema(db)
  }
 }catch(e){console.error('MK Gaming Supply schema migration check failed', (e as Error)?.message)}
 return db
}

const globalDb=globalThis as typeof globalThis & {stockpulse?:Promise<Database>,stockpulseSchema?:number}
export const database=async()=>{
 const db=await (globalDb.stockpulse??=connect())
 if(globalDb.stockpulseSchema!==SCHEMA_VERSION){
  globalDb.stockpulseSchema=SCHEMA_VERSION
  try{await ensureSchema(db)}catch(e){console.error('MK Gaming Supply schema sync failed', (e as Error)?.message)}
 }
 return db
}
export async function rows(q:Query,s:string,p:any[]=[]){return (await q.query(s,p)).rows}
export async function one(q:Query,s:string,p:any[]=[]){return (await rows(q,s,p))[0]}
export class AppError extends Error{constructor(message:string,public status=400){super(message)}}
export function check(condition:unknown,message:string,status=400):asserts condition{if(!condition)throw new AppError(message,status)}
