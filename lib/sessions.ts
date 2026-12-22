// lib/sessions.ts — signed-in phones (Spec 6 Security).
//   createSession   one row per sign-in; a phone ETA hasn't seen for this
//                   person gets a "New sign-in" email with This wasn't me.
//                   More than accounts.maxSignedInPhones → the oldest is
//                   signed out, with a notice.
//   listSessions    Settings → Signed-in phones.
//   revokeSession   sign out one phone; signOutEverywhere all of them.
//   notMe           This wasn't me: signs out every phone, pauses the wallet
//                   and opens a support case.
import jwt from 'jsonwebtoken'
import type { Role } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { jwtSecret, signSessionToken } from '@/lib/auth-server'
import { settings } from '@/lib/settings'
import { newSignInEmail, send, signedOutOldestEmail } from '@/lib/email'
import { siteUrl } from '@/lib/site-url'
import { formatJm } from '@/lib/jm-time'

/** "iPhone · Safari" from the user agent. */
export function deviceLabel(ua: string | null | undefined): string {
  const s = ua ?? ''
  const device = /iPad/.test(s) ? 'iPad' : /iPhone/.test(s) ? 'iPhone' : /Android/.test(s) ? 'Android phone' : /Macintosh/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows PC' : 'Unknown device'
  const browser = /Edg\//.test(s) ? 'Edge' : /CriOS|Chrome\//.test(s) ? 'Chrome' : /FxiOS|Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : null
  return browser ? `${device} · ${browser}` : device
}

export interface SessionUser { id: string; role: Role; tokenVersion: number; email: string }

/** Creates a session for a sign-in and returns its token. */
export async function createSession(user: SessionUser, request: Request | null, opts: { deviceId?: string | null } = {}): Promise<string> {
  const a = await settings('accounts')
  const now = Date.now()
  const deviceId = opts.deviceId ?? request?.headers.get('x-device-id') ?? null
  const device = deviceLabel(request?.headers.get('user-agent'))
  const ip = request?.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null

  const known = deviceId ? await prisma.session.findFirst({ where: { userId: user.id, deviceId }, select: { id: true } }) : null
  const priorCount = await prisma.session.count({ where: { userId: user.id } })
  const session = await prisma.session.create({
    data: { userId: user.id, deviceId, device, ip, expiresAt: new Date(now + a.sessionDays * 86_400_000) },
  })

  // A new phone (not the account's very first sign-in) gets a notice.
  if (!known && priorCount > 0) {
    const notMe = jwt.sign({ notMe: user.id }, jwtSecret(), { expiresIn: '14d' })
    await send(newSignInEmail(user.email, device, formatJm(now), `${siteUrl()}/account/not-me#${notMe}`))
  }

  // Too many phones: sign out the ones used longest ago.
  const active = await prisma.session.findMany({ where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date(now) } }, orderBy: { lastUsedAt: 'asc' }, select: { id: true, device: true } })
  for (const old of active.slice(0, Math.max(0, active.length - a.maxSignedInPhones))) {
    await prisma.session.update({ where: { id: old.id }, data: { revokedAt: new Date(), revokedWhy: 'too_many' } })
    await send(signedOutOldestEmail(user.email, old.device))
  }
  return signSessionToken(user, session.id)
}

export async function listSessions(userId: string, currentId: string | null) {
  const rows = await prisma.session.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: 'desc' },
    select: { id: true, device: true, lastUsedAt: true, createdAt: true },
  })
  return rows.map(r => ({ ...r, current: r.id === currentId }))
}

export async function revokeSession(userId: string, sessionId: string, why = 'signed_out'): Promise<boolean> {
  const r = await prisma.session.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: new Date(), revokedWhy: why } })
  return r.count > 0
}

/** Signs out every phone (and any token issued before sessions existed). */
export async function signOutEverywhere(userId: string, why = 'everywhere'): Promise<void> {
  await prisma.$transaction([
    prisma.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date(), revokedWhy: why } }),
    prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } }),
  ])
}

/** This wasn't me: sign out everywhere, pause the wallet, open a support case. */
export async function notMe(token: string): Promise<boolean> {
  let userId: string
  try {
    userId = (jwt.verify(token, jwtSecret()) as { notMe?: string }).notMe ?? ''
  } catch {
    return false
  }
  if (!userId) return false
  await signOutEverywhere(userId, 'not_me')
  await prisma.user.update({ where: { id: userId }, data: { pausedAt: new Date(), pausedReason: 'not_me' } })
  await prisma.supportCase.create({ data: { userId, kind: 'NOT_ME', note: 'Reported a sign-in they did not make. Wallet paused; every phone signed out.' } })
  return true
}
