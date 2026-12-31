import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {embedded,one} from '../lib/db'
import {reserve,saveProduct} from '../lib/commerce'
import {createQR,applyEvent} from '../lib/paymongo'
process.env.PAYMONGO_MODE='live'
test('QR provider contract, signed-event settlement, and partial refund replay',async()=>{
 const db=await embedded(),owner=randomUUID()
 await db.query('insert into profiles(id,name,email) values($1,$2,$3)',[owner,'Reseller','example@example.test'])
 const p=await db.tx(q=>saveProduct(q,{name:'Coin',game:'Game',category:'Currency',subtype:'Standard',description:'',qty:1,raw:'',cost:300,price:700,threshold:1}))
 const {order}=await db.tx(q=>reserve(q,owner,{product:p.id,qty:1,method:'QR Ph',request:randomUUID()}))
 const calls:string[]=[]
 // Transport fixture only. The application obtains every QR image from the merchant gateway.
 const fixtureImage='iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB'
 await createQR(order,{name:'Reseller',email:'example@example.test'},Promise.resolve(db),async(path,attributes)=>{
 calls.push(path)
 if(path==='payment_intents'){assert.equal(attributes.amount,700);assert.equal(attributes.currency,'PHP');assert.deepEqual(attributes.payment_method_allowed,['qrph']);return {id:'pi_test',attributes:{client_key:'test_client'}}}
 if(path==='payment_methods'){assert.equal(attributes.type,'qrph');return {id:'pm_test'}}
 assert.equal((await one(db,'select intent from payments where order_id=$1',[order.id])).intent,'pi_test')
 assert.equal(attributes.payment_method,'pm_test');return {attributes:{next_action:{code:{image_url:fixtureImage}}}}
 })
 assert.deepEqual(calls,['payment_intents','payment_methods','payment_intents/pi_test/attach'])
 assert.equal((await one(db,'select * from payments')).qr,'data:image/png;base64,'+fixtureImage)
 assert.equal((await db.query('select * from reseller_inventory')).rows.length,0)
 const event=(id:string,type:string,resource:string,attrs:any)=>({data:{id,attributes:{type,livemode:true,data:{id:resource,attributes:attrs}}}})
 await db.tx(q=>applyEvent(q,event('evt_paid','payment.paid','pay_test',{payment_intent_id:'pi_test',amount:700,currency:'PHP',status:'paid'}),true))
 for(const id of ['evt_partial','evt_partial_again'])await db.tx(q=>applyEvent(q,event(id,'payment.refund.updated','ref_one',{payment_id:'pay_test',amount:200,currency:'PHP',status:'succeeded'}),true))
 assert.equal(Number((await one(db,'select revenue from transactions')).revenue),500)
 await db.tx(q=>applyEvent(q,event('evt_full','payment.refund.updated','ref_two',{payment_id:'pay_test',amount:500,currency:'PHP',status:'succeeded'}),true))
 assert.equal((await one(db,'select status from purchase_orders')).status,'Refunded')
 assert.equal(Number((await one(db,'select revenue from transactions')).revenue),0)
 assert.equal((await db.query('select * from reseller_inventory')).rows.length,1)
})
