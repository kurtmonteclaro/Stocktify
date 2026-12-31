import {z} from 'zod'
import {actor,failure,rate} from '@/lib/auth'
import {check,database,one} from '@/lib/db'
import {release} from '@/lib/commerce'
import {checkPayment,claimCheck} from '@/lib/paymongo'
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
 try{
 const id=z.string().regex(/^SP-\d{8}-\d+$/).parse((await params).id),u=await actor();await rate(u.id+'-poll',90)
 const db=await database()
 const auto=await one(db,"select 1 from purchase_orders o join payments p on p.order_id=o.id where o.id=$1 and (o.owner_id=$2 or $3) and o.method='QR Ph' and p.intent is not null and p.provider_id is null",[id,u.id,u.role==='ADMIN'])
 // Never let an automatic order run out unless PayMongo has just said it is unpaid.
 let mayExpire=!auto
 if(auto&&await claimCheck(db,id)){try{await checkPayment(db,id);mayExpire=true}catch(e){console.error('Payment check failed',id,(e as Error).name)}}
 const status=await db.tx(async q=>{
 const o=await one(q,'select * from purchase_orders where id=$1 and (owner_id=$2 or $3) for update',[id,u.id,u.role==='ADMIN'])
 check(o,'Order unavailable.',404)
 if(mayExpire&&['Pending','Awaiting Payment'].includes(o.status)&&+new Date(o.expires_at)<=Date.now()){await release(q,o,'Expired');return 'Expired'}
 return o.status
 })
 return Response.json({status},{headers:{'Cache-Control':'private, no-store'}})
 }catch(e){return failure(e)}
}
