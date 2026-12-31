import {randomUUID} from 'node:crypto'
import {cookies} from 'next/headers'
import {NextResponse} from 'next/server'
import {database,one} from '@/lib/db'
import {setAccountRole} from '@/lib/commerce'
import {roleHome} from '@/lib/rbac'
import {createSessionToken,isConfiguredAdminEmail,SESSION_COOKIE,sessionCookieOptions} from '@/lib/session'

export async function GET(req: Request) {
  const url = new URL(req.url)
  const baseOrigin = process.env.APP_ORIGIN || url.origin
  const code = url.searchParams.get('code')
  const state = url.searchParams.get('state')
  const store = await cookies()
  const savedState = store.get('sp_oauth_state')?.value
  const savedRole = store.get('sp_oauth_role')?.value

  store.delete('sp_oauth_state')
  store.delete('sp_oauth_role')

  if (!code || !state || !savedState || state !== savedState) {
    return NextResponse.redirect(new URL('/login?error=Google+sign-in+expired.+Please+try+again.', baseOrigin))
  }

  const clientId = process.env.AUTH_GOOGLE_ID
  const clientSecret = process.env.AUTH_GOOGLE_SECRET
  if (!clientId || !clientSecret) {
    return NextResponse.redirect(new URL('/login?error=Google+OAuth+is+not+configured.', baseOrigin))
  }

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: `${baseOrigin}/api/auth/google/callback`,
        grant_type: 'authorization_code',
      }),
    })
    const tokenData = await tokenRes.json()
    if (!tokenRes.ok || !tokenData.access_token) {
      return NextResponse.redirect(new URL('/login?error=Google+token+exchange+failed.', baseOrigin))
    }

    const userRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    })
    const googleUser = await userRes.json()
    const email = typeof googleUser?.email === 'string' ? googleUser.email.trim().toLowerCase() : ''
    const name = (typeof googleUser?.name === 'string' ? googleUser.name.trim() : email.split('@')[0] || 'User').slice(0, 100)
    if (!email || googleUser?.email_verified === false) {
      return NextResponse.redirect(new URL('/login?error=A+verified+Google+email+is+required.', baseOrigin))
    }

    const db = await database()
    let profile = await one(db, 'select * from profiles where lower(email) = lower($1)', [email])

    if (!profile) {
      // Google OAuth NEVER creates an ADMIN account; only RESELLER or CUSTOMER
      const id = randomUUID()
      profile = await db.tx(async (q) => {
        await q.query("insert into profiles(id, name, email, role, role_confirmed) values($1, $2, $3, 'CUSTOMER', false)", [id, name, email])
        if (savedRole === 'RESELLER' || savedRole === 'CUSTOMER') await setAccountRole(q, id, savedRole)
        return one(q, 'select * from profiles where id = $1', [id])
      })
    } else if (profile.role === 'ADMIN' && !isConfiguredAdminEmail(email)) {
      // Strictly enforce: non-whitelisted Google emails can never receive ADMIN
      profile = await one(
        db,
        "update profiles set role = 'CUSTOMER', role_confirmed = false where id = $1 returning *",
        [profile.id],
      )
    }

    if (profile.suspended) {
      return NextResponse.redirect(new URL('/login?error=This+account+is+suspended.', baseOrigin))
    }

    store.set(SESSION_COOKIE, createSessionToken(profile.id, profile.role), sessionCookieOptions())

    if (profile.role !== 'ADMIN' && profile.role_confirmed === false) {
      return NextResponse.redirect(new URL('/onboarding', baseOrigin))
    }
    return NextResponse.redirect(new URL(roleHome(profile.role), baseOrigin))
  } catch {
    return NextResponse.redirect(new URL('/login?error=Google+sign-in+could+not+be+completed.', baseOrigin))
  }
}
