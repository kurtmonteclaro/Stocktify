import {cookies} from 'next/headers'
import {actor,auth,failure,hasSupabaseAuth,origin} from '@/lib/auth'
import {database} from '@/lib/db'
import {SESSION_COOKIE} from '@/lib/session'

export async function POST(req: Request) {
  try {
    origin(req)
    try {
      const user = await actor()
      // Shows as offline to Admin straight away.
      await (await database()).query("update profiles set last_seen_at = now() - interval '1 minute' where id = $1", [user.id])
    } catch {
      // Signing out must work even when the session has already ended.
    }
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
