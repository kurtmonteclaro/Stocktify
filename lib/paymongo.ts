import {createHmac,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {check,database,one,sample,type Query} from './db'
import {deliver,notify,release} from './commerce'
export function verifySignature(body:string,header:string,key:string,live:boolean,now=Date.now()){
 const parts=Object.fromEntries(header.split(',').map(s=>s.trim().split('=')))
 const sig=live?parts.li:parts.te
 if(!key||!/^\d+$/.test(parts.t||'')||Math.abs(now/1000-Number(parts.t))>300||!/^([a-f0-9]{64})$/i.test(sig||''))return false
 return timingSafeEqual(createHmac('sha256',key).update(parts.t+'.'+body).digest(),Buffer.from(sig,'hex'))
}
export function gatewayKey(){
 const key=process.env.PAYMONGO_SECRET_KEY||''
 check(!sample&&key.startsWith(process.env.PAYMONGO_MODE==='live'?'sk_live_':'sk_test_'),'Configure the merchant PayMongo credentials for this environment.',503)
 check(process.env.PAYMONGO_WEBHOOK_SECRET,'Configure the matching PayMongo webhook signing secret before taking payments.',503)
 return key
}
async function request(path:string,attributes:Record<string,unknown>,requestId:string){
 const result=await fetch('https://api.paymongo.com/v1/'+path,{method:'POST',headers:{Authorization:'Basic '+Buffer.from(gatewayKey()+':').toString('base64'),'Content-Type':'application/json','Idempotency-Key':requestId},body:JSON.stringify({data:{attributes}}),signal:AbortSignal.timeout(12000)})
 check(result.ok,'PayMongo could not create the payment. Check the order before retrying.',502)
 return (await result.json()).data
}
export async function createQR(o:any,user:any,db=database(),post=request){
 const connection=await db
 const intent=await post('payment_intents',{amount:Number(o.total),currency:'PHP',payment_method_allowed:['qrph'],description:'StockPulse '+o.id,metadata:{order_id:o.id}},o.request_id+'-intent')
 await connection.query('update payments set intent=$1 where order_id=$2',[intent.id,o.id])
 const method=await post('payment_methods',{type:'qrph',billing:{name:user.name,email:user.email},expiry_seconds:1800},o.request_id+'-method')
 const attached=await post('payment_intents/'+intent.id+'/attach',{payment_method:method.id,client_key:intent.attributes.client_key},o.request_id+'-attach')
 const image=z.string().min(16).parse(attached.attributes.next_action?.code?.image_url)
 const qr=image.startsWith('data:')?image:'data:image/png;base64,'+image
 check(/^data:image\/(png|jpeg);base64,[a-z\d+/=\s]+$/i.test(qr),'Unexpected payment image.',502)
 await connection.tx(async q=>{
 const order=await one(q,'select status from purchase_orders where id=$1 for update',[o.id])
 if(order.status==='Pending'){
 await q.query("update payments set qr=$1,status='Awaiting Payment' where order_id=$2",[qr,o.id])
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
 check(payment.amount===Number(o.total)&&payment.currency==='PHP'&&payment.status==='paid','Payment details do not match the order.',409)
 if(o.provider_id){check(o.provider_id===a.data.id,'Another payment requires reconciliation.',409);return}
 if(refunded){await release(q,o,'Cancelled');o.status='Cancelled'}
 await deliver(q,o,a.data.id)
 if(refunded)await reconcileRefund(q,o,refunded)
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
