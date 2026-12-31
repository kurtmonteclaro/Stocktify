// Run only against a newly created, empty, disposable PostgreSQL database.
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {Pool} from 'pg'
import {reserve,saveProduct} from '../lib/commerce'
process.env.PAYMONGO_MODE = 'live'
test('PostgreSQL migrations, signup, tenant policies and simultaneous reservations',async()=>{
 const url=process.env.STOCKPULSE_TEST_DATABASE_URL
 assert.ok(url,'Provide an empty disposable database via STOCKPULSE_TEST_DATABASE_URL')
 const pool=new Pool({connectionString:url,max:5})
 const tx=async<T>(fn:(c:import('pg').PoolClient)=>Promise<T>)=>{const c=await pool.connect();try{await c.query('begin');const result=await fn(c);await c.query('commit');return result}catch(e){await c.query('rollback');throw e}finally{c.release()}}
 try{
 const existing=await pool.query("select 1 from information_schema.tables where table_schema not in ('pg_catalog','information_schema') limit 1");assert.equal(existing.rowCount,0,'The test database must be empty')
 // Supply the minimal interfaces normally provisioned by Supabase.
 await pool.query(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb);
 create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create publication supabase_realtime;`)
 for(const migration of ['001_core','002_supabase','003_reliability'])await tx(async c=>{await c.query(await readFile('supabase/migrations/'+migration+'.sql','utf8'))})
 const ids=[randomUUID(),randomUUID(),randomUUID()]
 for(const [i,id] of ids.entries())await pool.query("insert into auth.users values($1,$2,$3)",[id,'user'+i+'@example.test',{name:'User '+i,role:'ADMIN'}])
 assert.equal((await pool.query("select count(*)::int n from profiles where role='RESELLER'")).rows[0].n,3)
 await pool.query("update profiles set role='ADMIN' where id=$1",[ids[0]])
 await assert.rejects(pool.query("update profiles set role='ADMIN' where id=$1",[ids[1]]))
 await tx(async c=>{
 await c.query("select set_config('request.jwt.claim.sub',$1,true)",[ids[1]])
 await c.query('set local role authenticated')
 assert.deepEqual((await c.query('select id from profiles')).rows,[{id:ids[1]}])
 })
 for(const sql of ['select cost from products','select secret from inventory_items',"update profiles set role='ADMIN'"]){
 await assert.rejects(tx(async c=>{await c.query('set local role authenticated');await c.query(sql)}))
 }
 const p=await tx(c=>saveProduct(c,{name:'Key',game:'Game',category:'Code',subtype:'Standard',description:'',qty:1,cost:200,price:500,threshold:0,raw:'one-key'}))
 const results=await Promise.allSettled(ids.slice(1).map(id=>tx(c=>reserve(c,id,{product:p.id,qty:1,method:'QR Ph',request:randomUUID()}))))
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
 assert.equal((await pool.query('select count(*)::int n from stock_reservations')).rows[0].n,1)
 }finally{await pool.end()}
})
