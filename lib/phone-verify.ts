// lib/phone-verify.ts — phone check by 6-digit code (Spec 6). Twilio Verify
// sends it by SMS first; if it hasn't arrived in 30 seconds the person can
// ask for it by WhatsApp, then by a voice call. Twilio Lookup refuses
// virtual and throwaway numbers where it can tell.
//
// Env: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_VERIFY_SERVICE_SID.
// Without them (and always in tests) the fake verifier is used: it accepts
// 123456 and logs the "sent" code.
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { normalizePhone } from '@/lib/whatsapp'

export type Channel = 'sms' | 'whatsapp' | 'call'

export interface PhoneVerifier {
  /** False when the number is virtual or throwaway. */
  acceptable(phone: string): Promise<boolean>
  send(phone: string, channel: Channel): Promise<void>
  check(phone: string, code: string): Promise<boolean>
}

const FAKE_CODE = '123456'

export const fakeVerifier: PhoneVerifier & { refused: Set<string> } = {
  refused: new Set<string>(),
  async acceptable(phone) { return !this.refused.has(phone) },
  async send(phone, channel) { if (process.env.NODE_ENV !== 'test') console.log(`[phone verify fake] ${channel} code ${FAKE_CODE} to ${phone}`) },
  async check(_phone, code) { return code === FAKE_CODE },
}

function twilio(): PhoneVerifier | null {
  const sid = process.env.TWILIO_ACCOUNT_SID
  const token = process.env.TWILIO_AUTH_TOKEN
  const service = process.env.TWILIO_VERIFY_SERVICE_SID
  if (!sid || !token || !service) return null
  const auth = 'Basic ' + Buffer.from(`${sid}:${token}`).toString('base64')
  const post = (url: string, body: Record<string, string>) =>
    fetch(url, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) })
  return {
    async acceptable(phone) {
      const res = await fetch(`https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(phone)}?Fields=line_type_intelligence`, { headers: { Authorization: auth } })
      if (!res.ok) return true // can't tell: allow
      const type = (await res.json())?.line_type_intelligence?.type
      return type !== 'nonFixedVoip'
    },
    async send(phone, channel) {
      const res = await post(`https://verify.twilio.com/v2/Services/${service}/Verifications`, { To: phone, Channel: channel })
      if (!res.ok) throw new Error(`Twilio Verify send failed: ${res.status}`)
    },
    async check(phone, code) {
      const res = await post(`https://verify.twilio.com/v2/Services/${service}/VerificationCheck`, { To: phone, Code: code })
      if (!res.ok) return false
      return (await res.json())?.status === 'approved'
    },
  }
}

export function verifier(): PhoneVerifier {
  return (process.env.NODE_ENV !== 'test' && twilio()) || fakeVerifier
}

export class PhoneError extends Error {
  constructor(message: string, readonly code: 'INVALID' | 'TAKEN' | 'VIRTUAL' | 'TOO_SOON' | 'WRONG_CODE' | 'NOT_SENT') { super(message) }
}

const ORDER: Channel[] = ['sms', 'whatsapp', 'call']

/** Sends a code. WhatsApp and call are allowed once SMS has had 30 seconds. */
export async function startPhoneCheck(userId: string, raw: string, channel: Channel = 'sms'): Promise<{ phone: string; channel: Channel }> {
  const phone = normalizePhone(raw)
  if (!phone) throw new PhoneError('Use a phone number with country code', 'INVALID')
  const other = await prisma.user.findFirst({ where: { phone, id: { not: userId }, wipedAt: null }, select: { id: true } })
  if (other) throw new PhoneError('This number is on another account. Sign into that one, or contact support.', 'TAKEN')
  if (!(await verifier().acceptable(phone))) throw new PhoneError('That looks like a virtual number. Use your own mobile number.', 'VIRTUAL')
  if (channel !== 'sms') {
    const wait = (await settings('accounts')).smsWhatsappFallbackSeconds
    const last = await prisma.phoneCheck.findFirst({ where: { userId, phone, verifiedAt: null }, orderBy: { sentAt: 'desc' } })
    if (!last) throw new PhoneError('Ask for a text first.', 'TOO_SOON')
    const prevIdx = ORDER.indexOf(last.channel as Channel)
    if (ORDER.indexOf(channel) > prevIdx + 1 || Date.now() - last.sentAt.getTime() < wait * 1000) {
      throw new PhoneError(`Give the code ${wait} seconds to arrive first.`, 'TOO_SOON')
    }
  }
  await verifier().send(phone, channel)
  await prisma.phoneCheck.create({ data: { userId, phone, channel } })
  return { phone, channel }
}

/** Checks the code; on success the phone is set and verified. */
export async function confirmPhone(userId: string, raw: string, code: string): Promise<string> {
  const phone = normalizePhone(raw)
  if (!phone) throw new PhoneError('Use a phone number with country code', 'INVALID')
  const pending = await prisma.phoneCheck.findFirst({ where: { userId, phone, verifiedAt: null }, orderBy: { sentAt: 'desc' } })
  if (!pending) throw new PhoneError('Ask for a code first.', 'NOT_SENT')
  if (!(await verifier().check(phone, code.trim()))) throw new PhoneError('That code isn’t right.', 'WRONG_CODE')
  const other = await prisma.user.findFirst({ where: { phone, id: { not: userId }, wipedAt: null }, select: { id: true } })
  if (other) throw new PhoneError('This number is on another account.', 'TAKEN')
  const before = await prisma.user.findUnique({ where: { id: userId }, select: { phone: true, phoneVerifiedAt: true } })
  const changed = Boolean(before?.phoneVerifiedAt && before.phone && before.phone !== phone)
  await prisma.$transaction([
    prisma.phoneCheck.update({ where: { id: pending.id }, data: { verifiedAt: new Date() } }),
    prisma.user.update({ where: { id: userId }, data: { phone, phoneVerifiedAt: new Date(), ...(changed ? { contactChangedAt: new Date() } : {}) } }),
  ])
  return phone
}
