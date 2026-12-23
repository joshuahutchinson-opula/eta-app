// lib/auth-server.ts — who's calling, from the session token the app keeps
// in localStorage (eta_token) and sends as "Authorization: Bearer …".
//
// Every write route and every route that returns a user's own data goes
// through requireUser(). Public reads (vendors, experiences, events...) can
// use userIdFromRequest() to personalise without requiring a login.
//
// Each token names a Session row (one per signed-in phone, lib/sessions.ts).
// A session lasts 90 days from its last use (settings: accounts.sessionDays)
// and stops working the moment it's signed out, from Settings → Signed-in
// phones, Sign out everywhere or This wasn't me. Tokens issued before
// sessions existed carry no sid and fall back to User.tokenVersion.
//
// Spec 6 verification steps are enforced here, never just hidden in the app:
//   verified: true  → email verified (free bookings, RSVPs, trips, reviews…)
//   phone: true     → phone verified (top up, pay, points, referrals)
//   notPaused: true → refused while the account is paused (top up, pay, redeem)
import jwt from 'jsonwebtoken'
import { NextResponse } from 'next/server'
import type { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { comingSoon, emailLive } from '@/lib/flags'

/** The JWT outlives any session; the Session row decides when it ends. */
export const TOKEN_TTL = '400d'

/** Fails loudly when the secret is missing — there is no fallback. */
export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET
  if (!secret) throw new Error('JWT_SECRET is not set. Add it to the environment (any long random string) before starting ETA.')
  return secret
}

export interface SessionClaims {
  userId: string
  role: Role
  tv: number
  sid?: string
}

/** Signs a token for a session row (lib/sessions.ts creates the row). */
export function signSessionToken(user: { id: string; role: Role; tokenVersion: number }, sid: string): string {
  return jwt.sign({ userId: user.id, role: user.role, tv: user.tokenVersion, sid } satisfies SessionClaims, jwtSecret(), { expiresIn: TOKEN_TTL })
}

export function bearer(request: Request): string | null {
  const header = request.headers.get('authorization') ?? ''
  return header.startsWith('Bearer ') ? header.slice(7) : null
}

type Decoded = { ok: true; claims: SessionClaims } | { ok: false; expired: boolean }

export function decodeSession(token: string): Decoded {
  try {
    const claims = jwt.verify(token, jwtSecret()) as Partial<SessionClaims>
    if (typeof claims.userId !== 'string') return { ok: false, expired: false }
    return {
      ok: true,
      claims: { userId: claims.userId, role: claims.role ?? 'EXPLORER', tv: typeof claims.tv === 'number' ? claims.tv : 0, sid: typeof claims.sid === 'string' ? claims.sid : undefined },
    }
  } catch (e) {
    return { ok: false, expired: e instanceof jwt.TokenExpiredError }
  }
}

/** The caller's id when they sent a valid token; null otherwise. For optional personalisation only. */
export function userIdFromRequest(request: Request): string | null {
  const token = bearer(request)
  if (!token) return null
  const decoded = decodeSession(token)
  return decoded.ok ? decoded.claims.userId : null
}

export interface AuthedUser {
  id: string
  role: Role
  email: string
  name: string
  emailVerified: boolean
  phoneVerified: boolean
  paused: boolean
  sessionId: string | null
}

export type AuthResult = { ok: true; user: AuthedUser } | { ok: false; response: NextResponse }

/**
 * The response the app's session guard (components/SessionGuard) watches for:
 * the X-Session: expired header signs the user out with a message.
 */
export function sessionExpired(): NextResponse {
  return NextResponse.json({ error: 'Your session has expired — log in again', code: 'SESSION_EXPIRED' }, { status: 401, headers: { 'X-Session': 'expired' } })
}

export function unauthorized(message = 'Log in first'): NextResponse {
  return NextResponse.json({ error: message, code: 'LOGIN_REQUIRED' }, { status: 401 })
}

export function forbidden(message: string, code = 'FORBIDDEN'): NextResponse {
  return NextResponse.json({ error: message, code }, { status: 403 })
}

const ROLL_EVERY_MS = 3_600_000

/**
 * Requires a signed-in user.
 *  verified: the email must be confirmed.
 *  phone: the phone must be confirmed.
 *  notPaused: refused while the account is paused (Spec 1 fraud, This wasn't me).
 *  role: 'ADMIN' for admin-only actions.
 */
