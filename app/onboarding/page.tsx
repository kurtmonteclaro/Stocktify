import {redirect} from 'next/navigation'
import {actor} from '@/lib/auth'
import {AppError} from '@/lib/db'
import {roleHome} from '@/lib/rbac'
import {RoleOnboarding} from '@/components/account'

export const dynamic = 'force-dynamic'

export default async function OnboardingPage() {
  let user
  try {
    user = await actor()
  } catch (e) {
    if (e instanceof AppError && e.status === 401) redirect('/login')
    throw e
  }
  if (user.role === 'ADMIN' || user.role_confirmed !== false) {
    redirect(roleHome(user.role))
  }
  return <RoleOnboarding email={user.email} name={user.name} />
}
