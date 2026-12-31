import {requirePageRole} from '@/lib/auth'
import {snapshot} from '@/lib/snapshot'
import {Workspace} from '@/components/workspace'
import {ApprovalWait} from '@/components/approval'
import {isApproved} from '@/lib/commerce'

export const dynamic = 'force-dynamic'

export default async function ResellerPage() {
  const user = await requirePageRole('RESELLER')
  if (!isApproved(user)) return <ApprovalWait name={user.name} email={user.email} declined={user.approval === 'declined'} />
  return <Workspace initial={await snapshot(user)} />
}
