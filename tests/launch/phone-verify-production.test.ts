// The fake phone verifier (code 123456) must never run in production. Without
// the Twilio keys there, phone checks are unavailable: sending and checking
// both fail, and no phone is marked verified.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/lib/prisma'
import { confirmPhone, fakeVerifier, phoneChecksAvailable, startPhoneCheck, verifier, PhoneError } from '@/lib/phone-verify'
import { POST as startRoute } from '@/app/api/account/phone/start/route'
import { POST as confirmRoute } from '@/app/api/account/phone/confirm/route'
import { call, makeUser, signIn } from '../helpers'

const MESSAGE = "Phone checks aren't available yet"
const phone = () => `+1876${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`

function production(withKeys = false) {
  vi.stubEnv('NODE_ENV', 'production')
  vi.stubEnv('TWILIO_ACCOUNT_SID', withKeys ? 'AC_test' : '')
  vi.stubEnv('TWILIO_AUTH_TOKEN', withKeys ? 'token' : '')
  vi.stubEnv('TWILIO_VERIFY_SERVICE_SID', withKeys ? 'VA_test' : '')
}

afterEach(() => { vi.unstubAllEnvs() })

describe('Phone checks in production without Twilio keys', () => {
  it('never uses the fake verifier', () => {
    production()
    expect(phoneChecksAvailable()).toBe(false)
    expect(verifier()).not.toBe(fakeVerifier)
  })

  it('refuses to send a code', async () => {
    const u = await makeUser({ phoneVerified: false })
    production()
    await expect(startPhoneCheck(u.id, phone())).rejects.toMatchObject({ message: MESSAGE, code: 'UNAVAILABLE' })
    expect(await prisma.phoneCheck.count({ where: { userId: u.id } })).toBe(0)
  })

  it('refuses 123456 and marks no phone verified, even with a code already sent', async () => {
    const u = await makeUser({ phoneVerified: false })
    const p = phone()
    await prisma.phoneCheck.create({ data: { userId: u.id, phone: p, channel: 'sms' } })
    production()
    const err = await confirmPhone(u.id, p, '123456').catch(e => e)
    expect(err).toBeInstanceOf(PhoneError)
    expect(err.message).toBe(MESSAGE)
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(after.phoneVerifiedAt).toBeNull()
    expect(after.phone).toBeNull()
    expect(await prisma.phoneCheck.count({ where: { userId: u.id, verifiedAt: { not: null } } })).toBe(0)
  })

  it('the phone routes answer with the message and verify nothing', async () => {
    const u = await makeUser({ phoneVerified: false })
    const token = await signIn(u)
    const p = phone()
    await prisma.phoneCheck.create({ data: { userId: u.id, phone: p, channel: 'sms' } })
    production()
    const sent = await call(startRoute, { token, body: { phone: p } })
    expect(sent.status).toBe(503)
    expect(sent.json.error).toBe(MESSAGE)
    const checked = await call(confirmRoute, { token, body: { phone: p, code: '123456' } })
    expect(checked.status).toBe(503)
    expect(checked.json.error).toBe(MESSAGE)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).phoneVerifiedAt).toBeNull()
  })
})

describe('Phone checks elsewhere', () => {
  it('production with the Twilio keys uses Twilio, not the fake', () => {
    production(true)
    expect(phoneChecksAvailable()).toBe(true)
    expect(verifier()).not.toBe(fakeVerifier)
  })

  it('local development without keys keeps the fake', () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('TWILIO_ACCOUNT_SID', '')
    expect(verifier()).toBe(fakeVerifier)
  })

  it('tests keep the fake, and 123456 verifies', async () => {
    const u = await makeUser({ phoneVerified: false })
    const p = phone()
    await startPhoneCheck(u.id, p)
    await confirmPhone(u.id, p, '123456')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).phoneVerifiedAt).not.toBeNull()
  })
})
