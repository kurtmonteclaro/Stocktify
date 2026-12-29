import {z} from 'zod'
import {parse} from 'csv-parse/sync'
import {database,check,rows,one,sample} from './db'
import {requireMfa,storage} from './auth'
import {active,reserve,deliver,notify,release,saveProduct,customerOrder,customerStatus,buySchema,money} from './commerce'
import {createQR,gatewayKey} from './paymongo'
import {syncSheet} from './sheets'
const orderId=z.string().regex(/^SP-\d{8}-\d+$/),idSchema=z.object({id:orderId})
const text=z.string().trim().max(180)
const fields=z.object({enabled:z.boolean(),gcash_name:text,gcash_number:text,gcash_qr:text,bank_name:text,bank_account:text,bank_number:text,bank_qr:text,instructions:z.string().max(2000)})
function ownedFile(path:string,owner:string,kind:string){return new RegExp('^'+owner+'/'+kind+'/[a-f0-9-]{36}\\.(png|jpeg|webp)$').test(path)}
export async function action(u:any,op:string,input:unknown){
 const db=await database(),admin=u.role==='ADMIN'
 if(op==='buy'){
 const d=buySchema.parse(input);if(d.method==='QR Ph')gatewayKey()
 const {fresh,order}=await db.tx(q=>reserve(q,u.id,d))
 if(fresh&&d.method==='QR Ph'){try{await createQR(order,u)}catch(e){await db.tx(async q=>release(q,await one(q,'select * from purchase_orders where id=$1 for update',[order.id]),'Failed'));throw e}}
 return {id:order.id}
 }
 if(op==='sync'){check(!admin,'Reseller account required.',403);await syncSheet(u.id);return {}}
 if(op==='settings'&&!sample)await requireMfa()
 return db.tx(async q=>{
 const audit=async(detail:string)=>{await q.query('insert into audit_logs(actor,action,detail) values($1,$2,$3)',[u.id,op,detail])}
 if(['product','import','archive','suspend','pricing','approve','reject'].includes(op))await active(q,u.id,'ADMIN')
 switch(op){
 case 'product':{const p=await saveProduct(q,input);await audit(p.id);return p}
 case 'import':{
 const {csv}=z.object({csv:z.string().max(1000000)}).parse(input)
 let entries:any[];try{entries=parse(csv,{columns:true,skip_empty_lines:true,bom:true,trim:true})}catch{check(false,'Invalid CSV. Use the exported inventory headers and quote multiline fields.')}
 check(entries.length>0&&entries.length<=500,'Import between 1 and 500 product rows.')
 for(const r of entries)await saveProduct(q,{id:r.id||undefined,name:r.name,game:r.game,category:r.category,subtype:r.subtype||'Standard',description:r.description||'',cost:Math.round(Number(r.cost)*100),price:Math.round(Number(r.price)*100),threshold:Number(r.threshold||10),qty:Number(r.qty||0),raw:r.raw||''})
 await audit(entries.length+' rows');return {}
 }
 case 'archive':{const d=z.object({id:z.uuid(),archived:z.boolean()}).parse(input);await q.query('update products set archived=$2 where id=$1',[d.id,d.archived]);await audit(d.id);return {}}
 case 'suspend':{const d=z.object({id:z.uuid(),suspended:z.boolean()}).parse(input);await q.query("update profiles set suspended=$2 where id=$1 and role='RESELLER'",[d.id,d.suspended]);await audit(d.id);return {}}
 case 'pricing':{const d=z.object({id:z.uuid(),product:z.uuid(),price:money.min(100)}).parse(input);await q.query('insert into reseller_pricing values($1,$2,$3) on conflict(product_id,owner_id) do update set price=excluded.price',[d.product,d.id,d.price]);await audit(d.id);return {}}
 case 'customer':return customerOrder(q,u.id,input)
 case 'customerStatus':{const d=z.object({id:orderId,status:z.enum(['Paid','Completed','Cancelled']),reference:text}).parse(input);await customerStatus(q,u.id,d.id,d.status,d.reference);return {}}
 case 'proof':case 'cancel':case 'approve':case 'reject':{
 const {id}=idSchema.parse(input),o=await one(q,'select * from purchase_orders where id=$1 for update',[id]);check(o&&(admin||o.owner_id===u.id),'Order unavailable.',404)
 if(op==='cancel'){check(['Pending','Awaiting Payment'].includes(o.status),'This order cannot be cancelled.');await release(q,o,'Cancelled');return {}}
 check(o.method!=='QR Ph','Automatic payments require a verified webhook.')
 if(op==='proof'){await active(q,u.id,'RESELLER');const d=z.object({path:text,reference:z.string().trim().min(4).max(100)}).parse(input)
 check(ownedFile(d.path,u.id,'proof'),'Invalid receipt.');const file=await storage().exists(d.path);check(file.data&&!file.error,'Upload your proof of payment first.');check(o.owner_id===u.id&&['Pending','Awaiting Payment'].includes(o.status)&&+new Date(o.expires_at)>Date.now(),'Reservation expired.')
 await q.query("update payments set proof=$2,reference=$3,status='Pending Verification' where order_id=$1",[id,d.path,d.reference.toUpperCase()])
 await q.query("update purchase_orders set status='Pending Verification' where id=$1",[id]);await notify(q,null,'Manual payment awaiting approval',id)
 }else{check(o.status==='Pending Verification','Payment is not awaiting review.',409)
 if(op==='approve')await deliver(q,o,null);else await release(q,o,'Failed')
 await audit(id)}
 return {}
 }
 case 'settings':{
 const d=fields.parse(input);for(const p of [d.gcash_qr,d.bank_qr]){if(p){check(ownedFile(p,u.id,'qr'),'Invalid QR image.');const file=await storage().exists(p);check(file.data&&!file.error,'Upload an official QR image first.')}}
 if(d.enabled&&d.gcash_qr)check(d.gcash_name&&d.gcash_number,'Enter the GCash account name and number.')
 if(d.enabled&&d.bank_qr)check(d.bank_name&&d.bank_account&&d.bank_number,'Complete the receiving bank details.')
 if(d.enabled)check((d.gcash_qr&&d.gcash_name&&d.gcash_number)||(d.bank_qr&&d.bank_name&&d.bank_account&&d.bank_number),'Complete at least one payment account and upload its official QR.')
 await q.query(`insert into payment_settings(owner_id,enabled,gcash_name,gcash_number,gcash_qr,bank_name,bank_account,bank_number,bank_qr,instructions) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
 on conflict(owner_id) do update set enabled=excluded.enabled,gcash_name=excluded.gcash_name,gcash_number=excluded.gcash_number,gcash_qr=excluded.gcash_qr,bank_name=excluded.bank_name,bank_account=excluded.bank_account,bank_number=excluded.bank_number,bank_qr=excluded.bank_qr,instructions=excluded.instructions`,[u.id,d.enabled,d.gcash_name,d.gcash_number,d.gcash_qr,d.bank_name,d.bank_account,d.bank_number,d.bank_qr,d.instructions])
 await audit('Receiving accounts updated');return {}
 }
 case 'name':{const {name}=z.object({name:text.min(1)}).parse(input);await q.query('update profiles set name=$2 where id=$1',[u.id,name]);return {}}
 case 'seen':await q.query('update notifications set seen=true where owner_id=$1 and not seen',[u.id]);return {}
 case 'codes':{const d=z.object({id:z.uuid().optional(),order:orderId.optional()}).parse(input)
 return {items:await rows(q,`select p.name,i.secret,r.state from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on p.id=i.product_id where r.owner_id=$1 and ($2::uuid is null or p.id=$2) and ($3::text is null or r.customer_order=$3) order by p.name`,[u.id,d.id||null,d.order||null])}}
 case 'payment':{const {id}=idSchema.parse(input);const p=await one(q,'select p.qr,p.proof,o.recipient,o.method from payments p join purchase_orders o on o.id=p.order_id where o.id=$1 and (o.owner_id=$2 or $3)',[id,u.id,admin]);check(p,'Order unavailable.',404)
 if(p.recipient){const qrPath=p.method==='Manual Bank'?p.recipient.bank_qr:p.recipient.gcash_qr;if(qrPath){const signed=await storage().createSignedUrl(qrPath,300);p.qr=signed.data?.signedUrl}}
 if(p.proof){const signed=await storage().createSignedUrl(p.proof,180);p.proof=signed.data?.signedUrl}return p}
 case 'qr':{const d=z.object({recipient:z.enum(['merchant','self']),type:z.enum(['bank','gcash'])}).parse(input)
 const s=await one(q,`select ${d.type}_qr path from payment_settings where ${d.recipient==='merchant'?"enabled and owner_id=(select id from profiles where role='ADMIN')":'owner_id=$1'}`,d.recipient==='merchant'?[]:[u.id]);check(s?.path,'No official QR has been uploaded.')
 const {data}=await storage().createSignedUrl(s.path,300);check(data,'QR image unavailable.');return {url:data.signedUrl}}
 default:check(false,'Unknown operation.',404)
 }
 })
}
