import {z} from 'zod'
import {actor,origin,rate,failure} from '@/lib/auth'
import {action} from '@/lib/actions'
import {check} from '@/lib/db'
export async function POST(req:Request){try{
 origin(req);const u=await actor();await rate(u.id+'-action',90);check(Number(req.headers.get('content-length')||0)<1500000,'Request too large.')
 const {op,input}=z.object({op:z.string().max(40),input:z.unknown()}).parse(await req.json())
 return Response.json(await action(u,op,input)||{})
}catch(e){return failure(e)}}
