import {NextResponse,type NextRequest} from 'next/server'
import {createServerClient} from '@supabase/ssr'
export async function proxy(req:NextRequest){
 if(!process.env.NEXT_PUBLIC_SUPABASE_URL)return NextResponse.next()
 let res=NextResponse.next({request:req})
 const sb=createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,{cookies:{getAll:()=>req.cookies.getAll(),setAll(v){v.forEach(c=>req.cookies.set(c.name,c.value));res=NextResponse.next({request:req});v.forEach(c=>res.cookies.set(c.name,c.value,c.options))}}})
 await sb.auth.getUser()
 return res
}
export const config={matcher:['/','/account','/api/workspace','/api/action']}
