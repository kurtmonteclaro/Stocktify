import {database,rows,one,sample} from './db'
import {expire} from './commerce'
export async function snapshot(u:any){
 const db=await database(),admin=u.role==='ADMIN'
 await db.tx(expire)
 const [products,orders,customers,resellers,stock,notifications,settings,merchant,sheet,pricing]=await Promise.all([
 rows(db,`select p.id,p.name,p.description,p.archived,p.threshold,g.name game,c.name category,s.name subtype,coalesce(r.price,p.price) price,${admin?'p.cost,':''}
 count(i.id) filter(where state='Available')::int available,${admin?"count(i.id) filter(where state='Reserved')::int reserved,count(i.id) filter(where state='Sold')::int sold,coalesce(sum(i.cost) filter(where state<>'Sold'),0)::float8 capital,":''}p.created_at
 from products p join games g on g.id=p.game_id join categories c on c.id=p.category_id join subtypes s on s.id=p.subtype_id left join reseller_pricing r on r.product_id=p.id and r.owner_id=$1 left join inventory_items i on i.product_id=p.id
 where ${admin?'true':'not p.archived'} group by p.id,g.name,c.name,s.name,r.price order by p.name`,[u.id]),
 rows(db,`select o.id,o.owner_id,f.name buyer,o.total::float8 total,o.method,o.status,o.expires_at,o.created_at,i.qty,i.price,i.product_id,i.product_name,0 discount,t.revenue::float8 net_revenue,t.id is not null delivered,p.status payment_status,coalesce(p.reference,p.provider_id) reference,p.paid_at,p.proof is not null has_proof,${admin?'i.cost::float8':'o.total::float8'} cost,'Purchase' kind from purchase_orders o join purchase_order_items i on i.order_id=o.id join payments p on p.order_id=o.id join profiles f on f.id=o.owner_id left join transactions t on t.purchase_id=o.id ${admin?'':'where o.owner_id=$1'} order by o.created_at desc`,admin?[]:[u.id]),
 admin?[]:rows(db,`select o.*,o.total::float8 total,i.product_name,i.product_id,i.price,i.qty,i.cost::float8 cost,'Customer' kind,case when status in ('Paid','Completed') then 'Paid' else status end payment_status from customer_orders o join customer_order_items i on i.order_id=o.id where o.owner_id=$1 order by created_at desc`,[u.id]),
 admin?rows(db,"select id,name,email,created_at,suspended from profiles where role='RESELLER' order by name"):[],
 admin?[]:rows(db,`select r.item_id id,r.state,r.price,r.order_id,r.customer_order,i.product_id,p.name product_name from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on p.id=i.product_id where r.owner_id=$1 order by i.created_at,i.id`,[u.id]),
 rows(db,'select * from notifications where owner_id=$1 order by created_at desc',[u.id]),
 one(db,'select * from payment_settings where owner_id=$1',[u.id]),
 one(db,"select s.*,p.name merchant_name from payment_settings s join profiles p on p.id=s.owner_id where role='ADMIN' and enabled"),
 one(db,'select email,sheet_id,synced_at from google_sheet_connections where owner_id=$1',[u.id]),
 admin?rows(db,'select * from reseller_pricing'):[]
 ])
 return JSON.parse(JSON.stringify({user:u,sample,products,orders:[...orders,...customers].sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at)),resellers,stock,notifications,settings:settings||{},merchant:merchant||{},sheet:sheet||null,pricing,merchantName:process.env.PAYMONGO_MERCHANT_NAME||'StockPulse'}))
}
