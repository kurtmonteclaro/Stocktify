import {readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {Pool} from 'pg'

const MIGRATIONS = [
  '001_core.sql',
  '002_supabase.sql',
  '003_reliability.sql',
  '004_rbac.sql',
  '005_reseller_workflows.sql',
  '006_add_stock.sql',
  '007_admin_customer_po.sql',
  '008_transaction_notes.sql',
  '009_two_admins.sql',
  '010_admin_slots_and_qr_url.sql',
]

async function main() {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL
  if (!url) {
    throw new Error('Set DIRECT_URL (or DATABASE_URL) in .env.local before running db:migrate.')
  }

  const isLocal = /localhost|127\.0\.0\.1|\[::1\]/.test(url)
  const pool = new Pool({
    connectionString: url,
    max: 1,
    ...(isLocal ? {} : { ssl: { rejectUnauthorized: false } }),
  })

  try {
    await pool.query(`
      create table if not exists public._stockpulse_migrations (
        name text primary key,
        applied_at timestamptz not null default now()
      )
    `)

    const applied = new Set(
      (await pool.query('select name from public._stockpulse_migrations')).rows.map((r) => String(r.name)),
    )

    for (const file of MIGRATIONS) {
      if (applied.has(file)) {
        console.log(`✓ Already applied: ${file}`)
        continue
      }
      const sql = await readFile(join(process.cwd(), 'supabase/migrations', file), 'utf8')
      const client = await pool.connect()
      try {
        await client.query('begin')
        await client.query(sql)
        await client.query('insert into public._stockpulse_migrations(name) values($1)', [file])
        await client.query('commit')
        console.log(`✓ Applied: ${file}`)
      } catch (err) {
        await client.query('rollback')
        throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`)
      } finally {
        client.release()
      }
    }

    console.log('All Supabase migrations are up to date.')
  } finally {
    await pool.end()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
