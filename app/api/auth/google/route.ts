import {randomBytes} from 'node:crypto'
import {cookies} from 'next/headers'
import {NextResponse} from 'next/server'
import {auth,failure,hasSupabaseAuth} from '@/lib/auth'
import {check} from '@/lib/db'
import {validatePublicSignupRole} from '@/lib/rbac'

export async function GET(req: Request) {
  try {
    const url = new URL(req.url)
    const baseOrigin = process.env.APP_ORIGIN || url.origin
    const rawRole = url.searchParams.get('role')
    const chosenRole = rawRole ? validatePublicSignupRole(rawRole) : null

    const clientId = process.env.AUTH_GOOGLE_ID
    const clientSecret = process.env.AUTH_GOOGLE_SECRET
    const store = await cookies()

    if (clientId && clientSecret) {
      const state = randomBytes(24).toString('hex')
      store.set('sp_oauth_state', state, {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 600,
      })
      if (chosenRole) {
        store.set('sp_oauth_role', chosenRole, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: 600,
        })
      } else {
        store.delete('sp_oauth_role')
      }

      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: `${baseOrigin}/api/auth/google/callback`,
        response_type: 'code',
        scope: 'openid email profile',
        state,
        prompt: 'select_account',
      })
      return NextResponse.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`)
    }

    if (hasSupabaseAuth()) {
      const client = await auth()
      if (chosenRole) {
        store.set('sp_oauth_role', chosenRole, {
          httpOnly: true,
          sameSite: 'lax',
          secure: process.env.NODE_ENV === 'production',
          path: '/',
          maxAge: 600,
        })
      }
      const { data, error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${baseOrigin}/auth/callback` },
      })
      check(!error && data.url, error?.message || 'Unable to start Google Sign-In.', 502)
      return NextResponse.redirect(data.url)
    }

    return NextResponse.redirect(
      new URL('/login?error=Configure+AUTH_GOOGLE_ID+and+AUTH_GOOGLE_SECRET+to+enable+Google+Sign-In', baseOrigin),
    )
  } catch (e) {
    return failure(e)
  }
}
