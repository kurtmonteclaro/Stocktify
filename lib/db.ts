import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Pool} from 'pg'
import type {PGlite} from '@electric-sql/pglite'
export interface Query { query(sql:string,params?:any[]):Promise<{rows:Record<string,any>[]}> }
export type Database = Query & {tx<T>(fn:(conn:Query)=>Promise<T>):Promise<T>}
export const SAMPLE_ADMIN='10000000-0000-4000-8000-000000000001'
export const sample = !process.env.DATABASE_URL && !process.env.NEXT_PUBLIC_SUPABASE_URL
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
 return {query:(s,v)=>p.query(s,v),tx:fn=>p.transaction(t=>fn(t as Query))}
}
async function connect():Promise<Database>{
 if(sample)return embedded(process.env.NODE_ENV==='development'&&process.env.STOCKPULSE_SAMPLE_VOLATILE!=='1',true)
 if(!process.env.DATABASE_URL)throw Error('Configure DATABASE_URL for your Supabase project.')
 const pool=new Pool({connectionString:process.env.DATABASE_URL,max:4})
 return {query:(s,v)=>pool.query(s,v),tx:async fn=>{const c=await pool.connect();try{await c.query('begin');const r=await fn(c);await c.query('commit');return r}catch(e){await c.query('rollback');throw e}finally{c.release()}}}
}
const globalDb=globalThis as typeof globalThis & {stockpulse?:Promise<Database>}
export const database=()=>globalDb.stockpulse??=connect()
export async function rows(q:Query,s:string,p:any[]=[]){return (await q.query(s,p)).rows}
export async function one(q:Query,s:string,p:any[]=[]){return (await rows(q,s,p))[0]}
export class AppError extends Error{constructor(message:string,public status=400){super(message)}}
export function check(condition:unknown,message:string,status=400):asserts condition{if(!condition)throw new AppError(message,status)}

