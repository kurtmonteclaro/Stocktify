import {z} from 'zod'
import {actor,failure,rate} from '@/lib/auth'
import {check,database,one} from '@/lib/db'
import {release} from '@/lib/commerce'
export async function GET(_:Request,{params}:{params:Promise<{id:string}>}){
 try{
 const id=z.string().regex(/^SP-\d{8}-\d+$/).parse((await params).id),u=await actor();await rate(u.id+'-poll',90)
 const status=await (await database()).tx(async q=>{
 const o=await one(q,'select * from purchase_orders where id=$1 and (owner_id=$2 or $3) for update',[id,u.id,u.role==='ADMIN'])
 check(o,'Order unavailable.',404)
 if(['Pending','Awaiting Payment'].includes(o.status)&&+new Date(o.expires_at)<=Date.now()){await release(q,o,'Expired');return 'Expired'}
 return o.status
 })
 return Response.json({status},{headers:{'Cache-Control':'private, no-store'}})
 }catch(e){return failure(e)}
}
