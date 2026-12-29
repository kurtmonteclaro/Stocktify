import {cookies} from 'next/headers'
import {NextResponse} from 'next/server'
import {auth} from '@/lib/auth'
import {database,one} from '@/lib/db'
import {roleHome} from '@/lib/rbac'
import {isConfiguredAdminEmail} from '@/lib/session'

export async function GET(req: Request) {
  const url = new URL(req.url)
  const baseOrigin = process.env.APP_ORIGIN || url.origin
  const code = url.searchParams.get('code')
  const store = await cookies()
  const savedRole = store.get('sp_oauth_role')?.value
  store.delete('sp_oauth_role')

  if (code) {
    const client = await auth()
    const { error } = await client.auth.exchangeCodeForSession(code)
    if (!error) {
      if (url.searchParams.get('reset') === '1') {
        return NextResponse.redirect(new URL('/account?mode=reset', baseOrigin))
      }
      const { data } = await client.auth.getUser()
      if (data.user) {
        const db = await database()
        const profile = await one(db, 'select * from profiles where id = $1', [data.user.id])
        if (profile) {
          if (profile.role === 'ADMIN' && !isConfiguredAdminEmail(profile.email)) {
            await db.query("update profiles set role = 'CUSTOMER', role_confirmed = false where id = $1", [profile.id])
            return NextResponse.redirect(new URL('/onboarding', baseOrigin))
          }
          if (profile.role !== 'ADMIN' && (savedRole === 'RESELLER' || savedRole === 'CUSTOMER')) {
            await db.query("update profiles set role = $2, role_confirmed = true where id = $1 and role <> 'ADMIN'", [
              profile.id,
              savedRole,
            ])
            return NextResponse.redirect(new URL(roleHome(savedRole), baseOrigin))
          }
          if (profile.role !== 'ADMIN' && profile.role_confirmed === false) {
            return NextResponse.redirect(new URL('/onboarding', baseOrigin))
          }
          return NextResponse.redirect(new URL(roleHome(profile.role), baseOrigin))
        }
      }
      return NextResponse.redirect(new URL('/', baseOrigin))
    }
  }
  return NextResponse.redirect(new URL('/login?error=The+sign-in+link+expired', baseOrigin))
}
