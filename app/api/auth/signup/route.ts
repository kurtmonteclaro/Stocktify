import {z} from 'zod'
import {auth,failure,origin,rate} from '@/lib/auth'
import {check,database} from '@/lib/db'
import {roleHome,validatePublicSignupRole} from '@/lib/rbac'

const signupSchema = z.object({
  name: z.string().trim().min(1, 'Name is required.').max(100),
  email: z.string().trim().email('Enter a valid email address.').max(180),
  password: z.string().min(10, 'Password must be at least 10 characters.').max(200),
  role: z.unknown(),
  storeName: z.string().trim().max(120).optional().default(''),
  paymentQrUrl: z
    .string()
    .trim()
    .max(500)
    .optional()
    .default('')
    .refine(
      (v) => !v || /^https?:\/\/.+/.test(v),
      'Payment QR URL must start with http:// or https://.',
    ),
})

export async function POST(req: Request) {
  try {
    origin(req)
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local'
    await rate('signup-' + ip, 20)

    const body = await req.json()
    // Explicitly enforce role whitelist BEFORE schema coercion so ADMIN returns 403 and invalid returns 400
    const role = validatePublicSignupRole((body as Record<string, unknown>)?.role)
    const parsed = signupSchema.parse(body)

    const storeName = role === 'RESELLER' ? parsed.storeName : ''
    const paymentQrUrl = role === 'RESELLER' ? parsed.paymentQrUrl : ''

    const client = await auth()
    const baseOrigin = process.env.APP_ORIGIN || new URL(req.url).origin
    const { data, error } = await client.auth.signUp({
      email: parsed.email,
      password: parsed.password,
      options: {
        data: {
          name: parsed.name,
          role,
          store_name: storeName,
          payment_qr_url: paymentQrUrl,
        },
        emailRedirectTo: `${baseOrigin}/auth/callback`,
      },
    })
    check(!error, error?.message || 'Unable to create account.', 400)

    if (data.user?.id) {
      const db = await database()
      await db.query(
        `update profiles set role = $2, role_confirmed = true, store_name = $3, payment_qr_url = $4
         where id = $1 and role <> 'ADMIN'`,
        [data.user.id, role, storeName, paymentQrUrl],
      )
    }

    return Response.json({
      ok: true,
      role,
      redirectTo: roleHome(role),
      needsVerification: !data.session,
    })
  } catch (e) {
    return failure(e)
  }
}
