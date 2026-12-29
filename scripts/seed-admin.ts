import {randomUUID} from 'node:crypto'
import {createClient} from '@supabase/supabase-js'
import {z} from 'zod'
import {directDatabase,one} from '../lib/db'
import {getConfiguredAdmins,hashPassword} from '../lib/session'

async function main() {
  const configured = getConfiguredAdmins()
  if (configured.length === 0) {
    throw new Error(
      'Set ADMIN_EMAIL_1 / ADMIN_PASSWORD_1 (slot 1: jazlasaleta) and ADMIN_EMAIL_2 / ADMIN_PASSWORD_2 (slot 2: mirai) before running seed:admin.',
    )
  }

  for (const admin of configured) {
    z.string().email(`ADMIN_EMAIL_${admin.slot} must be a valid email.`).parse(admin.email)
    z.string().min(10, `ADMIN_PASSWORD_${admin.slot} must be at least 10 characters.`).parse(admin.password)
  }

  const db = await directDatabase()
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    const adminClient =
      supabaseUrl && serviceKey
        ? createClient(supabaseUrl, serviceKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          })
        : null

    for (const admin of configured) {
      // Seed safely ONLY if this admin slot does not already exist
      const existingSlot = await one(db, 'select id, email, name from profiles where admin_slot = $1', [admin.slot])
      if (existingSlot) {
        console.log(
          `Admin slot ${admin.slot} (${existingSlot.name} <${existingSlot.email}>) already exists — skipping.`,
        )
        continue
      }

      const existingByEmail = await one(db, 'select id, role, admin_slot from profiles where lower(email) = lower($1)', [
        admin.email,
      ])
      const passwordHash = hashPassword(admin.password)

      let userId: string = existingByEmail?.id || ''

      if (!userId && adminClient) {
        const { data: created, error: createError } = await adminClient.auth.admin.createUser({
          email: admin.email,
          password: admin.password,
          email_confirm: true,
          user_metadata: { name: admin.name, role: 'RESELLER' },
        })
        if (created?.user?.id) {
          userId = created.user.id
        } else if (createError) {
          const { data: listed, error: listError } = await adminClient.auth.admin.listUsers({ perPage: 1000 })
          if (listError) throw createError
          const match = listed.users.find((u) => u.email?.toLowerCase() === admin.email.toLowerCase())
          if (!match) throw createError
          userId = match.id
        }
      }

      if (!userId) {
        userId = randomUUID()
      }

      await db.tx(async (q) => {
        await q.query(
          `insert into profiles(id, name, email, role, admin_slot, password_hash, role_confirmed)
           values($1, $2, $3, 'ADMIN', $4, $5, true)
           on conflict(id) do update
           set role = 'ADMIN',
               name = excluded.name,
               email = excluded.email,
               admin_slot = excluded.admin_slot,
               password_hash = excluded.password_hash,
               role_confirmed = true`,
          [userId, admin.name, admin.email, admin.slot, passwordHash],
        )
        await q.query("insert into audit_logs(actor, action, detail) values($1, 'admin.seed', $2)", [
          userId,
          `Seeded fixed ADMIN slot ${admin.slot} (${admin.name})`,
        ])
      })

      console.log(`Seeded ADMIN slot ${admin.slot}: ${admin.name} <${admin.email}> (${userId})`)
    }
  } finally {
    await db.close?.()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
