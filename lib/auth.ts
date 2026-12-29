import {cookies} from 'next/headers'
import {createServerClient} from '@supabase/ssr'
import {createClient} from '@supabase/supabase-js'
import {database,one,sample,SAMPLE_ADMIN,check,AppError} from './db'
import {ZodError} from 'zod'
export async function auth(){
 const store=await cookies()
 return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{cookies:{getAll:()=>store.getAll(),setAll(values){try{for(const c of values)store.set(c.name,c.value,c.options)}catch{/* Server components only read cookies. */}}}})
}
export function storage(){check(!sample&&process.env.SUPABASE_SERVICE_ROLE_KEY,'Connect private Supabase Storage first.',503);return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{autoRefreshToken:false,persistSession:false}}).storage.from('stockpulse-private')}
export async function actor(){
 let id=SAMPLE_ADMIN
 if(sample&&process.env.NODE_ENV==='development'&&process.env.STOCKPULSE_SAMPLE_ACCOUNT==='reseller')id=(await one(await database(),"select id from profiles where role='RESELLER' order by name limit 1")).id
 if(!sample){const {data}=await (await auth()).auth.getUser();check(data.user,'Sign in to continue.',401);id=data.user.id}
 const p=await one(await database(),'select * from profiles where id=$1',[id]);check(p,'Account profile unavailable.',403);return p
}
export function origin(req:Request){
 const actual=URL.parse(req.headers.get('origin')||'')
 const configured=process.env.APP_ORIGIN
 check(actual&&['https:','http:'].includes(actual.protocol),'Invalid request origin.',403)
 if(configured)check(actual.origin===configured,'Invalid request origin.',403)
 else check(actual.host===req.headers.get('host')&&actual.protocol===new URL(req.url).protocol,'Invalid request origin.',403)
 if(sample)check(process.env.NODE_ENV==='development'&&['localhost','127.0.0.1','[::1]'].includes(actual.hostname),'This sample workspace is read-only on hosted deployments.',403)
}
export async function rate(key:string,limit=90){
 const r=await one(await database(),`insert into rate_limits values($1,now(),1) on conflict(key) do update set hits=case when rate_limits.started<now()-interval '1 minute' then 1 else rate_limits.hits+1 end,started=case when rate_limits.started<now()-interval '1 minute' then now() else rate_limits.started end returning hits`,[key])
 check(r.hits<=limit,'Too many requests. Try again in a minute.',429)
}
export function failure(e:unknown){
 const conflict=(e as any)?.code==='23505'
 const message=e instanceof AppError?e.message:e instanceof ZodError?'Check the submitted fields. '+e.issues.map(i=>i.path.join('.')+' '+i.message).join(', '):conflict?'This entry or payment reference already exists.':'The request could not be completed.'
 if(!(e instanceof AppError||e instanceof ZodError||conflict))console.error('StockPulse request error', (e as any)?.code|| (e as any)?.name)
 return Response.json({error:message},{status:e instanceof AppError?e.status:e instanceof ZodError?400:conflict?409:500})
}
export async function requireMfa(){
 const client=await auth();const {data}=await client.auth.mfa.getAuthenticatorAssuranceLevel()
 const {data:verified}=await client.auth.getClaims()
 const methods=verified?.claims?.amr||[]
 check(methods.some((m:any)=>m.method==='totp'&&Number(m.timestamp)>=Date.now()/1000-600),'Verify your authenticator within ten minutes of saving payment settings.',403)
 check(data?.currentLevel==='aal2','Verify your authenticator in Account settings before changing payment details.',403)
}
