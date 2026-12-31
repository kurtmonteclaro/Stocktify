import {actor,failure,rate} from '@/lib/auth'
import {snapshot} from '@/lib/snapshot'
import {after} from 'next/server'
import {database} from '@/lib/db'
import {gatewayKey,sweepPayments} from '@/lib/paymongo'
// Any open workspace keeps an eye out for payments we were never told about.
async function sweep(){try{gatewayKey()}catch{return}try{await sweepPayments(await database())}catch(e){console.error('Payment sweep failed',(e as Error).name)}}
export async function GET(){try{const u=await actor();await rate(u.id+'-read',120);after(sweep);return Response.json(await snapshot(u),{headers:{'Cache-Control':'private, no-store'}})}catch(e){return failure(e)}}
