import {auth} from '@/lib/auth'
import {NextResponse} from 'next/server'
export async function GET(req:Request){
 const url=new URL(req.url),code=url.searchParams.get('code')
 if(code){const {error}=await (await auth()).auth.exchangeCodeForSession(code)
 if(!error)return NextResponse.redirect(new URL(url.searchParams.get('reset')==='1'?'/account?mode=reset':'/',url.origin))}
 return NextResponse.redirect(new URL('/account?error=The+sign-in+link+expired',url.origin))
}
