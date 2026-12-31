import {before,test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHmac} from 'node:crypto'
import {embedded,one,type Database} from '../lib/db'
import {reserve,release,expire,customerOrder,customerStatus,saveProduct} from '../lib/commerce'
import {applyEvent,verifySignature} from '../lib/paymongo'
process.env.PAYMONGO_MODE='live'
let db:Database;const buyer=randomUUID();let p:string
before(async()=>{db=await embedded();await db.query('insert into profiles(id,name,email) values($1,$2,$3)',[buyer,'Buyer','buyer@example.test'])
 p=(await db.tx(q=>saveProduct(q,{name:'Test',game:'Game',category:'Keys',subtype:'Standard',cost:200,price:500,threshold:1,qty:4,raw:'a\nb\nc\nd',description:''}))).id})
const buy=(qty:number,request=randomUUID())=>db.tx(q=>reserve(q,buyer,{product:p,qty,method:'QR Ph',request}))
const event=(id:string,intent:string,amount=1000)=>({data:{id,attributes:{type:'payment.paid',livemode:true,data:{id:'pay_'+intent,attributes:{status:'paid',payment_intent_id:intent,currency:'PHP',amount}}}}})
test('reservation retries keep a single hold, concurrent purchases cannot oversell',async()=>{
 const key=randomUUID();const r=await buy(2,key);assert.equal((await buy(2,key)).order.id,r.order.id)
 const attempts=await Promise.allSettled([buy(2),buy(2)]);assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1)
 await db.tx(async q=>{for(const o of (await q.query('select * from purchase_orders for update')).rows)await release(q,o,'Cancelled')})
 assert.equal(Number((await one(db,"select count(*) n from inventory_items where state='Available'")).n),4)
})
test('verified amount, atomic delivery, webhook replay, customer fulfillment',async()=>{
 const {order}=await buy(2);await db.query("update payments set intent='pi_a' where order_id=$1",[order.id])
 await assert.rejects(db.tx(q=>applyEvent(q,event('evt_bad','pi_a',9),true)))
 for(const id of ['evt_1','evt_1','evt_2'])await db.tx(q=>applyEvent(q,event(id,'pi_a'),true))
 assert.equal(Number((await one(db,'select count(*) n from reseller_inventory')).n),2)
 const o=await db.tx(q=>customerOrder(q,buyer,{request:randomUUID(),product:p,qty:2,price:800,discount:50,buyer:'Customer',method:'Cash',instructions:'',notes:''}))
 assert.equal(Number(o.total),1550)
 await assert.rejects(db.tx(q=>customerStatus(q,buyer,o.id,'Completed','')))
 await db.tx(q=>customerStatus(q,buyer,o.id,'Paid','cash'))
 await db.tx(q=>customerStatus(q,buyer,o.id,'Completed',''))
 assert.equal(Number((await one(db,'select revenue-cost profit from transactions where customer_id=$1',[o.id])).profit),550)
})
test('expired reservations release units and late payments never redeliver',async()=>{
 const {order}=await buy(2);await db.query("update payments set intent='pi_late' where order_id=$1",[order.id])
 await db.query("update purchase_orders set expires_at=now()-interval '1 hour' where id=$1",[order.id]);await db.tx(expire)
 await db.tx(q=>applyEvent(q,event('evt_late','pi_late'),true))
 assert.equal((await one(db,'select status from purchase_orders where id=$1',[order.id])).status,'Payment Review')
 assert.equal(Number((await one(db,'select count(*) n from reseller_inventory')).n),2)
})
test('webhook authenticity, mode and timestamp are enforced',()=>{
 const t='1800000000',body='{}',key='test_secret',sig=createHmac('sha256',key).update(t+'.'+body).digest('hex'),h='t='+t+',te='+sig+',li='
 assert.ok(verifySignature(body,h,key,false,+t*1000));assert.ok(!verifySignature(body,h,key,true,+t*1000));assert.ok(!verifySignature(body+' ',h,key,false,+t*1000));assert.ok(!verifySignature(body,h,key,false,(+t+301)*1000))
})
