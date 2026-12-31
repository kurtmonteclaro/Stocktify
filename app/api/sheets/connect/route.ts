import {cookies} from 'next/headers'
import {actor,failure,rate} from '@/lib/auth'
import {check} from '@/lib/db'
import {checkApproved} from '@/lib/commerce'
import {googleConfig} from '@/lib/sheets'
export async function GET(){try{
 const u=await actor();checkApproved(u);check(u.role==='RESELLER','Reseller account required.',403);await rate(u.id+'oauth',10)
 const cfg=googleConfig(),state=crypto.randomUUID()
 ;(await cookies()).set('sp_google_state',u.id+':'+state,{httpOnly:true,sameSite:'lax',secure:cfg.redirect.startsWith('https:'),maxAge:600,path:'/api/sheets'})
 const params=new URLSearchParams({client_id:cfg.id,redirect_uri:cfg.redirect,response_type:'code',access_type:'offline',prompt:'consent',scope:'email https://www.googleapis.com/auth/drive.file',state})
 return Response.redirect('https://accounts.google.com/o/oauth2/v2/auth?'+params)
}catch(e){return failure(e)}}
