import {verifySignature,applyEvent} from '@/lib/paymongo'
import {database,check} from '@/lib/db'
import {failure} from '@/lib/auth'
import {paymentMode} from '@/lib/commerce'
export async function POST(req:Request){try{
 check(Number(req.headers.get('content-length')||0)<=262144,'Webhook payload too large.',413)
 const body=await req.text(),live=paymentMode()!=='test'
 check(Buffer.byteLength(body)<=262144,'Webhook payload too large.',413)
 check(verifySignature(body,req.headers.get('paymongo-signature')||'',process.env.PAYMONGO_WEBHOOK_SECRET||'',live),'Invalid webhook signature.',401)
 await (await database()).tx(q=>applyEvent(q,JSON.parse(body),live));return Response.json({received:true})
}catch(e){return failure(e)}}
