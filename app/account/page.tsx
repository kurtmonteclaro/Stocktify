import {Account} from '@/components/account'
import {sample} from '@/lib/db'
import {redirect} from 'next/navigation'
export const dynamic='force-dynamic'
export default async function Page({searchParams}:{searchParams:Promise<{mode?:string,error?:string}>}){if(sample)redirect('/');const p=await searchParams;return <Account initial={p.mode==='reset'?'reset':'login'} error={p.error||''}/>}
