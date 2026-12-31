import {z} from 'zod'
import {check,one,rows,type Query} from './db'
import {facebookLink} from './facebook'
import {detectStockCodeMode,parseStockCodes,parseSupplierAccount} from './restock'
export const money=z.number().int().min(0).max(100000000)
const qty=z.number().int().min(1).max(5000)
const word=z.string().trim().min(1).max(120)
export const ADMIN_QR_METHODS=['GCash','Maya','MariBank','Metrobank'] as const
export const buySchema=z.object({product:z.uuid(),qty,method:z.enum(['QR Ph','Manual GCash','Manual Bank','GCash','Maya','MariBank','Metrobank']),request:z.uuid(),finalize:z.boolean().optional(),reference:z.string().trim().max(100).optional(),proof:z.string().trim().max(180).optional()}).strict()
export const customerSchema=z.object({request:z.uuid(),product:z.uuid(),qty,price:money,discount:money,buyer:word,method:word,instructions:z.string().max(2000),notes:z.string().max(2000),vouchUrl:z.string().trim().max(500).optional().default(''),buyerLink:z.string().trim().max(500).optional().default(''),qrChannelId:z.uuid().nullable().optional(),stageFlow:z.boolean().optional().default(false)}).strict()
export const shopOrderSchema=z.object({request:z.uuid(),reseller:z.uuid(),product:z.uuid(),qty,method:z.enum(['GCash','Bank transfer','Cash']),notes:z.string().max(2000).optional().default('')}).strict()
export const productSchema=z.object({id:z.uuid().optional(),name:word,game:word,category:word,subtype:word,description:z.string().max(2000),cost:money,price:money.min(100),threshold:z.number().int().min(0).max(100000),minUnits:z.number().int().min(1).max(5000).optional().default(1),maxUnits:z.number().int().min(1).max(5000).optional().default(5000),qty:z.number().int().min(0).max(5000),raw:z.string().max(1000000),formatCredentials:z.boolean().optional().default(false)}).strict()
export async function notify(q:Query,id:string|null,title:string,body:string){
 await q.query("insert into notifications(owner_id,title,body) select id,$2,$3 from profiles where id=$1 or ($1 is null and role='ADMIN')",[id,title,body])
}
export async function active(q:Query,id:string,role:string){
 const user=await one(q,'select * from profiles where id=$1 for no key update',[id])
 check(user&&user.role===role,'Access denied.',403);check(!user.suspended,'This account is suspended.',403);checkApproved(user)
 return user
}
export const isApproved=(user:any)=>user.role!=='RESELLER'||user.approval==='approved'
export function checkApproved(user:any){check(isApproved(user),'This reseller account is not approved yet.',403)}
/** The only place outside the sign-up trigger that turns an account into a reseller. New resellers wait for Admin. */
export async function setAccountRole(q:Query,id:string,role:'RESELLER'|'CUSTOMER',store='',paymentQr=''){
 const p=await one(q,'select * from profiles where id=$1 for update',[id])
 if(!p||p.role==='ADMIN')return
 const already=p.role==='RESELLER'&&p.role_confirmed!==false
 const approval=role!=='RESELLER'||already||p.approval==='declined'?p.approval:'pending'
 await q.query("update profiles set role=$2,role_confirmed=true,approval=$3,store_name=case when $2='RESELLER' and $4<>'' then $4 else store_name end,payment_qr_url=case when $2='RESELLER' and $5<>'' then $5 else payment_qr_url end where id=$1",[id,role,approval,store,paymentQr])
 if(approval==='pending'&&p.approval!=='pending')await notify(q,null,'New reseller registration',p.email)
}
/** Accepts a reseller and saves their prices in one step, so they never see a price Admin did not mean. */
export async function approveReseller(q:Query,input:unknown){
 const d=z.object({id:z.uuid(),prices:z.array(z.object({product:z.uuid(),price:money.min(100).nullable()})).max(500)}).strict().parse(input)
 const r=await one(q,"update profiles set approval='approved' where id=$1 and role='RESELLER' and approval<>'approved' returning id,name,email",[d.id])
 check(r,'This reseller was already approved, or the account is unavailable.',409)
 for(const p of d.prices)await setResellerPrice(q,{id:r.id,...p})
 await notify(q,r.id,'Reseller account approved','You can now buy stock and message the admin.')
 await notify(q,null,'Reseller approved',`${r.name} · ${r.email}`)
 return {id:r.id}
}
export async function declineReseller(q:Query,input:unknown){
 const {id}=z.object({id:z.uuid()}).strict().parse(input)
 check(await one(q,"update profiles set approval='declined' where id=$1 and role='RESELLER' and approval='pending' returning id",[id]),'This request was already answered.',409)
 return {id}
}
/** Sells to a reseller and posts the order in their direct messages. */
export async function sendStockInChat(q:Query,admin:string,input:unknown){
 const {id}=await sellToReseller(q,admin,input)
 if(await one(q,'select 1 from chat_messages where order_id=$1 and sender_id=$2',[id,admin]))return {id}
 const o=await one(q,'select o.owner_id,i.qty,i.product_name from purchase_orders o join purchase_order_items i on i.order_id=o.id where o.id=$1',[id])
 await sendChatMessage(q,admin,{roomType:'dm',recipientId:o.owner_id,body:`Sent you ${o.qty} × ${o.product_name}`,orderId:id})
 return {id}
}
/**
 * test: PayMongo test keys, tester accounts only. trial: real money, still tester accounts only.
 * live: real resellers. Anything else counts as test, so a typo can never open it to everyone.
 */
