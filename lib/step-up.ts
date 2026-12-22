// lib/step-up.ts — Face ID, fingerprint or the phone's passcode before money
// actions (Spec 6 Protecting money): Refund my balance, sending a ticket,
// changing email or phone, and closing the account.
//
// On the phone this is a passkey (WebAuthn with user verification, so the
// phone asks for Face ID, fingerprint or passcode). A phone without a
// passkey confirms with an email code instead. Either way the server issues
// a step-up token good for 5 minutes and one purpose; protected routes read
// it from the X-Step-Up header with requireStepUp().
import jwt from 'jsonwebtoken'
import { NextResponse } from 'next/server'
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { prisma } from '@/lib/prisma'
import { jwtSecret } from '@/lib/auth-server'
import { siteUrl } from '@/lib/site-url'
import { checkEmailCode, sendEmailCode } from '@/lib/email-codes'

export type StepUpPurpose = 'refund_balance' | 'send_ticket' | 'change_contact' | 'close_account' | 'bank_details'
export const STEP_UP_PURPOSES: StepUpPurpose[] = ['refund_balance', 'send_ticket', 'change_contact', 'close_account', 'bank_details']

const STEP_UP_TTL = '5m'

function rp() {
  const url = new URL(siteUrl())
  return { rpID: url.hostname, origin: url.origin }
}

const sign = (payload: object, ttl: string) => jwt.sign(payload, jwtSecret(), { expiresIn: ttl } as jwt.SignOptions)
const verifyToken = <T>(token: string): T | null => { try { return jwt.verify(token, jwtSecret()) as T } catch { return null } }

export function issueStepUp(userId: string, purpose: StepUpPurpose): string {
  return sign({ su: userId, p: purpose }, STEP_UP_TTL)
}

/** Null when the request carries a valid step-up for this user and purpose; else the 403 to return. */
export function requireStepUp(request: Request, userId: string, purpose: StepUpPurpose): NextResponse | null {
  const token = request.headers.get('x-step-up')
  const claims = token ? verifyToken<{ su: string; p: string }>(token) : null
  if (claims && claims.su === userId && claims.p === purpose) return null
  return NextResponse.json({ error: 'Confirm it’s you first', code: 'STEP_UP_REQUIRED', purpose }, { status: 403 })
}

// ---------- Passkeys ----------

export async function passkeyRegistrationOptions(user: { id: string; email: string; name: string }) {
  const { rpID } = rp()
  const existing = await prisma.passkey.findMany({ where: { userId: user.id }, select: { id: true } })
  const options = await generateRegistrationOptions({
    rpName: 'ETA', rpID, userName: user.email, userDisplayName: user.name,
    userID: new TextEncoder().encode(user.id),
    attestationType: 'none',
    excludeCredentials: existing.map(c => ({ id: c.id })),
    authenticatorSelection: { residentKey: 'preferred', userVerification: 'required', authenticatorAttachment: 'platform' },
  })
  return { options, challengeToken: sign({ reg: user.id, c: options.challenge }, '5m') }
}

export async function registerPasskey(userId: string, challengeToken: string, response: RegistrationResponseJSON): Promise<boolean> {
  const claims = verifyToken<{ reg: string; c: string }>(challengeToken)
  if (!claims || claims.reg !== userId) return false
  const { rpID, origin } = rp()
  const v = await verifyRegistrationResponse({ response, expectedChallenge: claims.c, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true }).catch(() => null)
  if (!v?.verified || !v.registrationInfo) return false
  const c = v.registrationInfo.credential
  await prisma.passkey.create({ data: { id: c.id, userId, publicKey: Buffer.from(c.publicKey), counter: c.counter, transports: c.transports ?? [] } })
  return true
}

export async function stepUpOptions(userId: string, purpose: StepUpPurpose) {
  const keys = await prisma.passkey.findMany({ where: { userId }, select: { id: true, transports: true } })
  if (!keys.length) return { method: 'email' as const }
  const options = await generateAuthenticationOptions({
    rpID: rp().rpID, userVerification: 'required',
    allowCredentials: keys.map(k => ({ id: k.id, transports: k.transports as never })),
  })
  return { method: 'passkey' as const, options, challengeToken: sign({ auth: userId, c: options.challenge, p: purpose }, '5m') }
}

export async function verifyPasskeyStepUp(userId: string, challengeToken: string, response: AuthenticationResponseJSON): Promise<string | null> {
  const claims = verifyToken<{ auth: string; c: string; p: StepUpPurpose }>(challengeToken)
  if (!claims || claims.auth !== userId) return null
  const key = await prisma.passkey.findUnique({ where: { id: response.id } })
  if (!key || key.userId !== userId) return null
  const { rpID, origin } = rp()
  const v = await verifyAuthenticationResponse({
    response, expectedChallenge: claims.c, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    credential: { id: key.id, publicKey: new Uint8Array(key.publicKey), counter: key.counter, transports: key.transports as never },
  }).catch(() => null)
  if (!v?.verified) return null
  await prisma.passkey.update({ where: { id: key.id }, data: { counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() } })
  return issueStepUp(userId, claims.p)
}

// ---------- Email code fallback ----------

export async function sendStepUpCode(user: { id: string; email: string }) {
  await sendEmailCode(user.email, 'STEP_UP', user.id)
}

export async function verifyStepUpCode(user: { id: string; email: string }, purpose: StepUpPurpose, code: string): Promise<string> {
  await checkEmailCode(user.email, 'STEP_UP', code)
  return issueStepUp(user.id, purpose)
}
