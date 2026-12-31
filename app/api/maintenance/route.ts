import {database,check,rows} from '@/lib/db'
import {expire} from '@/lib/commerce'
import {syncSheet} from '@/lib/sheets'
import {failure} from '@/lib/auth'
import {gatewayKey,sweepPayments} from '@/lib/paymongo'
export const maxDuration=60
export async function GET(req:Request){try{
 check(process.env.CRON_SECRET&&req.headers.get('Authorization')==='Bearer '+process.env.CRON_SECRET,'Unauthorized.',401)
 const db=await database();let configured=true;try{gatewayKey()}catch{configured=false}
 const payments=configured?await sweepPayments(db,'3 days'):null
 const expired=await db.tx(expire)
 await db.query("delete from rate_limits where started<now()-interval '1 day'")
 const due=await db.tx(q=>rows(q,"update google_sheet_connections set next_sync_at=now()+interval '10 minutes' where owner_id in (select owner_id from google_sheet_connections where next_sync_at<=now() order by next_sync_at limit 5 for update skip locked) returning owner_id"))
 const jobs=await Promise.allSettled(due.map(r=>syncSheet(r.owner_id)))
 return Response.json({expired,payments,synced:jobs.filter(j=>j.status==='fulfilled').length},{status:jobs.some(j=>j.status==='rejected')?502:200})
}catch(e){return failure(e)}}
