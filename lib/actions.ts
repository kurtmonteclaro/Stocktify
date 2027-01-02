import {z} from 'zod'
import {parse} from 'csv-parse/sync'
import {database,check,rows,one} from './db'
import {assertRole} from './rbac'
import {getPrivateFileUrl,privateFileExists} from './storage'
import {saveBuyerLink,buyerSheet,cancelSentStock,approveReseller,declineReseller,sendStockInChat,checkApproved,addTestStock,setResellerPrice,savePoDefaults,sellToReseller,releaseUnpaid,confirmPayment,setTester,submitPayment,undoOrder,active,reserve,deliver,release,saveProduct,updateProductPrice,saveOrderNotes,customerOrder,customerStatus,releaseCustomerOrder,getDeliveryCard,shopOrder,shopOrderPay,shopOrderCancel,reportDefective,replaceDefective,refundDefective,updateDefectiveNotes,updateResellerStockItem,sendChatMessage,createChatGroup,addChatGroupMember,removeChatGroupMember,searchChatUsers,buySchema,money} from './commerce'
import {createQR,gatewayKey} from './paymongo'
import {syncSheet} from './sheets'
const orderId=z.string().regex(/^SP-\d{8}-\d+$/),idSchema=z.object({id:orderId})
const text=z.string().trim().max(180)
const fields=z.object({enabled:z.boolean(),gcash_name:text,gcash_number:text,gcash_qr:text,bank_name:text,bank_account:text,bank_number:text,bank_qr:text,instructions:z.string().max(2000)})
function ownedFile(path:string,owner:string,kind:string){return new RegExp('^'+owner+'/'+kind+'/[a-f0-9-]{36}\\.(png|jpeg|webp)$').test(path)}
export async function action(u:any,op:string,input:unknown){
 checkApproved(u)
 const db=await database(),admin=u.role==='ADMIN'
 if(op==='buy'){
  assertRole(u,'RESELLER')
  const d=buySchema.parse(input);if(d.method==='QR Ph')gatewayKey()
  if(d.proof){check(ownedFile(d.proof,u.id,'proof'),'Invalid receipt.');check(await privateFileExists(d.proof),'Upload your proof of payment first.')}
  const {fresh,order,autoApproved}=await db.tx(q=>reserve(q,u.id,d))
  if(fresh&&d.method==='QR Ph'){try{await createQR(order,u)}catch(e){await db.tx(async q=>release(q,await one(q,'select * from purchase_orders where id=$1 for update',[order.id]),'Failed'));throw e}}
  return {id:order.id,autoApproved:Boolean(autoApproved)}
 }
 if(op==='sync'){assertRole(u,'RESELLER');await syncSheet(u.id);return {}}
 if(['settings','saveQrChannel','deleteQrChannel'].includes(op)){assertRole(u,['ADMIN','RESELLER'])}
 return db.tx(async q=>{
  const audit=async(detail:string)=>{await q.query('insert into audit_logs(actor,action,detail) values($1,$2,$3)',[u.id,op,detail])}
  if(['buyerSheet','product','updatePrice','import','archive','suspend','preApprove','pricing','approve','reject','undoOrder','setTester','addTestStock','sellToReseller','sendStockInChat','cancelSentStock','approveReseller','declineReseller','replaceDefective','refundDefective','defectiveNotes','createChatGroup','addChatGroupMember','removeChatGroupMember'].includes(op)){assertRole(u,'ADMIN');await active(q,u.id,'ADMIN')}
  if(['proof','codes','saveResellerSellPrice','reportDefective','updateResellerStockItem','saveGalleryImage','deleteGalleryImage','galleryImageUrl'].includes(op))assertRole(u,'RESELLER')
  if(['shopOrder','shopPay','shopCancel','resellerQr'].includes(op))assertRole(u,'CUSTOMER')
  if(['saveBuyerLink','payment','qr','cancel','saveQrChannel','deleteQrChannel','customer','savePoDefaults','customerStatus','releaseCustomerOrder','releaseUnpaid','deliveryCard','saveInstructions','orderNotes','saveMessagePreset','deleteMessagePreset'].includes(op))assertRole(u,['ADMIN','RESELLER'])
  if(['qrChannelUrl','chatSend','chatSearch'].includes(op))assertRole(u,['ADMIN','RESELLER','CUSTOMER'])
  switch(op){
   case 'product':{const p=await saveProduct(q,input);await audit(p.id);return p}
   case 'updatePrice':{const p=await updateProductPrice(q,input);await audit(`price:${p.id}:${p.price}`);return p}
   case 'import':{
    const {csv}=z.object({csv:z.string().max(1000000)}).parse(input)
    let entries:any[];try{entries=parse(csv,{columns:true,skip_empty_lines:true,bom:true,trim:true})}catch{check(false,'Invalid CSV. Use the exported inventory headers and quote multiline fields.')}
    check(entries.length>0&&entries.length<=500,'Import between 1 and 500 product rows.')
    for(const r of entries)await saveProduct(q,{id:r.id||undefined,name:r.name,game:r.game,category:r.category,subtype:r.subtype||'Standard',description:r.description||'',cost:Math.round(Number(r.cost)*100),price:Math.round(Number(r.price)*100),threshold:Number(r.threshold||10),qty:Number(r.qty||0),raw:r.raw||''})
    await audit(entries.length+' rows');return {}
   }
   case 'archive':{const d=z.object({id:z.uuid(),archived:z.boolean()}).parse(input);await q.query('update products set archived=$2 where id=$1',[d.id,d.archived]);await audit(d.id);return {}}
   case 'suspend':{const d=z.object({id:z.uuid(),suspended:z.boolean()}).parse(input);await q.query("update profiles set suspended=$2 where id=$1 and role='RESELLER'",[d.id,d.suspended]);await audit(d.id);return {}}
   case 'preApprove':{
    const d=z.object({id:z.uuid(),preApproved:z.boolean()}).parse(input)
    await q.query("update profiles set pre_approved=$2 where id=$1 and role='RESELLER'",[d.id,d.preApproved])
    await q.query("insert into notifications(owner_id,title,body) values($1,$2,$3)",[d.id,d.preApproved?'Orders pre-approved':'Pre-approval removed',d.preApproved?'Your stock orders are now delivered instantly. Admin still confirms each payment afterwards.':'Your stock orders will require manual admin payment verification.'])
    await audit(`preApprove:${d.id}:${d.preApproved}`)
    return {}
   }
   case 'setTester':{const r=await setTester(q,input);await audit(`${r.id}:${(input as any).tester}`);return r}
   case 'addTestStock':{const r=await addTestStock(q,input);await audit(`${r.id}:${(input as any).qty}`);return r}
   case 'pricing':{const r=await setResellerPrice(q,input);await audit(r.id);return {}}
   case 'customer':return customerOrder(q,u.id,input)
   case 'saveBuyerLink':return saveBuyerLink(q,u.id,input)
   case 'buyerSheet':return buyerSheet(q)
   case 'savePoDefaults':return savePoDefaults(q,u.id,input)
   case 'sellToReseller':{const r=await sellToReseller(q,u.id,input);await audit(r.id);return r}
   case 'sendStockInChat':{const r=await sendStockInChat(q,u.id,input);await audit(r.id);return r}
   case 'cancelSentStock':{const r=await cancelSentStock(q,input);await audit(r.id);return r}
   case 'approveReseller':{const r=await approveReseller(q,input);await audit(r.id);return r}
   case 'declineReseller':{const r=await declineReseller(q,input);await audit(r.id);return r}
   case 'orderNotes':return saveOrderNotes(q,u.id,input)
   case 'chatSend':return sendChatMessage(q,u.id,input)
   case 'createChatGroup':return createChatGroup(q,u.id,input)
   case 'addChatGroupMember':return addChatGroupMember(q,u.id,input)
   case 'removeChatGroupMember':return removeChatGroupMember(q,u.id,input)
   case 'chatSearch':{const {query}=z.object({query:z.string().max(120)}).strict().parse(input);return {users:await searchChatUsers(q,u.id,query)}}
   case 'saveMessagePreset':{
    const d=z.object({id:z.uuid().optional(),label:z.string().trim().min(1,'Enter a preset label.').max(80),body:z.string().trim().min(1,'Enter a message body.').max(2000)}).strict().parse(input)
    if(d.id){
     const row=await one(q,'update reseller_message_presets set label=$2,body=$3 where id=$1 and owner_id=$4 returning *',[d.id,d.label,d.body,u.id])
     check(row,'Message preset unavailable.',404)
     return row
    }
    return one(q,'insert into reseller_message_presets(owner_id,label,body) values($1,$2,$3) returning *',[u.id,d.label,d.body])
   }
   case 'deleteMessagePreset':{
    const {id}=z.object({id:z.uuid()}).parse(input)
    await q.query('delete from reseller_message_presets where id=$1 and owner_id=$2',[id,u.id])
    return {}
   }
   case 'customerStatus':{const d=z.object({id:orderId,status:z.enum(['Paid','Completed','Cancelled']),reference:text}).parse(input);await customerStatus(q,u.id,d.id,d.status,d.reference);return {}}
   case 'releaseCustomerOrder':{const d=z.object({id:orderId,reference:text.optional().default('')}).parse(input);return releaseCustomerOrder(q,u.id,d.id,d.reference)}
   case 'releaseUnpaid':{const {id}=idSchema.parse(input);return releaseUnpaid(q,u.id,id)}
   case 'deliveryCard':{const {id}=idSchema.parse(input);return getDeliveryCard(q,u.id,id)}
   case 'saveInstructions':{
    const d=z.object({product:z.uuid(),instructions:z.string().max(4000)}).parse(input)
    await q.query(`insert into reseller_instructions(owner_id,product_id,instructions,updated_at) values($1,$2,$3,now()) on conflict(owner_id,product_id) do update set instructions=excluded.instructions,updated_at=now()`,[u.id,d.product,d.instructions.trim()])
    return {}
   }
   case 'saveResellerSellPrice':{
    const d=z.object({product:z.uuid(),sellPrice:money.min(100)}).parse(input)
    await q.query(`insert into reseller_instructions(owner_id,product_id,sell_price,updated_at) values($1,$2,$3,now()) on conflict(owner_id,product_id) do update set sell_price=excluded.sell_price,updated_at=now()`,[u.id,d.product,d.sellPrice])
    return {}
   }
   case 'reportDefective':{const r=await reportDefective(q,u.id,input);await audit(`defective:${r.order_id}`);return r}
   case 'updateResellerStockItem':{const r=await updateResellerStockItem(q,u.id,input);await audit(`resellerStock:${r.itemId}:${r.state}`);return r}
   case 'replaceDefective':{const r=await replaceDefective(q,u.id,input);await audit(`replaceDefective:${r.id}`);return r}
   case 'refundDefective':{const r=await refundDefective(q,u.id,input);await audit(`refundDefective:${r.id}`);return r}
   case 'defectiveNotes':{const r=await updateDefectiveNotes(q,u.id,input);await audit(`defectiveNotes:${r.id}`);return r}
   case 'saveQrChannel':{
    const maxSlots=u.role==='RESELLER'?10:20
    const d=z.object({id:z.uuid().optional(),slot:z.number().int().min(1).max(maxSlots).optional().default(1),label:text.min(1),account_name:text.optional().default(''),account_number:text.optional().default(''),qr_path:text.optional().default(''),instructions:z.string().max(2000).optional().default(''),enabled:z.boolean().optional().default(true)}).parse(input)
    let qrUrl=''
    if(d.qr_path){check(ownedFile(d.qr_path,u.id,'qr'),'Invalid QR image.');check(await privateFileExists(d.qr_path),'Upload a QR image first.');qrUrl=await getPrivateFileUrl(d.qr_path,3600)}
    if(d.id){
     const row=await one(q,'update payment_qr_channels set slot=$2,label=$3,account_name=$4,account_number=$5,qr_path=$6,qr_url=$7,instructions=$8,enabled=$9 where id=$1 and owner_id=$10 returning *',[d.id,d.slot,d.label,d.account_name,d.account_number,d.qr_path,qrUrl,d.instructions,d.enabled,u.id])
     check(row,'QR channel unavailable.',404)
     await audit('QR channel updated: '+d.label);return row
    }
    if(u.role==='RESELLER'){
     const existing=await one(q,'select count(*)::int n from payment_qr_channels where owner_id=$1',[u.id])
     check(Number(existing?.n||0)<10,'You can save up to 10 payment QR methods.',400)
    }
    const row=await one(q,'insert into payment_qr_channels(owner_id,slot,label,account_name,account_number,qr_path,qr_url,instructions,enabled) values($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *',[u.id,d.slot,d.label,d.account_name,d.account_number,d.qr_path,qrUrl,d.instructions,d.enabled])
    await audit('QR channel created: '+d.label);return row
   }
   case 'saveGalleryImage':{
    const d=z.object({product:z.uuid(),path:text.min(1),caption:text.optional().default('')}).parse(input)
    check(ownedFile(d.path,u.id,'gallery'),'Invalid gallery image.')
    check(await privateFileExists(d.path),'Upload an image first.')
    const row=await one(q,'insert into reseller_item_gallery(owner_id,product_id,image_path,caption) values($1,$2,$3,$4) returning *',[u.id,d.product,d.path,d.caption])
    return row
   }
   case 'deleteGalleryImage':{
    const {id}=z.object({id:z.uuid()}).parse(input)
    await q.query('delete from reseller_item_gallery where id=$1 and owner_id=$2',[id,u.id])
    return {}
   }
   case 'galleryImageUrl':{
    const {id}=z.object({id:z.uuid()}).parse(input)
    const row=await one(q,'select image_path from reseller_item_gallery where id=$1 and owner_id=$2',[id,u.id])
    check(row?.image_path,'Gallery image unavailable.',404)
    return {url:await getPrivateFileUrl(row.image_path,3600)}
   }
   case 'deleteQrChannel':{
    const {id}=z.object({id:z.uuid()}).parse(input)
    await q.query('delete from payment_qr_channels where id=$1 and owner_id=$2',[id,u.id])
    await audit('QR channel deleted');return {}
   }
   case 'qrChannelUrl':{
    const {id}=z.object({id:z.uuid()}).parse(input)
    const ch=await one(q,'select c.owner_id,c.qr_path,c.qr_url,c.enabled,p.role owner_role from payment_qr_channels c join profiles p on p.id=c.owner_id where c.id=$1',[id])
    check(ch&&(ch.qr_path||ch.qr_url),'QR image unavailable.',404)
    const allowed=ch.owner_id===u.id||u.role==='ADMIN'||(u.role==='RESELLER'&&ch.owner_role==='ADMIN'&&ch.enabled)||(u.role==='CUSTOMER'&&ch.owner_role==='RESELLER'&&ch.enabled)
    check(allowed,'Access denied.',403)
    return {url:ch.qr_path?await getPrivateFileUrl(ch.qr_path,300):ch.qr_url}
   }
   case 'shopOrder':return shopOrder(q,u.id,input)
   case 'shopPay':{const d=z.object({id:orderId,reference:text}).parse(input);await shopOrderPay(q,u.id,d.id,d.reference);return {}}
   case 'shopCancel':{const {id}=idSchema.parse(input);await shopOrderCancel(q,u.id,id);return {}}
   case 'resellerQr':{
    const d=z.object({reseller:z.uuid(),type:z.enum(['gcash','bank'])}).parse(input)
    const s=await one(q,`select s.${d.type}_qr path, s.enabled, p.payment_qr_url from profiles p left join payment_settings s on s.owner_id=p.id where p.id=$1 and p.role='RESELLER' and not p.suspended`,[d.reseller])
    check(s,'Reseller unavailable.',404)
    if(s.enabled&&s.path)return {url:await getPrivateFileUrl(s.path,300)}
    if(s.payment_qr_url)return {url:s.payment_qr_url}
    check(false,'This reseller has not uploaded a payment QR yet.',404)
   }
   case 'undoOrder':{const {id}=idSchema.parse(input);await undoOrder(q,id);await audit(id);return {}}
   case 'proof':case 'cancel':case 'approve':case 'reject':{
    const {id}=idSchema.parse(input),o=await one(q,'select * from purchase_orders where id=$1 for update',[id]);check(o&&(admin||o.owner_id===u.id),'Order unavailable.',404)
    if(op==='cancel'){check(['Pending','Awaiting Payment'].includes(o.status),'This order cannot be cancelled.');await release(q,o,'Cancelled');return {}}
    check(o.method!=='QR Ph','Automatic payments require a verified webhook.')
    if(op==='proof'){const d=z.object({path:text.optional().default(''),reference:z.union([z.literal(''),z.string().trim().min(4,'Enter at least 4 characters of the payment reference.').max(100)]).optional().default('')}).parse(input)
     if(d.path){check(ownedFile(d.path,u.id,'proof'),'Invalid receipt.');check(await privateFileExists(d.path),'Upload your proof of payment first.')}
     return submitPayment(q,u.id,id,d.reference,d.path)
    }else if(op==='approve'&&o.status==='Completed'){
     await confirmPayment(q,o);await audit(id)
    }else{
     const allowedStatuses=op==='approve'?['Pending','Awaiting Payment','Pending Verification']:['Pending Verification']
     check(allowedStatuses.includes(o.status),op==='approve'?'This order cannot be approved in its current state.':'Payment is not awaiting review.',409)
     if(op==='approve')await deliver(q,o,null);else await release(q,o,'Failed')
     await audit(id)}
    return {}
   }
   case 'settings':{
    const d=fields.parse(input);for(const p of [d.gcash_qr,d.bank_qr]){if(p){check(ownedFile(p,u.id,'qr'),'Invalid QR image.');check(await privateFileExists(p),'Upload an official QR image first.')}}
    if(d.enabled&&d.gcash_qr)check(d.gcash_name&&d.gcash_number,'Enter the GCash account name and number.')
    if(d.enabled&&d.bank_qr)check(d.bank_name&&d.bank_account&&d.bank_number,'Complete the receiving bank details.')
    if(d.enabled)check((d.gcash_qr&&d.gcash_name&&d.gcash_number)||(d.bank_qr&&d.bank_name&&d.bank_account&&d.bank_number),'Complete at least one payment account and upload its official QR.')
    await q.query(`insert into payment_settings(owner_id,enabled,gcash_name,gcash_number,gcash_qr,bank_name,bank_account,bank_number,bank_qr,instructions) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     on conflict(owner_id) do update set enabled=excluded.enabled,gcash_name=excluded.gcash_name,gcash_number=excluded.gcash_number,gcash_qr=excluded.gcash_qr,bank_name=excluded.bank_name,bank_account=excluded.bank_account,bank_number=excluded.bank_number,bank_qr=excluded.bank_qr,instructions=excluded.instructions`,[u.id,d.enabled,d.gcash_name,d.gcash_number,d.gcash_qr,d.bank_name,d.bank_account,d.bank_number,d.bank_qr,d.instructions])
    await audit('Receiving accounts updated');return {}
   }
   case 'name':{
    const d=z.object({name:text.min(1),storeName:text.optional(),paymentQrUrl:z.string().trim().max(500).optional(),vouchUrl:z.string().trim().max(500).optional()}).parse(input)
    if(d.vouchUrl)check(/^https?:\/\/.+/.test(d.vouchUrl),'Vouch URL must start with http:// or https://.')
    if(u.role==='RESELLER'){
     if(d.paymentQrUrl)check(/^https?:\/\/.+/.test(d.paymentQrUrl),'Payment QR URL must start with http:// or https://.')
     await q.query('update profiles set name=$2,store_name=coalesce($3,store_name),payment_qr_url=coalesce($4,payment_qr_url),vouch_url=coalesce($5,vouch_url) where id=$1',[u.id,d.name,d.storeName??null,d.paymentQrUrl??null,d.vouchUrl??null])
    }else if(u.role==='ADMIN'){
     await q.query('update profiles set name=$2,vouch_url=coalesce($3,vouch_url) where id=$1',[u.id,d.name,d.vouchUrl??null])
    }else{
     await q.query('update profiles set name=$2 where id=$1',[u.id,d.name])
    }
    return {}
   }
   case 'seen':{const d=z.object({id:z.uuid().optional(),ids:z.array(z.uuid()).min(1).max(200).optional()}).parse(input),ids=d.ids||(d.id?[d.id]:null);await q.query('update notifications set seen=true where owner_id=$1 and not seen and ($2::uuid[] is null or id=any($2::uuid[]))',[u.id,ids]);return {}}
   case 'codes':{const d=z.object({id:z.uuid().optional(),order:orderId.optional()}).parse(input)
    return {items:await rows(q,`select p.name,i.secret,r.state from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on p.id=i.product_id where r.owner_id=$1 and ($2::uuid is null or p.id=$2) and ($3::text is null or r.customer_order=$3) order by p.name`,[u.id,d.id||null,d.order||null])}}
   case 'payment':{const {id}=idSchema.parse(input);const p=await one(q,'select p.qr,p.proof,o.recipient,o.method from payments p join purchase_orders o on o.id=p.order_id where o.id=$1 and (o.owner_id=$2 or $3)',[id,u.id,admin]);check(p,'Order unavailable.',404)
    if(p.recipient){const qrPath=p.recipient.qr_path||(p.method==='Manual Bank'?p.recipient.bank_qr:p.recipient.gcash_qr);if(qrPath){p.qr=await getPrivateFileUrl(qrPath,300)}}
    if(p.proof){p.proof=await getPrivateFileUrl(p.proof,180)}return p}
   case 'qr':{const d=z.object({recipient:z.enum(['merchant','self']),type:z.enum(['bank','gcash'])}).parse(input)
    const s=await one(q,`select ${d.type}_qr path from payment_settings where ${d.recipient==='merchant'?"enabled and owner_id=(select id from profiles where role='ADMIN')":'owner_id=$1'}`,d.recipient==='merchant'?[]:[u.id]);check(s?.path,'No official QR has been uploaded.')
    return {url:await getPrivateFileUrl(s.path,300)}}
   default:check(false,'Unknown operation.',404)
  }
 })
}
