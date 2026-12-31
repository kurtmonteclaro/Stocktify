import {createHmac,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {check,database,one,rows,type Database,type Query} from './db'
import {deliver,notify,paymentMode,release} from './commerce'
export function verifySignature(body:string,header:string,key:string,live:boolean,now=Date.now()){
 const parts=Object.fromEntries(header.split(',').map(s=>s.trim().split('=')))
 const sig=live?parts.li:parts.te
 if(!key||!/^\d+$/.test(parts.t||'')||Math.abs(now/1000-Number(parts.t))>300||!/^([a-f0-9]{64})$/i.test(sig||''))return false
 return timingSafeEqual(createHmac('sha256',key).update(parts.t+'.'+body).digest(),Buffer.from(sig,'hex'))
}
export function gatewayKey(){
 const key=process.env.PAYMONGO_SECRET_KEY||''
 check(key.startsWith(paymentMode()==='test'?'sk_test_':'sk_live_'),'Configure the merchant PayMongo credentials for this environment.',503)
 check(process.env.PAYMONGO_WEBHOOK_SECRET,'Configure the matching PayMongo webhook signing secret before taking payments.',503)
 return key
}
/** Which automatic payments this account may use right now. Empty when they are switched off. */
export function autoPayFor(user:any){
 try{gatewayKey()}catch{return ''}
 return Boolean(user.is_tester)===(paymentMode()!=='live')?paymentMode():''
}
async function request(path:string,attributes:Record<string,unknown>,requestId:string){
 const result=await fetch('https://api.paymongo.com/v1/'+path,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(gatewayKey()+':').toString('base64'),'Content-Type':'application/json','Idempotency-Key':requestId},body:JSON.stringify({data:{attributes}}),signal:AbortSignal.timeout(12000)})
 check(result.ok,'PayMongo could not create the payment. Check the order before retrying.',502)
 return (await result.json()).data
}
async function readIntent(id:string){
 const result=await fetch('https://api.paymongo.com/v1/payment_intents/'+encodeURIComponent(id),{headers:{Authorization:'Basic '+Buffer.from(gatewayKey()+':').toString('base64')},cache:'no-store',signal:AbortSignal.timeout(8000)})
 check(result.ok,'PayMongo could not confirm this payment yet.',502)
 return (await result.json()).data
}
/** PayMongo's page for pretending to pay. Its place in the reply is not documented, so look everywhere. */
function findTestUrl(value:any):string|undefined{
 if(!value||typeof value!=='object')return
 for(const [key,inner] of Object.entries(value)){
  if(key==='test_url'&&typeof inner==='string'&&URL.canParse(inner)){const url=new URL(inner);if(url.protocol==='https:'&&/(^|\.)paymongo\.com$/.test(url.hostname))return inner}
  const found=findTestUrl(inner);if(found)return found
 }
}
export async function createQR(o:any,user:any,db=database(),post=request){
 const connection=await db
 const intent=await post('payment_intents',{amount:Number(o.total),currency:'PHP',payment_method_allowed:['qrph'],description:'MK Gaming Supply '+o.id,metadata:{order_id:o.id}},o.request_id+'-intent')
 await connection.query('update payments set intent=$1 where order_id=$2',[intent.id,o.id])
 const method=await post('payment_methods',{type:'qrph',billing:{name:user.name,email:user.email},expiry_seconds:1740},o.request_id+'-method')
 const attached=await post('payment_intents/'+intent.id+'/attach',{payment_method:method.id,client_key:intent.attributes.client_key},o.request_id+'-attach')
 // The code made with test keys is a real one: paying it moves real money. Never store or show it.
 const testUrl=paymentMode()==='test'?findTestUrl(attached.attributes):undefined
 if(paymentMode()==='test')check(testUrl,'PayMongo did not return a test payment page, so this test was stopped.',502)
 const image=z.string().min(16).parse(attached.attributes.next_action?.code?.image_url)
 const qr=image.startsWith('data:')?image:'data:image/png;base64,'+image
 check(/^data:image\/(png|jpeg);base64,[a-z\d+/=\s]+$/i.test(qr),'Unexpected payment image.',502)
 await connection.tx(async q=>{
 const order=await one(q,'select status from purchase_orders where id=$1 for update',[o.id])
 if(order.status==='Pending'){
 await q.query("update payments set qr=$1,status='Awaiting Payment' where order_id=$2",[testUrl?null:qr,o.id])
 if(testUrl)await q.query('update purchase_orders set recipient=$2 where id=$1',[o.id,JSON.stringify({test_url:testUrl})])
 await q.query("update purchase_orders set status='Awaiting Payment' where id=$1",[o.id])
 }
 })
}
const eventSchema=z.object({data:z.object({id:z.string().min(1),attributes:z.object({type:z.string(),livemode:z.boolean(),data:z.object({id:z.string(),attributes:z.object({payment_intent_id:z.string().nullish(),amount:z.number().int().optional(),currency:z.string().optional(),status:z.string().optional(),payment_id:z.string().optional()})})})})})
export async function applyEvent(q:Query,input:unknown,live:boolean){
 const {data:e}=eventSchema.parse(input);const a=e.attributes;check(a.livemode===live,'Incorrect payment environment.')
 if(!['payment.paid','payment.failed','payment.refund.updated'].includes(a.type))return
 const inserted=await one(q,'insert into payment_webhook_events(id,event) values($1,$2) on conflict do nothing returning id',[e.id,a.type]);if(!inserted)return
 const payment=a.data.attributes
 const refund=a.type==='payment.refund.updated'
 if(refund&&payment.status!=='succeeded')return
 const providerId=refund?payment.payment_id:a.data.id
 check(providerId,'Missing provider payment ID.')
 await q.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[providerId])
 if(refund){
 check(payment.currency==='PHP'&&payment.amount&&payment.amount>0,'Invalid refund amount.')
 await q.query('insert into payment_refunds(id,provider_id,amount,currency) values($1,$2,$3,$4) on conflict(id) do nothing',[a.data.id,providerId,payment.amount,payment.currency])
 }
 const o=await one(q,`select o.*,p.provider_id from purchase_orders o join payments p on p.order_id=o.id where o.method='QR Ph' and ${refund?'p.provider_id':'p.intent'}=$1 for update of o`,[refund?(payment.payment_id||a.data.id):payment.payment_intent_id])
 if(!o)return
 const refunded=Number((await one(q,'select coalesce(sum(amount),0) n from payment_refunds where provider_id=$1',[providerId])).n)
 check(refunded<=Number(o.total),'Refund exceeds the order total.',409)
 if(refund){await reconcileRefund(q,o,refunded);return}
 if(a.type==='payment.failed'){await release(q,o,'Failed');return}
 await settle(q,o,{id:a.data.id,...payment},live,refunded)
}
/** The single way an automatic payment releases stock, whether PayMongo told us or we asked. */
async function settle(q:Query,o:any,payment:{id:string,amount?:number,currency?:string,status?:string},live:boolean,refunded:number){
 check(payment.amount===Number(o.total)&&payment.currency==='PHP'&&payment.status==='paid','Payment details do not match the order.',409)
 if(!live)check((await one(q,'select p.test_only from purchase_order_items i join products p on p.id=i.product_id where i.order_id=$1',[o.id]))?.test_only,'Test payments can only release test stock.',409)
 if(o.provider_id){check(o.provider_id===payment.id,'Another payment requires reconciliation.',409);return}
 if(refunded){await release(q,o,'Cancelled');o.status='Cancelled'}
 await deliver(q,o,payment.id)
 if(refunded)await reconcileRefund(q,o,refunded)
}
const intentSchema=z.object({id:z.string(),attributes:z.object({livemode:z.boolean(),payments:z.array(z.object({id:z.string().min(1),attributes:z.object({amount:z.number().int(),currency:z.string(),status:z.string()})})).nullish()})})
/** Asks PayMongo directly whether an order was paid, in case its message never reached us. */
export async function checkPayment(db:Database,id:string,read:(intent:string)=>Promise<unknown>=readIntent){
 const saved=await one(db,"select p.intent,p.provider_id from payments p join purchase_orders o on o.id=p.order_id where o.id=$1 and o.method='QR Ph'",[id])
 if(!saved?.intent||saved.provider_id)return
 const {id:intent,attributes:a}=intentSchema.parse(await read(saved.intent)),live=paymentMode()!=='test'
 check(intent===saved.intent&&a.livemode===live,'Incorrect payment environment.')
 const paid=a.payments?.find(p=>p.attributes.status==='paid');if(!paid)return
 await db.tx(async q=>{
  await q.query('select pg_advisory_xact_lock(hashtextextended($1,0))',[paid.id])
  const o=await one(q,'select o.*,p.provider_id from purchase_orders o join payments p on p.order_id=o.id where p.intent=$1 for update of o',[intent]);if(!o)return
  const refunded=Number((await one(q,'select coalesce(sum(amount),0) n from payment_refunds where provider_id=$1',[paid.id])).n)
  await settle(q,o,{id:paid.id,...paid.attributes},live,refunded)
 })
}
/** True once per interval for each order, so open screens never flood PayMongo. */
const claim='insert into rate_limits(key,started,hits) KEYS on conflict(key) do update set started=now() where rate_limits.started<now()-$2::interval returning key'
export async function claimCheck(q:Query,id:string){
 return Boolean(await one(q,claim.replace('KEYS',"values('paymongo-'||$1,now(),1)"),[id,'8 seconds']))
}
/** Catches payments whose message was missed, then frees stock held by orders that really were not paid. */
export async function sweepPayments(db:Database,within='1 hour',read:(intent:string)=>Promise<unknown>=readIntent){
 const due=await rows(db,claim.replace('KEYS',"select 'paymongo-'||o.id,now(),1 from purchase_orders o join payments p on p.order_id=o.id where o.method='QR Ph' and p.intent is not null and p.provider_id is null and o.status in ('Pending','Awaiting Payment','Expired','Cancelled','Failed') and o.created_at>now()-$1::interval order by o.created_at desc limit 40"),[within,'50 seconds'])
 let failed=0
 for(let i=0;i<due.length;i+=8)await Promise.all(due.slice(i,i+8).map(async r=>{
  const id=r.key.slice('paymongo-'.length)
  try{
   await checkPayment(db,id,read)
   await db.tx(async q=>{const o=await one(q,"select * from purchase_orders where id=$1 and status in ('Pending','Awaiting Payment') and expires_at<=now() for update",[id]);if(o)await release(q,o,'Expired')})
  }catch(e){failed++;console.error('Payment check failed',id,(e as Error).name)}
 }))
 return {checked:due.length,failed}
}
async function reconcileRefund(q:Query,o:any,refunded:number){
 await q.query('update transactions set revenue=$2 where purchase_id=$1',[o.id,Number(o.total)-refunded])
 if(refunded===Number(o.total)){
 await q.query("update purchase_orders set status='Refunded' where id=$1",[o.id])
 await q.query("update payments set status='Refunded' where order_id=$1",[o.id])
 }
 await notify(q,null,'Refund recorded',o.id)
 await notify(q,o.owner_id,'Refund recorded',o.id)
}
