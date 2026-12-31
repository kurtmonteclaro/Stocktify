import {database,rows,one} from './db'
import {checkApproved,expire,testToolsEnabled} from './commerce'
import {autoPayFor} from './paymongo'

/** Pages refresh every 8 to 12 seconds while on screen, so this long without one means the reseller has left. */
const ONLINE="interval '40 seconds'"
export async function snapshot(u:any){
 checkApproved(u)
 const db=await database(),admin=u.role==='ADMIN',customer=u.role==='CUSTOMER'
 await db.tx(expire)
 await db.query("update profiles set last_seen_at=now() where id=$1 and (last_seen_at is null or last_seen_at<now()-interval '10 seconds')",[u.id])

 if(customer){
  const [shopListings,orders,notifications,chatGroups,chatPeers,chatMessages]=await Promise.all([
   rows(db,`select r.owner_id reseller_id, coalesce(nullif(f.store_name,''),f.name) reseller_name, f.payment_qr_url,
    p.id product_id, p.name product_name, p.description, g.name game, c.name category,
    coalesce(ri.sell_price, min(r.price))::int price, count(r.item_id)::int available,
    coalesce(ps.enabled,false) qr_enabled,
    coalesce(ps.gcash_name,'') gcash_name, coalesce(ps.gcash_number,'') gcash_number, coalesce(ps.gcash_qr,'')<>'' has_gcash_qr,
    coalesce(ps.bank_name,'') bank_name, coalesce(ps.bank_account,'') bank_account, coalesce(ps.bank_number,'') bank_number, coalesce(ps.bank_qr,'')<>'' has_bank_qr,
    coalesce(ps.instructions,'') instructions
    from reseller_inventory r
    join inventory_items i on i.id=r.item_id
    join products p on p.id=i.product_id
    join games g on g.id=p.game_id
    join categories c on c.id=p.category_id
    join profiles f on f.id=r.owner_id
    left join reseller_instructions ri on ri.owner_id=r.owner_id and ri.product_id=p.id
    left join payment_settings ps on ps.owner_id=r.owner_id
    where r.state='Available' and not p.test_only and f.role='RESELLER' and not f.suspended
    group by r.owner_id, f.store_name, f.name, f.payment_qr_url, p.id, g.name, c.name, ri.sell_price, ps.enabled, ps.gcash_name, ps.gcash_number, ps.gcash_qr, ps.bank_name, ps.bank_account, ps.bank_number, ps.bank_qr, ps.instructions
    having count(r.item_id)>0
    order by p.name, reseller_name`),
   rows(db,`select o.*, '' buyer_link, o.total::float8 total, o.owner_id reseller_id, coalesce(nullif(f.store_name,''),f.name) seller_name,
    i.product_name, i.product_id, i.price, i.qty, 'Shop' kind,
    case when o.status in ('Paid','Completed') then 'Paid' else o.status end payment_status,
    coalesce(ps.gcash_name,'') gcash_name, coalesce(ps.gcash_number,'') gcash_number, coalesce(ps.gcash_qr,'')<>'' has_gcash_qr,
    coalesce(ps.bank_name,'') bank_name, coalesce(ps.bank_account,'') bank_account, coalesce(ps.bank_number,'') bank_number, coalesce(ps.bank_qr,'')<>'' has_bank_qr,
    f.payment_qr_url
    from customer_orders o
    join customer_order_items i on i.order_id=o.id
    join profiles f on f.id=o.owner_id
    left join payment_settings ps on ps.owner_id=o.owner_id
    where o.customer_id=$1 order by o.created_at desc`,[u.id]),
   rows(db,'select * from notifications where owner_id=$1 order by created_at desc',[u.id]),
   rows(db,`select g.id,g.room_key,g.name,g.created_at from chat_groups g
    where exists(select 1 from chat_group_members m where m.group_id=g.id and m.user_id=$1)
       or not exists(select 1 from chat_group_members m where m.group_id=g.id)
    order by g.created_at desc`,[u.id]),
   rows(db,`select distinct p.id,p.name,p.role,coalesce(nullif(p.store_name,''),p.name) display_name
    from chat_messages m
    join profiles p on p.id=case when m.sender_id=$1 then m.recipient_id else m.sender_id end
    where m.room_type='dm' and (m.sender_id=$1 or m.recipient_id=$1) and not p.suspended
    order by display_name`,[u.id]),
   rows(db,`select * from (
    select m.id,m.room_key,m.room_type,m.sender_id,m.recipient_id,m.body,m.order_id,m.created_at,
     s.name sender_name,s.role sender_role
    from chat_messages m
    join profiles s on s.id=m.sender_id
    where (m.room_type='dm' and (m.sender_id=$1 or m.recipient_id=$1))
       or (m.room_type='group' and exists(
         select 1 from chat_groups g where g.room_key=m.room_key
         and (exists(select 1 from chat_group_members gm where gm.group_id=g.id and gm.user_id=$1)
              or not exists(select 1 from chat_group_members gm where gm.group_id=g.id))
       ))
    order by m.created_at desc limit 200
   ) sub order by created_at asc`,[u.id]),
  ])
  return JSON.parse(JSON.stringify({user:u,products:[],shopListings,orders,resellers:[],stock:[],notifications,settings:{},merchant:{},sheet:null,pricing:[],chatGroups,chatPeers,chatMessages,merchantName:'MK Gaming Supply'}))
 }

 const [products,orders,customers,resellers,stock,notifications,settings,merchant,sheet,pricing,qrChannels,merchantQrChannels,instructions,defectiveReports,gallery,chatGroups,chatPeers,chatMessages,messagePresets,testProducts]=await Promise.all([
  rows(db,`select p.id,p.name,p.description,p.archived,p.threshold,p.min_units,p.max_units,g.name game,c.name category,s.name subtype,coalesce(r.price,p.price) price,${admin?'p.cost,':''}
   count(i.id) filter(where state='Available')::int available,${admin?"count(i.id) filter(where state='Reserved')::int reserved,count(i.id) filter(where state='Sold')::int sold,coalesce(sum(i.cost) filter(where state<>'Sold'),0)::float8 capital,":''}p.created_at
   from products p join games g on g.id=p.game_id join categories c on c.id=p.category_id join subtypes s on s.id=p.subtype_id left join reseller_pricing r on r.product_id=p.id and r.owner_id=$1 left join inventory_items i on i.product_id=p.id
   where ${u.is_tester?'p.test_only':'not p.test_only'} and ${admin?'true':'not p.archived'} group by p.id,g.name,c.name,s.name,r.price having ${admin?'true':"count(i.id) filter(where state='Available')>0"} order by p.name`,[u.id]),
  rows(db,`select o.id,o.owner_id,f.name buyer,o.total::float8 total,o.method,o.status,o.notes,o.expires_at,o.created_at,i.qty,i.price,i.product_id,i.product_name,0 discount,t.revenue::float8 net_revenue,pr.test_only test,t.id is not null${admin?' and not pr.test_only':''} delivered,p.status payment_status,coalesce(p.reference,p.provider_id) reference,p.paid_at,p.proof is not null has_proof,${admin?'i.cost::float8':'o.total::float8'} cost,'Purchase' kind from purchase_orders o join purchase_order_items i on i.order_id=o.id join payments p on p.order_id=o.id join profiles f on f.id=o.owner_id join products pr on pr.id=i.product_id left join transactions t on t.purchase_id=o.id ${admin?'':'where o.owner_id=$1'} order by o.created_at desc`,admin?[]:[u.id]),
  rows(db,`select o.*,o.total::float8 total,i.product_name,i.product_id,i.price,i.qty,i.cost::float8 cost,'Customer' kind,case when status in ('Paid','Delivering','Completed') then 'Paid' else status end payment_status from customer_orders o join customer_order_items i on i.order_id=o.id where o.owner_id=$1 order by created_at desc`,[u.id]),
  admin?rows(db,`select id,name,email,role,store_name,created_at,suspended,pre_approved,is_tester,approval,last_seen_at,coalesce(last_seen_at>now()-${ONLINE},false) online from profiles where role='RESELLER' order by name`):[],
  admin?[]:rows(db,`select r.item_id id,r.state,r.price,r.order_id,r.customer_order,r.notes,i.secret,i.product_id,p.name product_name,g.name game,c.name category,s.name subtype from reseller_inventory r join inventory_items i on i.id=r.item_id join products p on p.id=i.product_id join games g on g.id=p.game_id join categories c on c.id=p.category_id join subtypes s on s.id=p.subtype_id where r.owner_id=$1 order by g.name,c.name,s.name,p.name,i.created_at,i.id`,[u.id]),
  rows(db,'select * from notifications where owner_id=$1 order by created_at desc',[u.id]),
  one(db,'select * from payment_settings where owner_id=$1',[u.id]),
  one(db,"select s.*,p.name merchant_name from payment_settings s join profiles p on p.id=s.owner_id where role='ADMIN' and enabled"),
  one(db,'select email,sheet_id,synced_at from google_sheet_connections where owner_id=$1',[u.id]),
  admin?rows(db,'select * from reseller_pricing'):[],
  rows(db,'select * from payment_qr_channels where owner_id=$1 order by slot,created_at',[u.id]),
  admin?[]:rows(db,"select c.* from payment_qr_channels c join profiles p on p.id=c.owner_id where p.role='ADMIN' and c.enabled order by c.slot,c.created_at"),
  rows(db,'select product_id,instructions,sell_price,min_qty,max_qty,updated_at from reseller_instructions where owner_id=$1',[u.id]),
  rows(db,`select d.*, d.refund_due::float8 refund_due, f.name reseller_name, coalesce(nullif(f.store_name,''),f.name) reseller_store,
   (select count(*)::int from inventory_items i where i.product_id=d.product_id and i.state='Available') admin_available
   from defective_reports d join profiles f on f.id=d.reseller_id ${admin?'':'where d.reseller_id=$1'} order by d.created_at desc`,admin?[]:[u.id]),
  admin?[]:rows(db,'select id,product_id,image_path,caption,created_at from reseller_item_gallery where owner_id=$1 order by created_at desc',[u.id]),
  admin
   ?rows(db,`select g.id,g.room_key,g.name,g.created_by,g.created_at,
     coalesce((select json_agg(json_build_object('id',p.id,'name',p.name,'display_name',coalesce(nullif(p.store_name,''),p.name),'email',p.email,'role',p.role) order by p.name)
      from chat_group_members gm join profiles p on p.id=gm.user_id where gm.group_id=g.id),'[]'::json) members
    from chat_groups g order by g.created_at desc`)
   :rows(db,`select g.id,g.room_key,g.name,g.created_by,g.created_at from chat_groups g
    where exists(select 1 from chat_group_members m where m.group_id=g.id and m.user_id=$1)
       or not exists(select 1 from chat_group_members m where m.group_id=g.id)
    order by g.created_at desc`,[u.id]),
  rows(db,`select distinct p.id,p.name,p.role,coalesce(nullif(p.store_name,''),p.name) display_name
   from chat_messages m
   join profiles p on p.id=case when m.sender_id=$1 then m.recipient_id else m.sender_id end
   where m.room_type='dm' and (m.sender_id=$1 or m.recipient_id=$1) and not p.suspended
   order by display_name`,[u.id]),
  rows(db,`select * from (
   select m.id,m.room_key,m.room_type,m.sender_id,m.recipient_id,m.body,m.order_id,m.created_at,
    s.name sender_name,s.role sender_role,
    po.status order_status,po.total::float8 order_total,po.method order_method,
    poi.product_name order_product,poi.qty order_qty,
    coalesce(pay.reference,pay.provider_id) order_reference
   from chat_messages m
   join profiles s on s.id=m.sender_id
   left join purchase_orders po on po.id=m.order_id
   left join purchase_order_items poi on poi.order_id=po.id
   left join payments pay on pay.order_id=po.id
   where (m.room_type='dm' and (m.sender_id=$1 or m.recipient_id=$1))
      or (m.room_type='group' and (
        m.room_key='group:general'
        or $2
        or exists(select 1 from chat_groups g where g.room_key=m.room_key and (
          exists(select 1 from chat_group_members gm where gm.group_id=g.id and gm.user_id=$1)
          or not exists(select 1 from chat_group_members gm where gm.group_id=g.id)
        ))
      ))
   order by m.created_at desc limit 200
  ) sub order by created_at asc`,[u.id,admin]),
  rows(db,'select id,label,body,created_at from reseller_message_presets where owner_id=$1 order by created_at desc',[u.id]),
  admin?rows(db,"select p.id,p.name,p.price,p.cost,g.name game,c.name category,s.name subtype,count(i.id) filter(where i.state='Available')::int available from products p join games g on g.id=p.game_id join categories c on c.id=p.category_id join subtypes s on s.id=p.subtype_id left join inventory_items i on i.product_id=p.id where p.test_only group by p.id,g.name,c.name,s.name order by p.name"):[]
 ])
 return JSON.parse(JSON.stringify({user:u,testTools:admin&&testToolsEnabled(),testProducts,autoPay:admin?'':autoPayFor(u),products,shopListings:[],orders:[...orders,...customers].sort((a,b)=>+new Date(b.created_at)-+new Date(a.created_at)),resellers,stock,notifications,settings:settings||{},merchant:merchant||{},sheet:sheet||null,pricing,qrChannels,merchantQrChannels,instructions,defectiveReports,gallery,chatGroups,chatPeers,chatMessages,messagePresets,merchantName:'MK Gaming Supply'}))
}
