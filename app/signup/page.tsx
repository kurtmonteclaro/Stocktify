import {redirect} from 'next/navigation'
import {Account} from '@/components/account'
import {actor} from '@/lib/auth'
import {roleHome} from '@/lib/rbac'

export const dynamic = 'force-dynamic'

export default async function SignupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const params = await searchParams
  try {
    const user = await actor()
    redirect(user.role !== 'ADMIN' && user.role_confirmed === false ? '/onboarding' : roleHome(user.role))
  } catch {
    // Unauthenticated: render signup page
  }
  return <Account initial="register" error={params.error || ''} />
}
