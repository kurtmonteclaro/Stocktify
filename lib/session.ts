import {createHash,createHmac,randomBytes,scryptSync,timingSafeEqual} from 'node:crypto'
import type {Role} from './rbac'

export const SESSION_COOKIE = 'sp_session'
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7
const DEFAULT_ADMIN_NAMES: Record<1 | 2, string> = { 1: 'jazlasaleta', 2: 'mirai' }

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex')
  const derived = scryptSync(password, salt, 64).toString('hex')
  return `scrypt$${salt}$${derived}`
}

export function verifyPasswordHash(password: string, stored: string): boolean {
  if (!password || !stored || !stored.startsWith('scrypt$')) return false
  const parts = stored.split('$')
  if (parts.length !== 3) return false
  const [, salt, hexHash] = parts
  if (!salt || !hexHash) return false
  try {
    const expected = Buffer.from(hexHash, 'hex')
    const actual = scryptSync(password, salt, expected.length)
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  } catch {
    return false
  }
}

export type FixedAdminConfig = {
  slot: 1 | 2
  email: string
  password: string
  name: string
}

export function getConfiguredAdmins(env: Record<string, string | undefined> = process.env): FixedAdminConfig[] {
  const admins: FixedAdminConfig[] = []
  const pairs: Array<[1 | 2, string | undefined, string | undefined, string | undefined]> = [
    [1, env.ADMIN_EMAIL_1, env.ADMIN_PASSWORD_1, env.ADMIN_NAME_1],
    [2, env.ADMIN_EMAIL_2, env.ADMIN_PASSWORD_2, env.ADMIN_NAME_2],
  ]
  for (const [slot, rawEmail, rawPassword, rawName] of pairs) {
    const email = (rawEmail || '').trim().toLowerCase()
    const password = rawPassword || ''
    if (email && password) {
      admins.push({
        slot,
        email,
        password,
        name: (rawName || DEFAULT_ADMIN_NAMES[slot]).trim().slice(0, 100),
      })
    }
  }
  return admins
}

function safeEqual(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function verifyAdminCredentials(
  email: string,
  password: string,
  env: Record<string, string | undefined> = process.env,
): FixedAdminConfig | null {
  const targetEmail = email.trim().toLowerCase()
  if (!targetEmail || !password) return null
  const admins = getConfiguredAdmins(env)
  for (const admin of admins) {
    if (safeEqual(admin.email, targetEmail) && safeEqual(admin.password, password)) {
      return admin
    }
  }
  return null
}

export function isConfiguredAdminEmail(
  email: string,
  env: Record<string, string | undefined> = process.env,
): boolean {
  const target = email.trim().toLowerCase()
  if (!target) return false
  return getConfiguredAdmins(env).some((a) => safeEqual(a.email, target))
}

function getAuthSecret(env: Record<string, string | undefined> = process.env): string {
  const secret = (env.AUTH_SECRET || env.NEXTAUTH_SECRET || '').trim()
  if (secret.length >= 16) return secret
  const supabaseFallback = (env.SUPABASE_JWT_SECRET || env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  if (supabaseFallback.length >= 16) {
    return createHash('sha256').update('stockpulse-session:' + supabaseFallback).digest('hex')
  }
  if (env.NODE_ENV !== 'production') return 'stockpulse-dev-local-auth-secret-only'
  throw new Error('Configure AUTH_SECRET (or NEXTAUTH_SECRET) with at least 16 characters.')
}

export type SessionPayload = {
  sub: string
  role: Role
  exp: number
}

export function createSessionToken(
  sub: string,
  role: Role,
  env: Record<string, string | undefined> = process.env,
): string {
  const payload: SessionPayload = {
    sub,
    role,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  }
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url')
  const sig = createHmac('sha256', getAuthSecret(env)).update(encoded).digest('base64url')
  return `${encoded}.${sig}`
}

export function verifySessionToken(
  token: string | undefined,
  env: Record<string, string | undefined> = process.env,
): SessionPayload | null {
  if (!token || !token.includes('.')) return null
  const [encoded, sig] = token.split('.')
  if (!encoded || !sig) return null
  try {
    const expected = createHmac('sha256', getAuthSecret(env)).update(encoded).digest('base64url')
    const a = Buffer.from(sig)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload
    if (!parsed?.sub || !parsed?.role || typeof parsed.exp !== 'number') return null
    if (parsed.exp <= Math.floor(Date.now() / 1000)) return null
    return parsed
  } catch {
    return null
  }
}

export function sessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  }
}
