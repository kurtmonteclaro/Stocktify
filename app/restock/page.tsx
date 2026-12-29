import {requirePageRole} from '@/lib/auth'
import {snapshot} from '@/lib/snapshot'
import {Workspace} from '@/components/workspace'

export const dynamic = 'force-dynamic'

export default async function RestockPage() {
  const user = await requirePageRole('ADMIN')
  return <Workspace initial={await snapshot(user)} />
}
