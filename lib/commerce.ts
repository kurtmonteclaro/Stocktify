import {z} from 'zod'
import {check,one,rows,type Query} from './db'
export const money=z.number().int().min(0).max(100000000)
const qty=z.number().int().min(1).max(5000)
const word=z.string().trim().min(1).max(120)
export const buySchema=z.object({product:z.uuid(),qty,method:z.enum(['QR Ph','Manual GCash','Manual Bank']),request:z.uuid()}).strict()
export const customerSchema=z.object({request:z.uuid(),product:z.uuid(),qty,price:money,discount:money,buyer:word,method:word,instructions:z.string().max(2000),notes:z.string().max(2000)}).strict()
export const productSchema=z.object({id:z.uuid().optional(),name:word,game:word,category:word,subtype:word,description:z.string().max(2000),cost:money,price:money.min(100),threshold:z.number().int().min(0).max(100000),qty:z.number().int().min(0).max(5000),raw:z.string().max(1000000)}).strict()
export async function notify(q:Query,id:string|null,title:string,body:string){
 await q.query("insert into notifications(owner_id,title,body) select id,$2,$3 from profiles where id=$1 or ($1 is null and role='ADMIN')",[id,title,body])
}
export async function active(q:Query,id:string,role:string){
 const user=await one(q,'select * from profiles where id=$1 for no key update',[id])
 check(user&&user.role===role,'Access denied.',403);check(!user.suspended,'This account is suspended.',403)
 return user
}
export async function reserve(q:Query,owner:string,input:unknown){
 const d=buySchema.parse(input);await active(q,owner,'RESELLER')
 const prior=await one(q,'select * from purchase_orders where request_id=$1 and owner_id=$2',[d.request,owner])
 if(prior){const item=await one(q,'select product_id,qty from purchase_order_items where order_id=$1',[prior.id]);check(item.product_id===d.product&&item.qty===d.qty&&prior.method===d.method,'This request was already used for a different purchase.',409);return {order:prior,fresh:false}}
 let recipient=null
 if(d.method!=='QR Ph'){
 const settings=await one(q,"select s.* from payment_settings s join profiles p on p.id=s.owner_id where p.role='ADMIN' and s.enabled")
 recipient=settings
 check(settings&&(d.method==='Manual GCash'?settings.gcash_qr:settings.bank_qr),'This manual payment method is unavailable.')
 }
 const p=await one(q,`select p.name,coalesce(r.price,p.price) price from products p left join reseller_pricing r on r.product_id=p.id and r.owner_id=$2 where p.id=$1 and not p.archived for share of p`,[d.product,owner])
 check(p,'Product unavailable.')
 const stock=await rows(q,"select id,cost from inventory_items where product_id=$1 and state='Available' order by created_at,id limit $2 for update skip locked",[d.product,d.qty])
 check(stock.length===d.qty,'Insufficient available stock.',409)
 const order=await one(q,'insert into purchase_orders(owner_id,request_id,method,total,recipient) values($1,$2,$3,$4,$5) returning *',[owner,d.request,d.method,p.price*d.qty,recipient?JSON.stringify(recipient):null])
 const ids=stock.map(r=>r.id)
 await q.query('insert into purchase_order_items values($1,$2,$3,$4,$5,$6)',[order.id,d.product,p.name,d.qty,p.price,stock.reduce((s,x)=>s+x.cost,0)])
 await q.query("update inventory_items set state='Reserved' where id=any($1::uuid[])",[ids])
 await q.query('insert into stock_reservations select unnest($1::uuid[]),$2',[ids,order.id])
 await q.query('insert into payments(order_id) values($1)',[order.id])
 await notify(q,null,'New purchase order',order.id)
 return {order,fresh:true}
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
export async function expire(q:Query){
 const due=await rows(q,"select * from purchase_orders where status in ('Pending','Awaiting Payment') and expires_at<=now() order by expires_at limit 250 for update skip locked")
 for(const o of due)await release(q,o,'Expired')
 return due.length
}
export async function deliver(q:Query,order:any,providerId:string|null){
 if(order.status==='Completed'||order.status==='Refunded')return
 if(!['Pending','Awaiting Payment','Pending Verification'].includes(order.status)||(order.status!=='Pending Verification'&&new Date(order.expires_at).getTime()<=Date.now())){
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
 await q.query("update payments set status='Paid',provider_id=$2,paid_at=now() where order_id=$1",[order.id,providerId])
 await q.query('insert into transactions(owner_id,purchase_id,revenue,cost) values($1,$2,$3,$4)',[order.owner_id,order.id,order.total,line.cost])
 await notify(q,order.owner_id,'Payment successful · stock delivered',order.id)
 await notify(q,null,'Payment received',order.id)
 const stock=await one(q,"select (select count(*) from inventory_items where product_id=p.id and state='Available')<=threshold low from products p where id=$1",[line.product_id])
 if(stock.low)await notify(q,null,'Low inventory',line.product_name)
}
export async function customerOrder(q:Query,owner:string,input:unknown){
 const d=customerSchema.parse(input);await active(q,owner,'RESELLER')
 const previous=await one(q,'select * from customer_orders where owner_id=$1 and request_id=$2',[owner,d.request]);if(previous)return previous
 const stock=await rows(q,`select r.item_id,r.price,p.name from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on i.product_id=p.id where r.owner_id=$1 and p.id=$2 and r.state='Available' order by i.created_at,i.id limit $3 for update of r skip locked`,[owner,d.product,d.qty])
 check(stock.length===d.qty,'Insufficient stock in your inventory.',409)
 const total=d.price*d.qty-d.discount;check(total>=0,'Discount exceeds the order subtotal.')
 const o=await one(q,'insert into customer_orders(owner_id,buyer,total,discount,method,instructions,notes,request_id) values($1,$2,$3,$4,$5,$6,$7,$8) returning *',[owner,d.buyer,total,d.discount,d.method,d.instructions,d.notes,d.request])
 await q.query('insert into customer_order_items values($1,$2,$3,$4,$5,$6)',[o.id,d.product,stock[0].name,d.qty,d.price,stock.reduce((n,r)=>n+r.price,0)])
 await q.query("update reseller_inventory set state='Reserved',customer_order=$1 where item_id=any($2::uuid[])",[o.id,stock.map(r=>r.item_id)])
 return o
}
export async function customerStatus(q:Query,owner:string,id:string,status:'Paid'|'Completed'|'Cancelled',ref:string){
 await active(q,owner,'RESELLER')
 const o=await one(q,'select * from customer_orders where id=$1 and owner_id=$2 for update',[id,owner]);check(o,'Order unavailable.',404)
 if(o.status===status)return
 if(status==='Paid'){if(o.method==='Cash'&&!ref)ref='CASH-'+id;check(ref.trim().length>0,'Enter the payment reference before marking this order paid.')}
 check(status==='Completed'?o.status==='Paid':o.status==='Pending','This transition is unavailable.',409)
 await q.query('update customer_orders set status=$2,reference=coalesce(nullif($3,\'\'),reference) where id=$1',[id,status,ref])
 if(status==='Cancelled')await q.query("update reseller_inventory set state='Available',customer_order=null where customer_order=$1",[id])
 if(status==='Completed'){
 await q.query("update reseller_inventory set state='Sold' where customer_order=$1",[id])
 await q.query('insert into transactions(owner_id,customer_id,revenue,cost) select $1,$2,$3,cost from customer_order_items where order_id=$2',[owner,id,o.total])
 await notify(q,owner,'Customer order completed',id)
 }
}
export async function saveProduct(q:Query,input:unknown){
 const d=productSchema.parse(input);const raw=d.raw.split(/\r?\n/).map(v=>v.trim()).filter(Boolean)
 check(!raw.length||raw.length===d.qty,'Enter one stock code per unit.')
 check(new Set(raw).size===raw.length,'Duplicate stock codes in this batch.')
 const tags=[]
 for(const [table,name] of [['games',d.game],['categories',d.category],['subtypes',d.subtype]]){
 tags.push((await one(q,`insert into ${table}(name) values($1) on conflict(name) do update set name=excluded.name returning id`,[name])).id)
 }
 const values=[d.name,...tags,d.description,d.cost,d.price,d.threshold]
 const p=d.id?await one(q,'update products set name=$1,game_id=$2,category_id=$3,subtype_id=$4,description=$5,cost=$6,price=$7,threshold=$8 where id=$9 returning id',[...values,d.id]):await one(q,'insert into products(name,game_id,category_id,subtype_id,description,cost,price,threshold) values($1,$2,$3,$4,$5,$6,$7,$8) returning id',values)
 check(p,'Product unavailable.')
 if(d.qty){
 if(raw.length)await q.query('insert into inventory_items(product_id,secret,cost) select $1,code,$2 from unnest($3::text[]) code',[p.id,d.cost,raw])
 else await q.query('insert into inventory_items(product_id,cost) select $1,$2 from generate_series(1,$3::int)',[p.id,d.cost,d.qty])
 await q.query("insert into notifications(owner_id,title,body) select id,'New stock available',$1 from profiles where role='RESELLER' and not suspended",[d.name])
 }
 return p
}
