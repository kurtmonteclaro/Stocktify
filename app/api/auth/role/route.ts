import {cookies} from 'next/headers'
import {z} from 'zod'
import {actor,failure,origin} from '@/lib/auth'
import {check,database} from '@/lib/db'
import {setAccountRole} from '@/lib/commerce'
import {roleHome,validatePublicSignupRole} from '@/lib/rbac'
import {createSessionToken,SESSION_COOKIE,sessionCookieOptions} from '@/lib/session'

const roleSchema = z.object({
  role: z.unknown(),
  storeName: z.string().trim().max(120).optional().default(''),
  paymentQrUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .default('')
    .refine((v) => !v || /^https?:\/\/.+/.test(v), 'Payment QR URL must start with http:// or https://.'),
})

export async function POST(req: Request) {
  try {
    origin(req)
    const user = await actor()
    check(user.role !== 'ADMIN', 'Admin role cannot be modified here.', 403)

    const body = await req.json()
    // Strictly whitelist only CUSTOMER and RESELLER; reject ADMIN with HTTP 403
    const role = validatePublicSignupRole((body as Record<string, unknown>)?.role)
    const parsed = roleSchema.parse(body)

    const db = await database()
    await db.tx((q) => setAccountRole(q, user.id, role, parsed.storeName, parsed.paymentQrUrl))

    const store = await cookies()
    if (store.get(SESSION_COOKIE)?.value) {
      store.set(SESSION_COOKIE, createSessionToken(user.id, role), sessionCookieOptions())
    }

    return Response.json({ ok: true, role, redirectTo: roleHome(role) })
  } catch (e) {
    return failure(e)
  }
}
