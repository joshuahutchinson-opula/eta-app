// lib/email-codes.ts — 6-digit email codes (Spec 6). A code lasts 10
// minutes, works once, and 5 wrong tries lock that email for 15 minutes
// (all from settings: accounts.emailCode*). Only a hash is stored.
import { createHash, randomInt } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { send, signInCodeEmail } from '@/lib/email'

export type CodePurpose = 'SIGN_IN' | 'CHANGE_EMAIL' | 'STEP_UP'

const hash = (email: string, purpose: string, code: string) => createHash('sha256').update(`${email.toLowerCase()}|${purpose}|${code}`).digest('hex')
const lockKey = (email: string, purpose: string) => `email:${purpose}:${email.toLowerCase()}`

export class CodeError extends Error {
  constructor(message: string, readonly code: 'LOCKED' | 'WRONG_CODE' | 'EXPIRED') { super(message) }
}

async function lockedUntil(email: string, purpose: string): Promise<Date | null> {
  const lock = await prisma.authLock.findUnique({ where: { key: lockKey(email, purpose) } })
  return lock?.lockedUntil && lock.lockedUntil > new Date() ? lock.lockedUntil : null
}

/** Sends a new code (any earlier unused code for this email and purpose stops working). */
export async function sendEmailCode(email: string, purpose: CodePurpose, userId?: string | null): Promise<{ code: string }> {
  const a = await settings('accounts')
  if (await lockedUntil(email, purpose)) throw new CodeError('Too many wrong codes. Try again in 15 minutes.', 'LOCKED')
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0')
  const lower = email.toLowerCase()
  await prisma.$transaction([
    prisma.emailCode.updateMany({ where: { email: lower, purpose, usedAt: null }, data: { usedAt: new Date() } }),
    prisma.emailCode.create({ data: { email: lower, purpose, userId: userId ?? null, codeHash: hash(lower, purpose, code), expiresAt: new Date(Date.now() + a.emailCodeMinutes * 60_000) } }),
  ])
  await send(signInCodeEmail(lower, code, a.emailCodeMinutes))
  return { code }
}

/** Checks a code. Throws CodeError when it's wrong, expired, used or locked. */
export async function checkEmailCode(email: string, purpose: CodePurpose, code: string): Promise<{ userId: string | null }> {
  const a = await settings('accounts')
  const lower = email.toLowerCase()
  if (await lockedUntil(lower, purpose)) throw new CodeError('Too many wrong codes. Try again in 15 minutes.', 'LOCKED')
  const row = await prisma.emailCode.findFirst({ where: { email: lower, purpose, usedAt: null }, orderBy: { createdAt: 'desc' } })
  if (!row || row.expiresAt <= new Date()) throw new CodeError('That code has expired. Ask for a new one.', 'EXPIRED')
  if (row.codeHash !== hash(lower, purpose, code.trim())) {
    const key = lockKey(lower, purpose)
    const lock = await prisma.authLock.upsert({ where: { key }, create: { key, failures: 1 }, update: { failures: { increment: 1 } } })
    await prisma.emailCode.update({ where: { id: row.id }, data: { attempts: { increment: 1 } } })
    if (lock.failures >= a.emailCodeMaxTries) {
      await prisma.authLock.update({ where: { key }, data: { failures: 0, lockedUntil: new Date(Date.now() + a.emailCodeLockMinutes * 60_000) } })
      await prisma.emailCode.update({ where: { id: row.id }, data: { usedAt: new Date() } })
      throw new CodeError('Too many wrong codes. Try again in 15 minutes.', 'LOCKED')
    }
    throw new CodeError('That code isn’t right. Check it and try again.', 'WRONG_CODE')
  }
  // Used once: the update only succeeds while it's still unused.
  const used = await prisma.emailCode.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } })
  if (!used.count) throw new CodeError('That code has already been used. Ask for a new one.', 'EXPIRED')
  await prisma.authLock.deleteMany({ where: { key: lockKey(lower, purpose) } })
  return { userId: row.userId }
}
