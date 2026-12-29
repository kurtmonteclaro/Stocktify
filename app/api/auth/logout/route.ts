import {cookies} from 'next/headers'
import {auth,failure,hasSupabaseAuth,origin} from '@/lib/auth'
import {SESSION_COOKIE} from '@/lib/session'

export async function POST(req: Request) {
  try {
    origin(req)
    const store = await cookies()
    store.delete(SESSION_COOKIE)
    if (hasSupabaseAuth()) {
      try {
        await (await auth()).auth.signOut()
      } catch {
        // Ignore if session was only cookie-based.
      }
    }
    return Response.json({ ok: true })
  } catch (e) {
    return failure(e)
  }
}
