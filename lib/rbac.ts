import {AppError,check} from './db'

export const ROLES = ['ADMIN', 'RESELLER', 'CUSTOMER'] as const
export type Role = (typeof ROLES)[number]
export const PUBLIC_SIGNUP_ROLES = ['RESELLER', 'CUSTOMER'] as const
export type PublicSignupRole = (typeof PUBLIC_SIGNUP_ROLES)[number]

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value)
}

export function roleHome(role: string): string {
  switch (role) {
    case 'ADMIN':
      return '/restock'
    case 'RESELLER':
      return '/reseller'
    case 'CUSTOMER':
      return '/shop'
    default:
      return '/account'
  }
}

export function assertRole(user: { role?: string } | null | undefined, allowed: Role | readonly Role[]) {
  const list = Array.isArray(allowed) ? allowed : [allowed]
  check(user && user.role && list.includes(user.role as Role), 'Access denied for your account role.', 403)
}

export function validatePublicSignupRole(rawRole: unknown): PublicSignupRole {
  const normalized = typeof rawRole === 'string' ? rawRole.trim().toUpperCase() : ''
  if (normalized === 'ADMIN') {
    throw new AppError('Admin accounts cannot be created through public signup.', 403)
  }
  if (normalized !== 'RESELLER' && normalized !== 'CUSTOMER') {
    throw new AppError('Invalid account role. Choose either RESELLER or CUSTOMER.', 400)
  }
  return normalized
}
