import {actor,failure,rate} from '@/lib/auth'
import {snapshot} from '@/lib/snapshot'
export async function GET(){try{const u=await actor();await rate(u.id+'-read',120);return Response.json(await snapshot(u),{headers:{'Cache-Control':'private, no-store'}})}catch(e){return failure(e)}}
