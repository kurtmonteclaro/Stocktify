import {cookies} from 'next/headers'
import {actor,failure} from '@/lib/auth'
import {check} from '@/lib/db'
import {connectSheet} from '@/lib/sheets'
import {z} from 'zod'
export async function GET(req:Request){try{const u=await actor(),url=new URL(req.url),jar=await cookies()
 const state=z.uuid().parse(url.searchParams.get('state'))
 check(u.role==='RESELLER'&&jar.get('sp_google_state')?.value===u.id+':'+state,'Google authorization expired.',403)
 jar.delete({name:'sp_google_state',path:'/api/sheets'})
 await connectSheet(u,z.string().min(1).max(4096).parse(url.searchParams.get('code')))
 return Response.redirect(new URL('/?view=Settings',url.origin))
}catch(e){return failure(e)}}
