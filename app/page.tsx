import {redirect} from 'next/navigation'
import {actor} from '@/lib/auth'
import {AppError} from '@/lib/db'
import {roleHome} from '@/lib/rbac'
import {getPublicCatalog} from '@/lib/public-catalog'
import {LandingPage} from '@/components/landing'

export const dynamic = 'force-dynamic'

export default async function Home({ searchParams }: { searchParams: Promise<{ landing?: string }> }) {
  const params = await searchParams
  if (params.landing !== '1') {
    try {
      const user = await actor()
      redirect(user.role !== 'ADMIN' && user.role_confirmed === false ? '/onboarding' : roleHome(user.role))
    } catch (e) {
      if (!(e instanceof AppError && e.status === 401)) throw e
    }
  }

  const items = await getPublicCatalog()
  return <LandingPage items={items} />
}
