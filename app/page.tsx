import {redirect} from 'next/navigation'
import {actor} from '@/lib/auth'
import {AppError} from '@/lib/db'
import {snapshot} from '@/lib/snapshot'
import {Workspace} from '@/components/workspace'
export const dynamic='force-dynamic'
export default async function Home(){let user;try{user=await actor()}catch(e){if(e instanceof AppError&&e.status===401)redirect('/account');throw e}
 return <Workspace initial={await snapshot(user)}/>
}
