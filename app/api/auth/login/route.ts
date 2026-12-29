import {randomUUID} from 'node:crypto'
import {cookies} from 'next/headers'
import {z} from 'zod'
import {auth,failure,hasSupabaseAuth,origin,rate} from '@/lib/auth'
import {check,database,one} from '@/lib/db'
import {roleHome} from '@/lib/rbac'
import {
  createSessionToken,
  hashPassword,
  isConfiguredAdminEmail,
  SESSION_COOKIE,
  sessionCookieOptions,
  verifyAdminCredentials,
  verifyPasswordHash,
} from '@/lib/session'

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address.').max(180),
  password: z.string().min(1, 'Password is required.').max(200),
})

export async function POST(req: Request) {
  try {
    origin(req)
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    await rate('login-' + ip, 30)

    const { email, password } = loginSchema.parse(await req.json())
    const db = await database()
    const store = await cookies()

    // 1. Seeded fixed ADMIN accounts (verified against stored scrypt password_hash)
    const dbAdmin = await one(
      db,
      "select * from profiles where role = 'ADMIN' and lower(email) = lower($1) and password_hash <> ''",
      [email],
    )
    if (dbAdmin && verifyPasswordHash(password, dbAdmin.password_hash)) {
      check(!dbAdmin.suspended, 'This account is suspended.', 403)
      store.set(SESSION_COOKIE, createSessionToken(dbAdmin.id, 'ADMIN'), sessionCookieOptions())
      return Response.json({ ok: true, role: 'ADMIN', redirectTo: roleHome('ADMIN') })
    }

    // 2. Fixed env ADMIN credentials fallback (ADMIN_EMAIL_1/2 + ADMIN_PASSWORD_1/2)
    const fixedAdmin = verifyAdminCredentials(email, password)
    if (fixedAdmin) {
      let profile = await one(db, 'select * from profiles where admin_slot = $1 or lower(email) = lower($2) limit 1', [
        fixedAdmin.slot,
        fixedAdmin.email,
      ])
      if (!profile) {
        profile = await one(
          db,
          "insert into profiles(id, name, email, role, admin_slot, password_hash, role_confirmed) values($1, $2, $3, 'ADMIN', $4, $5, true) returning *",
          [randomUUID(), fixedAdmin.name, fixedAdmin.email, fixedAdmin.slot, hashPassword(fixedAdmin.password)],
        )
      } else if (profile.role !== 'ADMIN' || !profile.password_hash || !profile.admin_slot) {
        profile = await one(
          db,
          "update profiles set role = 'ADMIN', admin_slot = coalesce(admin_slot, $2), password_hash = case when password_hash = '' then $3 else password_hash end, role_confirmed = true where id = $1 returning *",
          [profile.id, fixedAdmin.slot, hashPassword(fixedAdmin.password)],
        )
      }
      check(!profile.suspended, 'This account is suspended.', 403)
      store.set(SESSION_COOKIE, createSessionToken(profile.id, 'ADMIN'), sessionCookieOptions())
      return Response.json({ ok: true, role: 'ADMIN', redirectTo: roleHome('ADMIN') })
    }

    // 3. Supabase Auth credentials login for Customers & Resellers
    if (hasSupabaseAuth()) {
      const client = await auth()
      const { data, error } = await client.auth.signInWithPassword({ email, password })
      check(!error && data.user, 'Invalid email or password.', 401)
      const profile = await one(db, 'select * from profiles where id = $1', [data.user.id])
      check(profile, 'Account profile unavailable.', 403)
      check(!profile.suspended, 'This account is suspended.', 403)
      if (profile.role === 'ADMIN' && !isConfiguredAdminEmail(profile.email) && !profile.admin_slot) {
        check(false, 'Unauthorized admin account.', 403)
      }
      const redirectTo = profile.role !== 'ADMIN' && profile.role_confirmed === false ? '/onboarding' : roleHome(profile.role)
      return Response.json({ ok: true, role: profile.role, redirectTo })
    }

    check(false, 'Invalid email or password.', 401)
  } catch (e) {
    return failure(e)
  }
}
