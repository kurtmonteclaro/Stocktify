import {cookies} from 'next/headers'
import {redirect} from 'next/navigation'
import {createServerClient} from '@supabase/ssr'
import {createClient} from '@supabase/supabase-js'
import {database,one,check,AppError} from './db'
import {roleHome,type Role} from './rbac'
import {SESSION_COOKIE,verifySessionToken} from './session'
import {ZodError} from 'zod'

export function hasSupabaseAuth(){
 return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL&&process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)
}

export async function auth(){
 check(hasSupabaseAuth(),'Supabase Auth is not configured for this environment.',503)
 const store=await cookies()
 return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{cookies:{getAll:()=>store.getAll(),setAll(values){try{for(const c of values)store.set(c.name,c.value,c.options)}catch{/* Server components only read cookies. */}}}})
}

export function storage(){
 check(process.env.NEXT_PUBLIC_SUPABASE_URL&&process.env.SUPABASE_SERVICE_ROLE_KEY,'Configure NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for private storage.',503)
 return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{autoRefreshToken:false,persistSession:false}}).storage.from('stockpulse-private')
}

export async function actor(){
 const store=await cookies()
 const signed=verifySessionToken(store.get(SESSION_COOKIE)?.value)
 if(signed){
  const p=await one(await database(),'select * from profiles where id=$1',[signed.sub])
  check(p,'Account profile unavailable.',403)
  return p
 }
 check(hasSupabaseAuth(),'Sign in to continue.',401)
 const {data}=await (await auth()).auth.getUser()
 check(data.user,'Sign in to continue.',401)
 const p=await one(await database(),'select * from profiles where id=$1',[data.user.id])
 check(p,'Account profile unavailable.',403)
 return p
}

export async function requirePageRole(allowed:Role){
 let user
 try{user=await actor()}catch(e){if(e instanceof AppError&&e.status===401)redirect('/login');throw e}
 if(user.role!=='ADMIN'&&user.role_confirmed===false)redirect('/onboarding')
 if(user.role!==allowed)redirect(roleHome(user.role))
 return user
}

export function origin(req:Request){
 const actual=URL.parse(req.headers.get('origin')||'')
 const configured=(process.env.APP_ORIGIN||'').trim().replace(/\/+$/,'')
 check(actual&&['https:','http:'].includes(actual.protocol),'Invalid request origin.',403)
 if(configured)check(actual.origin===configured,'Invalid request origin.',403)
 else check(actual.host===req.headers.get('host')&&actual.protocol===new URL(req.url).protocol,'Invalid request origin.',403)
}

export async function rate(key:string,limit=90){
 const r=await one(await database(),`insert into rate_limits values($1,now(),1) on conflict(key) do update set hits=case when rate_limits.started<now()-interval '1 minute' then 1 else rate_limits.hits+1 end,started=case when rate_limits.started<now()-interval '1 minute' then now() else rate_limits.started end returning hits`,[key])
 check(r.hits<=limit,'Too many requests. Try again in a minute.',429)
}

export function failure(e:unknown){
 const conflict=(e as any)?.code==='23505'
 const message=e instanceof AppError?e.message:e instanceof ZodError?'Check the submitted fields. '+e.issues.map(i=>i.path.join('.')+' '+i.message).join(', '):conflict?'This entry or payment reference already exists.':'The request could not be completed.'
 if(!(e instanceof AppError||e instanceof ZodError||conflict))console.error('MK Gaming Supply request error', (e as any)?.code|| (e as any)?.name)
 return Response.json({error:message},{status:e instanceof AppError?e.status:e instanceof ZodError?400:conflict?409:500})
}

export async function requireMfa(){
 const store=await cookies()
 if(verifySessionToken(store.get(SESSION_COOKIE)?.value))return
 if(!hasSupabaseAuth())return
 const client=await auth();const {data}=await client.auth.mfa.getAuthenticatorAssuranceLevel()
 const {data:verified}=await client.auth.getClaims()
 const methods=verified?.claims?.amr||[]
 check(methods.some((m:any)=>m.method==='totp'&&Number(m.timestamp)>=Date.now()/1000-600),'Verify your authenticator within ten minutes of saving payment settings.',403)
 check(data?.currentLevel==='aal2','Verify your authenticator in Account settings before changing payment details.',403)
}
