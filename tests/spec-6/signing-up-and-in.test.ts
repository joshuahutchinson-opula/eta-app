// Spec 6 · Signing up and in — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { decodeSession } from '@/lib/auth-server'
import { sessionFor } from '@/lib/oauth'
import { createTrip } from '@/lib/travel-trips'
import { ensureReferralCode } from '@/lib/referrals'
import { addJmDays, jmDay } from '@/lib/jm-time'
import { POST as startCode } from '@/app/api/auth/email/start/route'
import { POST as verifyCode } from '@/app/api/auth/email/verify/route'
import { POST as signup } from '@/app/api/auth/signup/route'
import { POST as login } from '@/app/api/auth/login/route'
import { POST as claim } from '@/app/api/account/claim/route'
import { call, lastCodeTo, makeUser, makeVendor, uid } from '../helpers'

async function emailSignUp(email: string, name = 'Jordan Hutch') {
  await call(startCode, { body: { email } })
  const v = await call(verifyCode, { body: { email, code: lastCodeTo(email) } })
  if (v.json.token) return v.json.token as string
  const s = await call(signup, { body: { signupTicket: v.json.signupTicket, name, residence: 'VISITOR', acceptTerms: true } })
  return s.json.token as string
}

const userIdOf = (token: string) => { const d = decodeSession(token); if (!d.ok) throw new Error('bad token'); return d.claims.userId }
const countEmail = (email: string) => prisma.user.count({ where: { email: { equals: email, mode: 'insensitive' } } })

describe('Spec 6 · Signing up and in', () => {
  it('Apple, Google and email sign-up each make exactly one account; the same email by another method signs into it.', async () => {
    // Email first, then Google with the same address.
    const e1 = `maya-${uid()}@example.test`
    const t1 = await emailSignUp(e1)
    expect(await countEmail(e1)).toBe(1)
    const g = await sessionFor({ email: e1, name: 'Maya', picture: null, emailVerified: true })
    expect(userIdOf(g)).toBe(userIdOf(t1))
    expect(await countEmail(e1)).toBe(1)

    // Apple first (a new account), then an email code signs into it.
    const e2 = `dev-${uid()}@privaterelay.appleid.com`
    const a = await sessionFor({ email: e2, name: 'Dev', picture: null, emailVerified: true })
    expect(await countEmail(e2)).toBe(1)
    await call(startCode, { body: { email: e2 } })
    const v = await call(verifyCode, { body: { email: e2, code: lastCodeTo(e2) } })
    expect(v.json.needsProfile).toBeUndefined()
    expect(userIdOf(v.json.token)).toBe(userIdOf(a))

    // Google first, then Apple with the same address.
    const e3 = `sam-${uid()}@example.test`
    const g3 = await sessionFor({ email: e3, name: 'Sam', picture: null, emailVerified: true })
    const a3 = await sessionFor({ email: e3.toUpperCase(), name: 'Sam', picture: null, emailVerified: true })
    expect(userIdOf(a3)).toBe(userIdOf(g3))
    expect(await countEmail(e3)).toBe(1)
  })

  it('Email codes expire after 10 minutes, work once, and lock after 5 wrong tries.', async () => {
    const email = `codes-${uid()}@example.test`
    // 10 minutes.
    await call(startCode, { body: { email } })
    const row = await prisma.emailCode.findFirstOrThrow({ where: { email, usedAt: null } })
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeGreaterThanOrEqual(10 * 60_000 - 1000)
    expect(row.expiresAt.getTime() - row.createdAt.getTime()).toBeLessThanOrEqual(10 * 60_000 + 1000)
    const expiredCode = lastCodeTo(email)
    await prisma.emailCode.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() - 1) } })
    expect((await call(verifyCode, { body: { email, code: expiredCode } })).json.code).toBe('EXPIRED')

    // Once.
    await call(startCode, { body: { email } })
    const code = lastCodeTo(email)
    expect((await call(verifyCode, { body: { email, code } })).status).toBe(200)
    expect((await call(verifyCode, { body: { email, code } })).status).toBe(400)

    // 5 wrong tries lock it, even for the right code.
    await call(startCode, { body: { email } })
    const right = lastCodeTo(email)
    const wrong = right === '000000' ? '111111' : '000000'
    const results = []
    for (let i = 0; i < 5; i++) results.push(await call(verifyCode, { body: { email, code: wrong } }))
    expect(results.slice(0, 4).every(r => r.json.code === 'WRONG_CODE')).toBe(true)
    expect(results[4].json.code).toBe('LOCKED')
    expect((await call(verifyCode, { body: { email, code: right } })).json.code).toBe('LOCKED')
    expect((await call(startCode, { body: { email } })).status).toBe(429)
  })

  it("A guest's trip, saved places and invites move into the new account at sign-up.", async () => {
    const friend = await makeUser()
    const start = addJmDays(jmDay(), 20)
    const invited = await createTrip(friend.id, { city: 'NEGRIL', start, end: addJmDays(start, 4) })
    const vendor = await makeVendor()
    const token = await emailSignUp(`guest-${uid()}@example.test`)
    const res = await call(claim, {
      token,
      body: {
        saved: [{ kind: 'VENDOR', refId: vendor.id }],
        trip: { city: 'OCHO_RIOS', start: addJmDays(start, 30), end: addJmDays(start, 33) },
        invites: [invited.inviteCode],
      },
    })
    expect(res.status).toBe(200)
    const id = userIdOf(token)
    expect(await prisma.saved.count({ where: { userId: id, refId: vendor.id } })).toBe(1)
    expect(await prisma.travelTrip.count({ where: { ownerId: id, city: 'OCHO_RIOS' } })).toBe(1)
    expect(await prisma.travelTripMember.count({ where: { userId: id, tripId: invited.id } })).toBe(1)
  })

  it('Bring Your Crew, trip and partner links used before sign-up are linked to the account.', async () => {
    const inviter = await makeUser()
    const code = (await ensureReferralCode(inviter.id))!
    const host = await makeUser()
    const start = addJmDays(jmDay(), 40)
    const trip = await createTrip(host.id, { city: 'NEGRIL', start, end: addJmDays(start, 3) })
    const partner = await prisma.partnerProperty.create({ data: { name: 'Rockhouse Test', code: `RH${uid()}`.toUpperCase(), city: 'NEGRIL' } })
    const token = await emailSignUp(`linked-${uid()}@example.test`)
    const res = await call(claim, { token, body: { referralCode: code, tripCode: trip.inviteCode, partnerCode: partner.code } })
    expect(res.json).toMatchObject({ referral: true, tripLink: true, partner: true })
    const id = userIdOf(token)
    const u = await prisma.user.findUniqueOrThrow({ where: { id } })
    expect(u.referredById).toBe(inviter.id)
    expect(u.partnerPropertyId).toBe(partner.id)
    expect(await prisma.referral.count({ where: { refereeId: id, referrerId: inviter.id } })).toBe(1)
    expect(await prisma.travelTripMember.count({ where: { userId: id, tripId: trip.id } })).toBe(1)
  })

  it('Existing password accounts still sign in.', async () => {
    const u = await makeUser({ password: await bcrypt.hash('old-password-123', 10) })
    const res = await call(login, { body: { email: u.email, password: 'old-password-123' } })
    expect(res.status).toBe(200)
    expect(userIdOf(res.json.token)).toBe(u.id)
    expect(res.json.offerEmailCode).toBe(true)
    expect((await call(login, { body: { email: u.email, password: 'wrong-password' } })).status).toBe(401)
  })
})