export const paymentMode=()=>process.env.PAYMONGO_MODE==='live'?'live':process.env.PAYMONGO_MODE==='trial'?'trial':'test'
export async function reserve(q:Query,owner:string,input:unknown){
 const d=buySchema.parse(input);const buyer=await active(q,owner,'RESELLER')
 const prior=await one(q,'select * from purchase_orders where request_id=$1 and owner_id=$2',[d.request,owner])
 if(prior){const item=await one(q,'select product_id,qty from purchase_order_items where order_id=$1',[prior.id]);check(item.product_id===d.product&&item.qty===d.qty&&prior.method===d.method,'This request was already used for a different purchase.',409);return {order:prior,fresh:false,autoApproved:prior.status==='Completed'}}
 let recipient:any=null
 if(d.method!=='QR Ph'){
  if(['GCash','Maya','MariBank','Metrobank'].includes(d.method)){
   const channel=await one(q,"select c.* from payment_qr_channels c join profiles p on p.id=c.owner_id where p.role='ADMIN' and c.enabled and lower(c.label)=lower($1) order by c.slot,c.created_at limit 1",[d.method])
   if(channel){
    recipient=channel
   }else{
    const settings=await one(q,"select s.* from payment_settings s join profiles p on p.id=s.owner_id where p.role='ADMIN' and s.enabled")
    const fallbackQr=d.method==='GCash'?settings?.gcash_qr:d.method==='Metrobank'?settings?.bank_qr:''
    recipient=fallbackQr?{...settings,label:d.method,qr_path:fallbackQr,account_name:d.method==='GCash'?settings.gcash_name:settings.bank_account,account_number:d.method==='GCash'?settings.gcash_number:settings.bank_number}:null
   }
  }else{
   const settings=await one(q,"select s.* from payment_settings s join profiles p on p.id=s.owner_id where p.role='ADMIN' and s.enabled")
   recipient=settings
   check(settings&&(d.method==='Manual GCash'?settings.gcash_qr:settings.bank_qr),'This manual payment method is unavailable.')
  }
 }
 const p=await one(q,`select p.name,p.min_units,p.max_units,p.test_only,coalesce(r.price,p.price) price from products p left join reseller_pricing r on r.product_id=p.id and r.owner_id=$2 where p.id=$1 and not p.archived for share of p`,[d.product,owner])
 check(p&&p.test_only===buyer.is_tester,'Product unavailable.')
 if(d.method==='QR Ph')check(buyer.is_tester===(paymentMode()!=='live'),buyer.is_tester?'Tester accounts cannot use automatic payments.':'Automatic payments are still being tested. Please choose another payment method.',403)
 check(d.qty>=Number(p.min_units||1),`Minimum purchasable quantity for ${p.name} is ${p.min_units}.`,400)
 check(d.qty<=Number(p.max_units||5000),`Maximum purchasable quantity for ${p.name} is ${p.max_units}.`,400)
 const stock=await rows(q,"select id,cost from inventory_items where product_id=$1 and state='Available' order by created_at,id limit $2 for update skip locked",[d.product,d.qty])
 check(stock.length===d.qty,'Insufficient available stock.',409)
 const initialStatus=d.finalize&&d.method!=='QR Ph'?'Pending Verification':'Pending'
 const order=await one(q,'insert into purchase_orders(owner_id,request_id,method,status,total,recipient) values($1,$2,$3,$4,$5,$6) returning *',[owner,d.request,d.method,initialStatus,p.price*d.qty,recipient?JSON.stringify(recipient):null])
 const ids=stock.map(r=>r.id)
 await q.query('insert into purchase_order_items values($1,$2,$3,$4,$5,$6)',[order.id,d.product,p.name,d.qty,p.price,stock.reduce((s,x)=>s+x.cost,0)])
 await q.query("update inventory_items set state='Reserved' where id=any($1::uuid[])",[ids])
 await q.query('insert into stock_reservations select unnest($1::uuid[]),$2',[ids,order.id])
 await q.query("insert into payments(order_id,status,reference,proof) values($1,$2,nullif($3,''),nullif($4,''))",[order.id,initialStatus,d.reference?d.reference.toUpperCase():'',d.proof||''])
 // Manual orders that are not finalized only hold stock while the reseller scans the QR; submitPayment() continues from there.
 if(!d.finalize&&['GCash','Maya','MariBank','Metrobank'].includes(d.method))return {order,fresh:true,autoApproved:false}
 if(d.method!=='QR Ph'&&await instantDelivery(q,buyer)){
  await deliverUnpaid(q,order,`${buyer.name} · ${d.qty}× ${p.name}`)
  const confirmed=await one(q,'select * from purchase_orders where id=$1',[order.id])
  return {order:confirmed,fresh:true,autoApproved:true}
 }
 await notify(q,null,initialStatus==='Pending Verification'?'New order awaiting verification':'New reseller order',`${order.id} · ${buyer.name} · ${d.qty}× ${p.name}`)
 return {order,fresh:true,autoApproved:false}
}
export async function release(q:Query,order:any,status:'Expired'|'Failed'|'Cancelled'){
 if(!['Pending','Awaiting Payment','Pending Verification'].includes(order.status))return
 await q.query("update inventory_items set state='Available' where id in(select item_id from stock_reservations where order_id=$1)",[order.id])
 await q.query('delete from stock_reservations where order_id=$1',[order.id])
 await q.query('update purchase_orders set status=$2 where id=$1',[order.id,status])
 await q.query('update payments set status=$2 where order_id=$1',[order.id,status])
 await notify(q,order.owner_id,status==='Failed'?'Payment rejected':'Order '+status.toLowerCase(),order.id)
 if(status==='Failed')await notify(q,null,'Failed payment',order.id)
}
/** Automatic orders get 10 extra minutes, so sweepPayments can first ask PayMongo whether they were paid. */
export async function expire(q:Query){
 const due=await rows(q,"select * from purchase_orders where status in ('Pending','Awaiting Payment') and expires_at<=now()-case when method='QR Ph' then interval '10 minutes' else interval '0' end order by expires_at limit 250 for update skip locked")
 for(const o of due)await release(q,o,'Expired')
 return due.length
}
/** Pre-approved resellers get instant delivery only while they have no delivered order still awaiting payment. */
async function instantDelivery(q:Query,buyer:any){
 return Boolean(buyer.pre_approved)&&!(await one(q,"select 1 from purchase_orders o join payments p on p.order_id=o.id where o.owner_id=$1 and o.status='Completed' and p.status='Unpaid' limit 1",[buyer.id]))
}
async function deliverUnpaid(q:Query,order:any,summary:string){
 await deliver(q,order,null,false)
 await notify(q,null,'Pre-approved order delivered · verify payment',`${order.id} · ${summary}`)
}
/** Reseller says they have paid: pre-approved resellers get stock now (unpaid), everyone else waits for Admin. */
export async function submitPayment(q:Query,owner:string,id:string,reference:string,proof:string){
 const buyer=await active(q,owner,'RESELLER')
 const o=await one(q,'select * from purchase_orders where id=$1 and owner_id=$2 for update',[id,owner])
 check(o,'Order unavailable.',404);check(o.method!=='QR Ph','Automatic payments require a verified webhook.')
 check(['Pending','Awaiting Payment'].includes(o.status)&&+new Date(o.expires_at)>Date.now(),'This order is no longer on hold. If you already paid, message the admin in chat.',409)
 await q.query("update payments set proof=nullif($2,''),reference=nullif($3,''),status='Pending Verification' where order_id=$1",[id,proof,reference.toUpperCase()])
 const line=await one(q,'select qty,product_name from purchase_order_items where order_id=$1',[id]),summary=`${buyer.name} · ${line.qty}× ${line.product_name}`
 if(await instantDelivery(q,buyer)){await deliverUnpaid(q,o,summary);return {delivered:true}}
 await q.query("update purchase_orders set status='Pending Verification' where id=$1",[id])
 await notify(q,null,'Manual payment awaiting approval',`${id} · ${summary}`)
 return {delivered:false}
}
/** Admin confirms money arrived for an order that was already delivered. Revenue is recorded only here. */
export async function confirmPayment(q:Query,order:any){
 const paid=await one(q,"update payments set status='Paid',paid_at=now() where order_id=$1 and status='Unpaid' returning order_id",[order.id])
 check(order.status==='Completed'&&paid,'This payment is not awaiting confirmation.',409)
 const line=await one(q,'select cost from purchase_order_items where order_id=$1',[order.id])
 await q.query('insert into transactions(owner_id,purchase_id,revenue,cost) values($1,$2,$3,$4)',[order.owner_id,order.id,order.total,line.cost])
 await notify(q,order.owner_id,'Payment confirmed by Admin',order.id)
}
/** Order undo is a testing aid: on outside production, off in production unless ALLOW_ORDER_UNDO=true. */
export const testToolsEnabled=()=>process.env.NODE_ENV!=='production'||process.env.ALLOW_ORDER_UNDO==='true'
/** Reverses a delivered stock order: units return to Admin as Available and any recorded revenue is removed. */
export async function undoOrder(q:Query,id:string){
 check(testToolsEnabled(),'Undo is only available while testing.',403)
 await returnDelivered(q,id,'Order undone by Admin · stock returned')
}
/** Admin takes back stock they sent in a conversation, while the reseller still has all of it. */
export async function cancelSentStock(q:Query,input:unknown){
 const {id}=z.object({id:z.string().regex(/^SP-\d{8}-\d+$/)}).strict().parse(input)
 check(await one(q,"select 1 from chat_messages m join profiles p on p.id=m.sender_id where m.order_id=$1 and p.role='ADMIN' limit 1",[id]),'Only stock sent through messages can be cancelled here.',409)
 await returnDelivered(q,id,'Order cancelled by Admin · stock returned')
 return {id}
}
async function returnDelivered(q:Query,id:string,notice:string){
 const o=await one(q,'select * from purchase_orders where id=$1 for update',[id])
 check(o,'Order unavailable.',404);check(o.method!=='QR Ph','Automatic payments must be refunded through the payment provider.',409)
 check(o.status==='Completed','Only delivered orders can be cancelled. This one may already be cancelled.',409)
 const line=await one(q,'select qty from purchase_order_items where order_id=$1',[id])
 const units=await rows(q,'select item_id,state,customer_order from reseller_inventory where order_id=$1 for update',[id])
 check(!(await one(q,'select 1 from defective_reports where purchase_order_id=$1 limit 1',[id])),'This order has a defective report, so it cannot be cancelled.',409)
 check(units.length===line.qty&&units.every(u=>u.state==='Available'&&!u.customer_order),'The reseller has already sold or reserved some of this stock, so it cannot be cancelled.',409)
 await q.query('delete from reseller_inventory where order_id=$1',[id])
 await q.query("update inventory_items set state='Available' where id=any($1::uuid[])",[units.map(u=>u.item_id)])
 await q.query('delete from transactions where purchase_id=$1',[id])
 await q.query("update purchase_orders set status='Cancelled' where id=$1",[id])
 await q.query("update payments set status='Cancelled',paid_at=null where order_id=$1",[id])
 await notify(q,o.owner_id,notice,id)
}
/** An automatic payment (providerId) still delivers just after the hold ends, as long as its stock was never let go. */
export async function deliver(q:Query,order:any,providerId:string|null,paid=true){
 if(order.status==='Completed'||order.status==='Refunded')return
 if(!['Pending','Awaiting Payment','Pending Verification'].includes(order.status)||(order.status!=='Pending Verification'&&!providerId&&new Date(order.expires_at).getTime()<=Date.now())){
 await release(q,order,'Expired')
 await q.query("update purchase_orders set status='Payment Review' where id=$1",[order.id])
 await q.query("update payments set status='Paid',provider_id=$2,paid_at=now() where order_id=$1",[order.id,providerId])
 await notify(q,null,'Late payment needs reconciliation',order.id);return
 }
 const line=await one(q,'select * from purchase_order_items where order_id=$1',[order.id])
 const held=await rows(q,'select item_id from stock_reservations where order_id=$1',[order.id]);check(held.length===line.qty,'Reservation count mismatch.',409)
 await q.query("insert into reseller_inventory(item_id,owner_id,order_id,price) select item_id,$2,$1,$3 from stock_reservations where order_id=$1",[order.id,order.owner_id,line.price])
 await q.query("update inventory_items set state='Sold' where id in(select item_id from stock_reservations where order_id=$1)",[order.id])
 await q.query('delete from stock_reservations where order_id=$1',[order.id])
 await q.query("update purchase_orders set status='Completed' where id=$1",[order.id])
 if(paid){
  await q.query("update payments set status='Paid',provider_id=$2,paid_at=now() where order_id=$1",[order.id,providerId])
  await q.query('insert into transactions(owner_id,purchase_id,revenue,cost) values($1,$2,$3,$4)',[order.owner_id,order.id,order.total,line.cost])
  await notify(q,order.owner_id,'Payment successful · stock delivered',order.id)
  await notify(q,null,'Payment received',order.id)
 }else{
  await q.query("update payments set status='Unpaid' where order_id=$1",[order.id])
  await notify(q,order.owner_id,'Stock delivered · payment awaiting confirmation',order.id)
 }
 const stock=await one(q,"select (select count(*) from inventory_items where product_id=p.id and state='Available')<=threshold and not test_only low from products p where id=$1",[line.product_id])
 if(stock.low)await notify(q,null,'Low inventory',line.product_name)
}
/** Switches a reseller between real supply and the separate tester inventory. */
export async function setTester(q:Query,input:unknown){
 const d=z.object({id:z.uuid(),tester:z.boolean()}).strict().parse(input)
 const user=await one(q,"select id from profiles where id=$1 and role='RESELLER' for update",[d.id]);check(user,'Reseller unavailable.',404)
 // An open order still holds stock from the current supply and would be delivered after the switch.
 check(!(await one(q,"select 1 from purchase_orders where owner_id=$1 and status in ('Pending','Awaiting Payment','Pending Verification') limit 1",[d.id])),'Finish or reject this reseller\'s open orders first.',409)
 await q.query('update profiles set is_tester=$2 where id=$1',[d.id,d.tester])
 return {id:d.id}
}
/** Adds generated codes to a tester-only copy of a real product. The real product and its stock are only read. */
export async function addTestStock(q:Query,input:unknown){
 const d=z.object({product:z.uuid(),qty:z.number().int().min(1).max(100)}).strict().parse(input)
 const src=await one(q,'select * from products where id=$1 and not test_only',[d.product]);check(src,'Product unavailable.',404)
 const name='[TEST] '+src.name,tags=[src.game_id,src.category_id,src.subtype_id]
 let copy=await one(q,'select id from products where test_only and name=$1 and game_id=$2 and category_id=$3 and subtype_id=$4 limit 1',[name,...tags])
 if(copy)await q.query('update products set cost=$2,price=$3,min_units=$4,max_units=$5,archived=false where id=$1',[copy.id,src.cost,src.price,src.min_units,src.max_units])
 else copy=await one(q,'insert into products(name,game_id,category_id,subtype_id,description,cost,price,threshold,min_units,max_units,test_only) values($1,$2,$3,$4,$5,$6,$7,0,$8,$9,true) returning id',[name,...tags,src.description,src.cost,src.price,src.min_units,src.max_units])
 await q.query("insert into inventory_items(product_id,secret,cost) select $1,'TEST-'||upper(gen_random_uuid()::text),$2 from generate_series(1,$3::int)",[copy!.id,src.cost,d.qty])
 return {id:copy!.id}
}
export const updatePriceSchema=z.object({id:z.uuid(),price:money.min(100)}).strict()
export async function updateProductPrice(q:Query,input:unknown){
 check(input&&typeof input==='object'&&!('cost' in (input as Record<string,unknown>)),'Base cost is locked and cannot be changed from Manage Inventory.',403)
 const d=updatePriceSchema.parse(input)
 const p=await one(q,'update products set price=$2 where id=$1 returning id,name,price,cost',[d.id,d.price])
 check(p,'Product unavailable.',404)
 return p
}
export async function activeSeller(q:Query,id:string){
 const user=await one(q,'select * from profiles where id=$1 for no key update',[id])
 check(user&&(user.role==='ADMIN'||user.role==='RESELLER'),'Access denied.',403)
 check(!user.suspended,'This account is suspended.',403)
 checkApproved(user)
 return user
}
export const orderNotesSchema=z.object({id:z.string().regex(/^SP-\d{8}-\d+$/),kind:z.enum(['Purchase','Customer']),notes:z.string().trim().max(2000)}).strict()
export async function saveOrderNotes(q:Query,owner:string,input:unknown){
 await activeSeller(q,owner)
 const d=orderNotesSchema.parse(input)
 const table=d.kind==='Purchase'?'purchase_orders':'customer_orders'
 const row=await one(q,`update ${table} set notes=$2 where id=$1 and owner_id=$3 returning id,notes`,[d.id,d.notes,owner])
 check(row,'Transaction unavailable.',404)
 return row
}
/** A seller's own defaults for new purchase orders of one item. */
export async function savePoDefaults(q:Query,owner:string,input:unknown){
 const d=z.object({product:z.uuid(),sellPrice:money.min(100),minQty:qty,maxQty:qty.nullable()}).strict().parse(input)
 await activeSeller(q,owner)
 check(d.maxQty===null||d.minQty<=d.maxQty,'Minimum quantity cannot be more than the maximum.')
 await q.query('insert into reseller_instructions(owner_id,product_id,sell_price,min_qty,max_qty,updated_at) values($1,$2,$3,$4,$5,now()) on conflict(owner_id,product_id) do update set sell_price=excluded.sell_price,min_qty=excluded.min_qty,max_qty=excluded.max_qty,updated_at=now()',[owner,d.product,d.sellPrice,d.minQty,d.maxQty])
 return {}
}
async function checkPoLimits(q:Query,owner:string,product:string,amount:number){
 const s=await one(q,'select min_qty,max_qty from reseller_instructions where owner_id=$1 and product_id=$2',[owner,product])
 check(!s?.min_qty||amount>=s.min_qty,`Your saved minimum for this item is ${s?.min_qty}.`)
 check(!s?.max_qty||amount<=s.max_qty,`Your saved maximum for this item is ${s?.max_qty}.`)
}
/** A reseller's preset price for one item; null goes back to the standard price. */
export async function setResellerPrice(q:Query,input:unknown){
 const d=z.object({id:z.uuid(),product:z.uuid(),price:money.min(100).nullable()}).parse(input)
 check(await one(q,"select 1 from profiles where id=$1 and role='RESELLER'",[d.id]),'Reseller unavailable.',404)
 if(d.price===null)await q.query('delete from reseller_pricing where product_id=$1 and owner_id=$2',[d.product,d.id])
 else await q.query('insert into reseller_pricing values($1,$2,$3) on conflict(product_id,owner_id) do update set price=excluded.price',[d.product,d.id,d.price])
 return {id:d.id}
}
/** Admin sells straight to a reseller: the units land in that reseller's stock at once, paid or still unpaid. */
export async function sellToReseller(q:Query,admin:string,input:unknown){
 const d=z.object({request:z.uuid(),reseller:z.uuid(),product:z.uuid(),qty,price:money.min(100),method:z.enum(['Cash',...ADMIN_QR_METHODS]),paid:z.boolean()}).strict().parse(input)
 await active(q,admin,'ADMIN')
 const buyer=await active(q,d.reseller,'RESELLER')
 const prior=await one(q,'select id from purchase_orders where request_id=$1 and owner_id=$2',[d.request,buyer.id]);if(prior)return {id:prior.id}
 const p=await one(q,'select name,test_only from products where id=$1 and not archived for share',[d.product])
 check(p&&p.test_only===buyer.is_tester,buyer.is_tester?'Tester accounts can only receive test stock.':'Product unavailable.')
 await checkPoLimits(q,admin,d.product,d.qty)
 const stock=await rows(q,"select id,cost from inventory_items where product_id=$1 and state='Available' order by created_at,id limit $2 for update skip locked",[d.product,d.qty])
 check(stock.length===d.qty,'Insufficient available stock.',409)
 const ids=stock.map(r=>r.id)
 const order=await one(q,"insert into purchase_orders(owner_id,request_id,method,status,total) values($1,$2,$3,'Pending Verification',$4) returning *",[buyer.id,d.request,d.method,d.price*d.qty])
 await q.query('insert into purchase_order_items values($1,$2,$3,$4,$5,$6)',[order.id,d.product,p.name,d.qty,d.price,stock.reduce((s,x)=>s+x.cost,0)])
 await q.query("update inventory_items set state='Reserved' where id=any($1::uuid[])",[ids])
 await q.query('insert into stock_reservations select unnest($1::uuid[]),$2',[ids,order.id])
 await q.query("insert into payments(order_id,status) values($1,'Pending Verification')",[order.id])
 await deliver(q,order,null,d.paid)
 return {id:order.id}
}
function cleanBuyerLink(text:string){
 if(!text)return ''
 const link=facebookLink(text);check(link,'Paste a Facebook or Messenger link for the buyer.')
 return link
}
/** The seller adds, changes or clears the buyer's Facebook link on their own order. */
export async function saveBuyerLink(q:Query,owner:string,input:unknown){
 const d=z.object({id:z.string().regex(/^SP-\d{8}-\d+$/),link:z.string().trim().max(500)}).strict().parse(input)
 check(await one(q,'update customer_orders set buyer_link=$3 where id=$1 and owner_id=$2 returning id',[d.id,owner,cleanBuyerLink(d.link)]),'Order unavailable.',404)
 return {id:d.id}
}
/** Admin's view of who resellers sold to. Codes and reseller profit are left out on purpose. */
export async function buyerSheet(q:Query){
 const [list,count]=[await rows(q,`select o.id,o.order_number,o.owner_id,coalesce(nullif(f.store_name,''),f.name) reseller,f.is_tester,o.buyer,o.buyer_link,o.created_at,o.method,o.status,o.released_at,o.total::float8 total,o.discount::float8 discount,i.product_name,i.qty,i.price,'Customer' kind
  from customer_orders o join customer_order_items i on i.order_id=o.id join profiles f on f.id=o.owner_id where f.role='RESELLER' order by o.created_at desc,o.id desc limit 2000`),
  await one(q,"select count(*)::int n from customer_orders o join profiles f on f.id=o.owner_id where f.role='RESELLER'")]
 return {rows:list,total:count.n}
}
export async function customerOrder(q:Query,owner:string,input:unknown){
 const d=customerSchema.parse(input);const seller=await activeSeller(q,owner)
 const previous=await one(q,'select * from customer_orders where owner_id=$1 and request_id=$2',[owner,d.request]);if(previous)return previous
 const isAdmin=seller.role==='ADMIN'
 await checkPoLimits(q,owner,d.product,d.qty)
 const stock=isAdmin
  ?await rows(q,`select i.id item_id,i.cost price,p.name from inventory_items i join products p on i.product_id=p.id where p.id=$1 and not p.test_only and i.state='Available' order by i.created_at,i.id limit $2 for update of i skip locked`,[d.product,d.qty])
  :await rows(q,`select r.item_id,r.price,p.name from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on i.product_id=p.id where r.owner_id=$1 and p.id=$2 and r.state='Available' order by i.created_at,i.id limit $3 for update of r skip locked`,[owner,d.product,d.qty])
 check(stock.length===d.qty,'Insufficient stock in your inventory.',409)
 const total=d.price*d.qty-d.discount;check(total>=0,'Discount exceeds the order subtotal.')
 let instructions=d.instructions.trim()
 if(!instructions){
  const saved=await one(q,'select instructions from reseller_instructions where owner_id=$1 and product_id=$2',[owner,d.product])
  instructions=saved?.instructions||''
 }
 const vouchUrl=d.vouchUrl||seller.vouch_url||''
 const initialStatus=d.stageFlow?'Waiting for Payment':'Pending'
 const o=await one(q,'insert into customer_orders(owner_id,buyer,total,discount,method,instructions,notes,vouch_url,qr_channel_id,status,request_id,buyer_link) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) returning *',[owner,d.buyer,total,d.discount,d.method,instructions,d.notes,vouchUrl,d.qrChannelId||null,initialStatus,d.request,cleanBuyerLink(d.buyerLink)])
 await q.query('insert into customer_order_items values($1,$2,$3,$4,$5,$6)',[o.id,d.product,stock[0].name,d.qty,d.price,stock.reduce((n,r)=>n+Number(r.price),0)])
 if(isAdmin){
  await q.query("update inventory_items set state='Reserved',customer_order=$1 where id=any($2::uuid[])",[o.id,stock.map(r=>r.item_id)])
 }else{
  await q.query("update reseller_inventory set state='Reserved',customer_order=$1 where item_id=any($2::uuid[])",[o.id,stock.map(r=>r.item_id)])
 }
 return o
}
export async function releaseCustomerOrder(q:Query,owner:string,id:string,ref=''){
 const seller=await activeSeller(q,owner)
 const o=await one(q,'select * from customer_orders where id=$1 and owner_id=$2 for update',[id,owner]);check(o,'Order unavailable.',404)
 check(!['Cancelled'].includes(o.status),'Cancelled orders cannot be released.',409)
 if(['Pending','Waiting for Payment','Paid'].includes(o.status)){
  const cleanRef=ref.trim()||(o.reference||('PAID-'+o.id))
  await q.query("update customer_orders set status='Delivering',reference=$2 where id=$1",[id,cleanRef])
  if(seller.role==='ADMIN'){
   await q.query("update inventory_items set state='Sold' where customer_order=$1",[id])
  }else{
   await q.query("update reseller_inventory set state='Sold' where customer_order=$1",[id])
  }
  await q.query('insert into transactions(owner_id,customer_id,revenue,cost) select $1,$2,greatest(0,price*qty-$3),cost from customer_order_items where order_id=$2 on conflict(customer_id) do nothing',[owner,id,Number(o.discount||0)])
  await notify(q,owner,'Order paid · code released for delivery',id)
  if(o.customer_id)await notify(q,o.customer_id,'Order is now delivering',id)
 }
 return getDeliveryCard(q,owner,id)
}
/** Hands over the code while payment is still pending. Stock stays reserved and no revenue is recorded until releaseCustomerOrder. */
export async function releaseUnpaid(q:Query,owner:string,id:string){
 await activeSeller(q,owner)
 const o=await one(q,"update customer_orders set released_at=coalesce(released_at,now()) where id=$1 and owner_id=$2 and status='Waiting for Payment' returning id",[id,owner])
 check(o,'Only orders waiting for payment can be opened early.',409)
 return getDeliveryCard(q,owner,id)
}
export async function getDeliveryCard(q:Query,owner:string,id:string){
 const seller=await activeSeller(q,owner)
 const o=await one(q,`select o.*,i.product_id,i.product_name,i.qty,i.price,i.cost from customer_orders o join customer_order_items i on i.order_id=o.id where o.id=$1 and o.owner_id=$2`,[id,owner])
 check(o,'Order unavailable.',404)
 const items=seller.role==='ADMIN'
  ?await rows(q,`select i.id,i.secret,p.name from inventory_items i join products p on p.id=i.product_id where i.customer_order=$1 order by i.created_at,i.id`,[id])
  :await rows(q,`select i.id,i.secret,p.name from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on p.id=i.product_id where r.owner_id=$1 and r.customer_order=$2 order by i.created_at,i.id`,[owner,id])
 let instructions=o.instructions||''
 if(!instructions){
  const saved=await one(q,'select instructions from reseller_instructions where owner_id=$1 and product_id=$2',[owner,o.product_id])
  instructions=saved?.instructions||''
 }
 return {
  id:o.id,
  order_number:o.order_number,
  status:o.status,
  buyer:o.buyer,
  product_name:o.product_name,
  qty:o.qty,
  codes:items.map((item,idx)=>item.secret||`${item.name} #${idx+1}`),
  instructions,
  notes:o.notes||'',
  vouch_url:o.vouch_url||'',
 }
}
export async function customerStatus(q:Query,owner:string,id:string,status:'Paid'|'Completed'|'Cancelled',ref:string){
 const seller=await activeSeller(q,owner)
 const o=await one(q,'select * from customer_orders where id=$1 and owner_id=$2 for update',[id,owner]);check(o,'Order unavailable.',404)
 if(o.status===status)return
 if(status==='Paid'){if(o.method==='Cash'&&!ref)ref='CASH-'+id;check(ref.trim().length>0,'Enter the payment reference before marking this order paid.')}
 const canCancel=['Pending','Waiting for Payment'].includes(o.status)
 const canPay=['Pending','Waiting for Payment'].includes(o.status)
 const canComplete=['Paid','Delivering'].includes(o.status)
 check(status==='Completed'?canComplete:status==='Paid'?canPay:canCancel,'This transition is unavailable.',409)
 await q.query('update customer_orders set status=$2,reference=coalesce(nullif($3,\'\'),reference) where id=$1',[id,status,ref])
 if(status==='Cancelled'&&o.released_at){
  // The buyer has seen these codes, so they must not become available again.
  await q.query(`update ${seller.role==='ADMIN'?'inventory_items':'reseller_inventory'} set state='Sold' where customer_order=$1`,[id])
 }else if(status==='Cancelled'){
  if(seller.role==='ADMIN')await q.query("update inventory_items set state='Available',customer_order=null where customer_order=$1",[id])
  else await q.query("update reseller_inventory set state='Available',customer_order=null where customer_order=$1",[id])
 }
 if(status==='Completed'){
  if(seller.role==='ADMIN')await q.query("update inventory_items set state='Sold' where customer_order=$1",[id])
  else await q.query("update reseller_inventory set state='Sold' where customer_order=$1",[id])
  await q.query('insert into transactions(owner_id,customer_id,revenue,cost) select $1,$2,greatest(0,price*qty-$3),cost from customer_order_items where order_id=$2 on conflict(customer_id) do nothing',[owner,id,Number(o.discount||0)])
  await notify(q,owner,'Customer order completed',id)
  if(o.customer_id)await notify(q,o.customer_id,'Order completed',id)
 }
}
export async function shopOrder(q:Query,customerId:string,input:unknown){
 const d=shopOrderSchema.parse(input)
 const buyer=await active(q,customerId,'CUSTOMER')
 const seller=await active(q,d.reseller,'RESELLER')
 const previous=await one(q,'select * from customer_orders where customer_id=$1 and request_id=$2',[customerId,d.request])
 if(previous)return previous
 const stock=await rows(q,`select r.item_id,r.price,p.name from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on i.product_id=p.id where r.owner_id=$1 and p.id=$2 and not p.test_only and r.state='Available' order by i.created_at,i.id limit $3 for update of r skip locked`,[seller.id,d.product,d.qty])
 check(stock.length===d.qty,'Insufficient stock from this reseller.',409)
 const pref=await one(q,'select sell_price,instructions from reseller_instructions where owner_id=$1 and product_id=$2',[seller.id,d.product])
 const unitPrice=pref?.sell_price!=null?Number(pref.sell_price):Number(stock[0].price)
 const total=unitPrice*d.qty
 const ps=await one(q,'select instructions from payment_settings where owner_id=$1',[seller.id])
 const o=await one(q,'insert into customer_orders(owner_id,customer_id,buyer,total,discount,method,instructions,notes,request_id) values($1,$2,$3,$4,0,$5,$6,$7,$8) returning *',[seller.id,customerId,buyer.name,total,d.method,pref?.instructions||ps?.instructions||'',d.notes,d.request])
 await q.query('insert into customer_order_items values($1,$2,$3,$4,$5,$6)',[o.id,d.product,stock[0].name,d.qty,unitPrice,stock.reduce((n,r)=>n+Number(r.price),0)])
 await q.query("update reseller_inventory set state='Reserved',customer_order=$1 where item_id=any($2::uuid[])",[o.id,stock.map(r=>r.item_id)])
 await notify(q,seller.id,'New customer shop order',o.id+' · '+buyer.name)
 return o
}
export async function shopOrderPay(q:Query,customerId:string,id:string,reference:string){
 await active(q,customerId,'CUSTOMER')
 const ref=reference.trim()
 check(ref.length>=4,'Enter a valid payment reference (at least 4 characters).')
 const o=await one(q,'select * from customer_orders where id=$1 and customer_id=$2 for update',[id,customerId])
 check(o,'Order unavailable.',404)
 check(o.status==='Pending','Only pending orders can receive a payment reference.',409)
 await q.query('update customer_orders set reference=$2 where id=$1',[id,ref.toUpperCase()])
 await notify(q,o.owner_id,'Customer submitted payment reference',id+' · '+ref.toUpperCase())
}
export async function shopOrderCancel(q:Query,customerId:string,id:string){
 await active(q,customerId,'CUSTOMER')
 const o=await one(q,'select * from customer_orders where id=$1 and customer_id=$2 for update',[id,customerId])
 check(o,'Order unavailable.',404)
 check(o.status==='Pending','Only pending orders can be cancelled.',409)
 await q.query("update customer_orders set status='Cancelled' where id=$1",[id])
 await q.query("update reseller_inventory set state='Available',customer_order=null where customer_order=$1",[id])
 await notify(q,o.owner_id,'Customer cancelled order',id)
}
export async function saveProduct(q:Query,input:unknown){
 const d=productSchema.parse(input)
 check(d.minUnits<=d.maxUnits,'Minimum units cannot exceed maximum units.')
 let raw:string[]=[]
 let finalQty=d.qty
 if(d.formatCredentials&&d.raw.trim().length>0){
  const mode=detectStockCodeMode(d.category,d.subtype)
  const parsed=parseStockCodes(d.raw,mode)
  const expectedLabel=mode==='key'?'alphanumeric key (e.g. XXXX-XXXX-XXXX-XXXX)':mode==='credential'?'USER : PASS credential':'alphanumeric key or USER : PASS'
  check(parsed.invalid.length===0,`Invalid stock line(s) found (${parsed.invalid.length}). Expected ${expectedLabel} format.`)
  check(parsed.entries.length>0,`Paste at least one valid ${expectedLabel} line.`)
  check(parsed.duplicates===0,'Duplicate stock codes in this batch.')
  raw=parsed.entries
  finalQty=parsed.entries.length
 }else{
  raw=d.raw.split(/\r?\n/).map(v=>v.trim()).filter(Boolean).map(v=>{const a=parseSupplierAccount(v);return a?`${a.username} : ${a.password}`:v})
  check(!raw.length||raw.length===d.qty,'Enter one stock code per unit.')
  check(new Set(raw).size===raw.length,'Duplicate stock codes in this batch.')
 }
 // Older stock may hold the same account as uncleaned supplier text, which the unique code check cannot see.
 if(raw.length){
  const batch=new Set(raw)
  const older=await rows(q,"select secret from inventory_items where secret like '%огин%'")
  const repeated=older.filter(r=>{const a=parseSupplierAccount(r.secret);return a&&batch.has(`${a.username} : ${a.password}`)}).length
  check(!repeated,`${repeated} of these accounts ${repeated===1?'is':'are'} already in your inventory.`)
 }
 const tags=[]
 for(const [table,name] of [['games',d.game],['categories',d.category],['subtypes',d.subtype]]){
 tags.push((await one(q,`insert into ${table}(name) values($1) on conflict(name) do update set name=excluded.name returning id`,[name])).id)
 }
 const values=[d.name,...tags,d.description,d.cost,d.price,d.threshold,d.minUnits,d.maxUnits]
 const p=d.id?await one(q,'update products set name=$1,game_id=$2,category_id=$3,subtype_id=$4,description=$5,cost=$6,price=$7,threshold=$8,min_units=$9,max_units=$10 where id=$11 returning id',[...values,d.id]):await one(q,'insert into products(name,game_id,category_id,subtype_id,description,cost,price,threshold,min_units,max_units) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id',values)
 check(p,'Product unavailable.')
 if(finalQty){
 if(raw.length)await q.query('insert into inventory_items(product_id,secret,cost) select $1,code,$2 from unnest($3::text[]) code',[p.id,d.cost,raw])
 else await q.query('insert into inventory_items(product_id,cost) select $1,$2 from generate_series(1,$3::int)',[p.id,d.cost,finalQty])
 await q.query("insert into notifications(owner_id,title,body) select id,'New stock available',$1 from profiles where role='RESELLER' and not suspended and approval='approved'",[d.name])
 }
 return p
}
export const reportDefectiveSchema=z.object({orderId:z.string().regex(/^SP-\d{8}-\d+$/),orderKind:z.enum(['Purchase','Customer']),qty:qty.optional().default(1),notes:z.string().trim().min(3,'Please describe what is defective about this item.').max(2000)}).strict()
export async function reportDefective(q:Query,resellerId:string,input:unknown){
 const d=reportDefectiveSchema.parse(input)
 const reseller=await active(q,resellerId,'RESELLER')
 let productId='',productName='',purchaseOrderId=''
 let items:Record<string,any>[]=[]
 if(d.orderKind==='Purchase'){
  const o=await one(q,'select * from purchase_orders where id=$1 and owner_id=$2 for update',[d.orderId,resellerId])
  check(o,'Order unavailable.',404)
  check(o.status==='Completed','Only confirmed stock orders can be reported as defective.',409)
  const line=await one(q,'select product_id,product_name from purchase_order_items where order_id=$1',[d.orderId])
  check(line,'Order item unavailable.',404)
  productId=line.product_id;productName=line.product_name;purchaseOrderId=o.id
  items=await rows(q,`select r.item_id,r.order_id,r.price,i.secret from reseller_inventory r join inventory_items i on i.id=r.item_id where r.owner_id=$1 and r.order_id=$2 and r.state<>'Defective' order by case when r.state='Available' then 0 else 1 end,i.created_at,r.item_id limit $3 for update of r`,[resellerId,d.orderId,d.qty])
 }else{
  const o=await one(q,'select * from customer_orders where id=$1 and owner_id=$2 for update',[d.orderId,resellerId])
  check(o,'Order unavailable.',404)
  check(['Delivering','Completed'].includes(o.status),'Only released or completed customer orders can be reported as defective.',409)
  const line=await one(q,'select product_id,product_name from customer_order_items where order_id=$1',[d.orderId])
  check(line,'Order item unavailable.',404)
  productId=line.product_id;productName=line.product_name
  items=await rows(q,`select r.item_id,r.order_id,r.price,i.secret from reseller_inventory r join inventory_items i on i.id=r.item_id where r.owner_id=$1 and r.customer_order=$2 and r.state<>'Defective' order by i.created_at,r.item_id limit $3 for update of r`,[resellerId,d.orderId,d.qty])
  purchaseOrderId=items[0]?.order_id||''
 }
 check(items.length===d.qty,'Requested defective quantity exceeds remaining reportable units for this order.',409)
 await q.query("update reseller_inventory set state='Defective' where item_id=any($1::uuid[])",[items.map(x=>x.item_id)])
 const refundDue=items.reduce((sum,x)=>sum+Number(x.price||0),0)
 const defectiveCode=items.map((x,idx)=>x.secret||`${productName} #${idx+1}`).join('\n')
 const rep=await one(q,`insert into defective_reports(order_id,order_kind,purchase_order_id,reseller_id,product_id,product_name,defective_item_id,defective_code,qty,refund_due,reseller_notes,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Pending') returning *`,[d.orderId,d.orderKind,purchaseOrderId||null,resellerId,productId,productName,items[0].item_id,defectiveCode,d.qty,refundDue,d.notes])
 await notify(q,null,'Defective item reported',`${d.orderId} · ${reseller.name} · ${d.qty}× ${productName} — ${d.notes.slice(0,120)}`)
 return rep
}
export async function replaceDefective(q:Query,adminId:string,input:unknown){
 await active(q,adminId,'ADMIN')
 const d=z.object({id:z.uuid(),adminNotes:z.string().trim().max(2000).optional().default('')}).strict().parse(input)
 const rep=await one(q,'select * from defective_reports where id=$1 for update',[d.id])
 check(rep,'Defective report unavailable.',404)
 check(rep.status==='Pending','This defective report has already been resolved.',409)
 const real=await one(q,'select 1 from profiles f,products p where f.id=$1 and p.id=$2 and f.is_tester and not p.test_only',[rep.reseller_id,rep.product_id])
 check(!real,'Tester accounts cannot receive real stock. Mark this report as refunded instead.',409)
 const replacements=await rows(q,"select id,secret from inventory_items where product_id=$1 and state='Available' order by created_at,id limit $2 for update skip locked",[rep.product_id,rep.qty])
 check(replacements.length===Number(rep.qty),'Insufficient available admin stock to replace this defective item. Restock first or mark as refunded.',409)
 const repIds=replacements.map(x=>x.id)
 const unitWholesale=Math.round(Number(rep.refund_due)/Math.max(1,Number(rep.qty)))
 await q.query("update inventory_items set state='Sold' where id=any($1::uuid[])",[repIds])
 await q.query("insert into reseller_inventory(item_id,owner_id,order_id,price,state) select unnest($1::uuid[]),$2,$3,$4,'Available'",[repIds,rep.reseller_id,rep.purchase_order_id,unitWholesale])
 const replacementCode=replacements.map((x,idx)=>x.secret||`${rep.product_name} #${idx+1}`).join('\n')
 const updated=await one(q,"update defective_reports set status='Replaced',replacement_item_id=$2,replacement_code=$3,admin_notes=coalesce(nullif($4,''),admin_notes),resolved_at=now() where id=$1 returning *",[rep.id,replacements[0].id,replacementCode,d.adminNotes])
 await notify(q,rep.reseller_id,'Defective item replaced',`${rep.order_id} · ${rep.qty}× ${rep.product_name} replaced with fresh stock in your inventory.`)
 return updated
}
export async function refundDefective(q:Query,adminId:string,input:unknown){
 await active(q,adminId,'ADMIN')
 const d=z.object({id:z.uuid(),adminNotes:z.string().trim().max(2000).optional().default('')}).strict().parse(input)
 const rep=await one(q,'select * from defective_reports where id=$1 for update',[d.id])
 check(rep,'Defective report unavailable.',404)
 check(rep.status==='Pending','This defective report has already been resolved.',409)
 const updated=await one(q,"update defective_reports set status='Refunded',admin_notes=coalesce(nullif($2,''),admin_notes),resolved_at=now() where id=$1 returning *",[rep.id,d.adminNotes])
 await notify(q,rep.reseller_id,'Defective item refunded',`${rep.order_id} · ${rep.qty}× ${rep.product_name} marked as refunded by Admin.`)
 return updated
}
export async function updateDefectiveNotes(q:Query,adminId:string,input:unknown){
 await active(q,adminId,'ADMIN')
 const d=z.object({id:z.uuid(),adminNotes:z.string().trim().max(2000)}).strict().parse(input)
 const updated=await one(q,'update defective_reports set admin_notes=$2 where id=$1 returning *',[d.id,d.adminNotes])
 check(updated,'Defective report unavailable.',404)
 return updated
}
export const updateResellerStockSchema=z.object({
 itemId:z.uuid(),
 state:z.enum(['Available','Sold','Defective','For Replacement','For Refund']),
 notes:z.string().trim().max(2000).optional(),
}).strict()
export async function updateResellerStockItem(q:Query,resellerId:string,input:unknown){
 const d=updateResellerStockSchema.parse(input)
 const reseller=await active(q,resellerId,'RESELLER')
 const row=await one(q,`select r.item_id,r.state,r.price,r.order_id,r.customer_order,r.notes,i.product_id,i.secret,p.name product_name
  from reseller_inventory r
  join inventory_items i on i.id=r.item_id
  join products p on p.id=i.product_id
  where r.item_id=$1 and r.owner_id=$2 for update of r`,[d.itemId,resellerId])
 check(row,'Stock item unavailable.',404)
 check(row.state!=='Reserved','Reserved items tied to an open order cannot be edited manually.',409)
 const nextNotes=d.notes!==undefined?d.notes:(row.notes||'')
 await q.query('update reseller_inventory set state=$3,notes=$4 where item_id=$1 and owner_id=$2',[d.itemId,resellerId,d.state,nextNotes])
 const isIssue=['Defective','For Replacement','For Refund'].includes(d.state)
 let report:any=null
 if(isIssue){
  const requestType=d.state==='For Replacement'?'FOR REPLACEMENT':d.state==='For Refund'?'FOR REFUND':'DEFECTIVE'
  const existing=await one(q,"select * from defective_reports where defective_item_id=$1 and status='Pending' for update",[d.itemId])
  const reportNote=nextNotes||`Flagged as ${requestType} from Reseller Inventory`
  if(existing){
   report=await one(q,'update defective_reports set request_type=$2,reseller_notes=$3 where id=$1 returning *',[existing.id,requestType,reportNote])
  }else{
   const orderId=row.customer_order||row.order_id
   const orderKind=row.customer_order?'Customer':'Purchase'
   const code=row.secret||row.product_name
   report=await one(q,`insert into defective_reports(order_id,order_kind,purchase_order_id,reseller_id,product_id,product_name,defective_item_id,defective_code,qty,refund_due,reseller_notes,request_type,status)
    values($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$11,'Pending') returning *`,[orderId,orderKind,row.order_id,resellerId,row.product_id,row.product_name,d.itemId,code,row.price,reportNote,requestType])
  }
  await notify(q,null,`Stock flagged: ${requestType}`,`${row.order_id} · ${reseller.name} · ${row.product_name}${nextNotes?' — '+nextNotes.slice(0,100):''}`)
 }
 return {itemId:d.itemId,state:d.state,notes:nextNotes,report}
}
export function dmRoomKey(a:string,b:string){
 return 'dm:'+[a,b].sort().join(':')
}
export async function activeUser(q:Query,id:string){
 const user=await one(q,'select * from profiles where id=$1 for no key update',[id])
 check(user&&['ADMIN','RESELLER','CUSTOMER'].includes(user.role),'Access denied.',403)
 check(!user.suspended,'This account is suspended.',403)
 checkApproved(user)
 return user
}
export const chatSendSchema=z.object({
 roomType:z.enum(['group','dm']),
 roomKey:z.string().trim().min(1).max(120).optional(),
 recipientId:z.uuid().nullable().optional(),
 body:z.string().trim().max(2000).optional().default(''),
 orderId:z.string().regex(/^SP-\d{8}-\d+$/).nullable().optional(),
}).strict()
export async function sendChatMessage(q:Query,senderId:string,input:unknown){
 const d=chatSendSchema.parse(input)
 const sender=await activeUser(q,senderId)
 check(d.body.length>0||Boolean(d.orderId),'Enter a message or attach a pending order.')
 let roomKey='group:general'
 let recipientId:string|null=null
 if(d.roomType==='dm'){
  check(d.recipientId&&d.recipientId!==senderId,'Select a recipient for private messaging.')
  const peer=await activeUser(q,d.recipientId)
  roomKey=dmRoomKey(senderId,peer.id)
  recipientId=peer.id
 }else{
  roomKey=d.roomKey||'group:general'
  if(roomKey!=='group:general'){
   const grp=await one(q,'select id,room_key from chat_groups where room_key=$1',[roomKey])
   check(grp,'Group chat not found.',404)
   if(sender.role!=='ADMIN'){
    const memCount=await one(q,'select count(*)::int n from chat_group_members where group_id=$1',[grp.id])
    if(Number(memCount?.n||0)>0){
     const member=await one(q,'select 1 from chat_group_members where group_id=$1 and user_id=$2',[grp.id,senderId])
     check(member,'You are not a member of this group chat.',403)
    }
   }
  }else{
   check(sender.role==='ADMIN'||sender.role==='RESELLER','Access denied to this group.',403)
  }
 }
 if(d.orderId){
  const po=await one(q,'select id,owner_id,status from purchase_orders where id=$1',[d.orderId])
  check(po&&(sender.role==='ADMIN'||po.owner_id===senderId),'Attached order is unavailable.',404)
 }
 const msg=await one(q,`insert into chat_messages(room_key,room_type,sender_id,recipient_id,body,order_id) values($1,$2,$3,$4,$5,$6) returning *`,[roomKey,d.roomType,senderId,recipientId,d.body,d.orderId||null])
 if(d.orderId&&sender.role==='RESELLER'){
  await notify(q,null,'Order shared in chat for approval',`${d.orderId} · ${sender.name}`)
 }
 return msg
}
export async function createChatGroup(q:Query,adminId:string,input:unknown){
 await active(q,adminId,'ADMIN')
 const d=z.object({name:z.string().trim().min(2,'Enter a group name.').max(80),memberIds:z.array(z.uuid()).max(200)}).strict().parse(input)
 const uniqueMembers=[...new Set(d.memberIds.filter(id=>id!==adminId))]
 check(uniqueMembers.length>=2,'A group chat must have at least 2 members.',400)
 const grp=await one(q,`insert into chat_groups(room_key,name,created_by) values('group:'||gen_random_uuid()::text,$1,$2) returning *`,[d.name,adminId])
 const allMembers=[...new Set([adminId,...uniqueMembers])]
 await q.query('insert into chat_group_members(group_id,user_id) select $1,unnest($2::uuid[]) on conflict do nothing',[grp.id,allMembers])
 return grp
}
export async function addChatGroupMember(q:Query,adminId:string,input:unknown){
 await active(q,adminId,'ADMIN')
 const d=z.object({groupId:z.uuid(),userId:z.uuid()}).strict().parse(input)
 const grp=await one(q,'select id from chat_groups where id=$1',[d.groupId])
 check(grp,'Group chat not found.',404)
 await activeUser(q,d.userId)
 await q.query('insert into chat_group_members(group_id,user_id) values($1,$2) on conflict do nothing',[d.groupId,d.userId])
 return {groupId:d.groupId,userId:d.userId}
}
export async function removeChatGroupMember(q:Query,adminId:string,input:unknown){
 await active(q,adminId,'ADMIN')
 const d=z.object({groupId:z.uuid(),userId:z.uuid()}).strict().parse(input)
 const grp=await one(q,'select id,created_by from chat_groups where id=$1',[d.groupId])
 check(grp,'Group chat not found.',404)
 check(grp.created_by!==d.userId,'The group creator cannot be removed.',400)
 await q.query('delete from chat_group_members where group_id=$1 and user_id=$2',[d.groupId,d.userId])
 return {groupId:d.groupId,userId:d.userId}
}
export async function searchChatUsers(q:Query,userId:string,rawQuery:string){
 await activeUser(q,userId)
 const term=rawQuery.trim()
 if(!term)return []
 const pattern=`%${term}%`
 return rows(q,`select id,name,role,coalesce(nullif(store_name,''),name) display_name,email
  from profiles
  where not suspended and id<>$1 and (role<>'RESELLER' or approval='approved')
   and (name ilike $2 or coalesce(store_name,'') ilike $2 or email ilike $2)
  order by case when role='ADMIN' then 0 when role='RESELLER' then 1 else 2 end, name
  limit 12`,[userId,pattern])
}
