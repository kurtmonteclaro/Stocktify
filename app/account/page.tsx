import {redirect} from 'next/navigation'
import {Account} from '@/components/account'

export const dynamic = 'force-dynamic'

export default async function Page({ searchParams }: { searchParams: Promise<{ mode?: string; error?: string }> }) {
  const p = await searchParams
  if (p.mode === 'reset') {
    return <Account initial="reset" error={p.error || ''} />
  }
  if (p.mode === 'register') {
    redirect('/signup' + (p.error ? '?error=' + encodeURIComponent(p.error) : ''))
  }
  redirect('/login' + (p.error ? '?error=' + encodeURIComponent(p.error) : ''))
}