export async function requireUser(
  request: Request,
  opts: { verified?: boolean; phone?: boolean; notPaused?: boolean; role?: 'ADMIN'; message?: string } = {}
): Promise<AuthResult> {
  const token = bearer(request)
  if (!token) return { ok: false, response: unauthorized(opts.message) }
  const decoded = decodeSession(token)
  if (!decoded.ok) return { ok: false, response: decoded.expired ? sessionExpired() : unauthorized(opts.message) }

  const user = await prisma.user.findUnique({
    where: { id: decoded.claims.userId },
    select: {
      id: true, role: true, email: true, name: true, emailVerifiedAt: true, phoneVerifiedAt: true, pausedAt: true, tokenVersion: true, deletedAt: true, closedAt: true,
      _count: { select: { businessRoles: { where: { removedAt: null } }, ownedProperties: true } },
    },
  })
  if (!user || user.deletedAt || user.closedAt || user.tokenVersion !== decoded.claims.tv) return { ok: false, response: sessionExpired() }

  if (decoded.claims.sid) {
    const session = await prisma.session.findUnique({ where: { id: decoded.claims.sid }, select: { userId: true, revokedAt: true, expiresAt: true, lastUsedAt: true } })
    const now = Date.now()
    if (!session || session.userId !== user.id || session.revokedAt || session.expiresAt.getTime() <= now) return { ok: false, response: sessionExpired() }
    // Each use extends the session (at most one write an hour).
    if (now - session.lastUsedAt.getTime() > ROLL_EVERY_MS) {
      const { settings } = await import('@/lib/settings')
      const days = (await settings('accounts')).sessionDays
      await prisma.session.update({ where: { id: decoded.claims.sid }, data: { lastUsedAt: new Date(now), expiresAt: new Date(now + days * 86_400_000) } }).catch(() => {})
    }
  }

  if (opts.role === 'ADMIN' && user.role !== 'ADMIN') return { ok: false, response: forbidden('Only ETA admins can do that') }
  // Verified-email actions wait until email is set up (lib/flags.ts).
  if (opts.verified && !emailLive()) return { ok: false, response: comingSoon() }
  if (opts.verified && !user.emailVerifiedAt) return { ok: false, response: forbidden('Verify your email first', 'EMAIL_UNVERIFIED') }
  if (opts.phone && !user.phoneVerifiedAt) return { ok: false, response: forbidden('Add and verify your phone number first', 'PHONE_UNVERIFIED') }
  if (opts.notPaused && user.pausedAt) return { ok: false, response: forbidden('Your account is paused while ETA checks it. You can still browse and use your tickets. Contact support to sort it out.', 'ACCOUNT_PAUSED') }
  // Everyone has a personal account (Spec 6); business access comes from
  // being linked to a business. Older business-app code reads that as the
  // VENDOR role, so it's reported that way here (never stored).
  const role: Role = user.role === 'ADMIN' ? 'ADMIN' : user._count.businessRoles + user._count.ownedProperties > 0 ? 'VENDOR' : 'EXPLORER'
  // Admin-only changes need a written reason and are logged (Spec 7).
  if (opts.role === 'ADMIN') {
    const { requireAdminReason } = await import('@/lib/admin')
    const refused = await requireAdminReason(request, user)
    if (refused) return { ok: false, response: refused }
  }
  return {
    ok: true,
    user: {
      id: user.id, role, email: user.email, name: user.name,
      emailVerified: Boolean(user.emailVerifiedAt), phoneVerified: Boolean(user.phoneVerifiedAt),
      paused: Boolean(user.pausedAt), sessionId: decoded.claims.sid ?? null,
    },
  }
}

/** Admin, or someone linked to the business (lib/business.ts has the role rules). */
export async function canActForVendor(user: AuthedUser, vendorId: string | null | undefined, perm: import('@/lib/biz').BizPermission = 'edit_listing'): Promise<boolean> {
  // Admins act on a business through the admin tools (a reason, logged), not here.
  if (!vendorId) return false
  const m = await prisma.businessMember.findUnique({ where: { vendorId_userId: { vendorId, userId: user.id } } })
  const { can } = await import('@/lib/biz')
  return can(m, perm)
}

/** What the app stores as the signed-in user (never the password hash or ID details). */
export function publicUser<T extends { password?: string | null; tokenVersion?: number; idCheckRef?: string | null }>(user: T) {
  const { password: _password, tokenVersion: _tv, idCheckRef: _ref, ...rest } = user
  return rest
}

/** What other people see of someone: first name, last initial, photo and tier. */
export function publicProfile(u: { id: string; name: string; avatarUrl?: string | null; lifetimePoints?: number | null }, tierOf?: (lifetime: number) => string) {
  const [first, ...rest] = (u.name || '').trim().split(/\s+/)
  const last = rest.length ? rest[rest.length - 1] : ''
  return {
    id: u.id,
    name: last ? `${first} ${last[0].toUpperCase()}.` : first || 'ETA member',
    avatarUrl: u.avatarUrl ?? null,
    tier: tierOf && typeof u.lifetimePoints === 'number' ? tierOf(u.lifetimePoints) : null,
  }
}
