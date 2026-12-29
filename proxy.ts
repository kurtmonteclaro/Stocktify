import {NextResponse,type NextRequest} from 'next/server'
import {createServerClient} from '@supabase/ssr'

const PROTECTED_PAGES = ['/restock', '/reseller', '/shop', '/onboarding']

export async function proxy(req: NextRequest) {
  const pathname = req.nextUrl.pathname
  const hasSignedSession = Boolean(req.cookies.get('sp_session')?.value)
  const isProtected = PROTECTED_PAGES.some((prefix) => pathname === prefix || pathname.startsWith(prefix + '/'))

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) {
    if (!hasSignedSession && isProtected) {
      return NextResponse.redirect(new URL('/login', req.url))
    }
    return NextResponse.next()
  }

  let res = NextResponse.next({ request: req })
  const sb = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll(values) {
          values.forEach((c) => req.cookies.set(c.name, c.value))
          res = NextResponse.next({ request: req })
          values.forEach((c) => res.cookies.set(c.name, c.value, c.options))
        },
      },
    },
  )
  const { data } = await sb.auth.getUser()

  if (!data.user && !hasSignedSession && isProtected) {
    return NextResponse.redirect(new URL('/login', req.url))
  }
  return res
}

export const config = {
  matcher: [
    '/',
    '/login',
    '/signup',
    '/onboarding',
    '/restock/:path*',
    '/reseller/:path*',
    '/shop/:path*',
    '/account',
    '/api/workspace',
    '/api/action',
    '/api/upload',
    '/api/orders/:path*',
    '/api/files/:path*',
  ],
}
