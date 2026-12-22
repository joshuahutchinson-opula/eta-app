// Spec 6 · Security — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { ticketCode } from '@/lib/tickets'
import { GET as me } from '@/app/api/users/me/route'
import { DELETE as signOut, GET as sessions } from '@/app/api/account/sessions/route'
import { POST as notMe } from '@/app/api/account/not-me/route'
import { POST as stepUpOptions } from '@/app/api/auth/step-up/options/route'
import { POST as stepUpVerify } from '@/app/api/auth/step-up/verify/route'
import { POST as refundBalance } from '@/app/api/wallet/refund-balance/route'
import { POST as sendTicket } from '@/app/api/tickets/[id]/send/route'
import { POST as emailStart } from '@/app/api/account/email/start/route'
import { POST as phoneStart } from '@/app/api/account/phone/start/route'
import { POST as pay } from '@/app/api/pay/route'
import { call, lastCodeTo, lastEmailTo, makeEvent, makeUser, makeVendor, signIn, uid } from '../helpers'

async function stepUp(token: string, email: string, purpose: string) {
  const o = await call(stepUpOptions, { token, body: { purpose } })
  expect(o.json.method).toBe('email') // no passkey on a test phone: email code instead
  const v = await call(stepUpVerify, { token, body: { purpose, code: lastCodeTo(email) } })
  return v.json.stepUpToken as string
}

describe('Spec 6 · Security', () => {
  it('Signing out a phone, or Sign out everywhere, stops its sessions at once.', async () => {
    const u = await makeUser()
    const phoneA = await signIn(u, 'phone-a')
    const phoneB = await signIn(u, 'phone-b')
    const phoneC = await signIn(u, 'phone-c')
    const list = (await call(sessions, { token: phoneA })).json.sessions as Array<{ id: string; current: boolean }>
    expect(list).toHaveLength(3)
    const bId = (await prisma.session.findFirstOrThrow({ where: { userId: u.id, deviceId: 'phone-b' } })).id
    expect((await call(signOut, { method: 'DELETE', token: phoneA, body: { id: bId } })).status).toBe(200)
    expect((await call(me, { token: phoneB })).status).toBe(401)
    expect((await call(me, { token: phoneA })).status).toBe(200)
    expect((await call(signOut, { method: 'DELETE', token: phoneA, body: { all: true } })).status).toBe(200)
    expect((await call(me, { token: phoneA })).status).toBe(401)
    expect((await call(me, { token: phoneC })).status).toBe(401)
  })

  it('Face ID or the passcode is asked before each action listed under Protecting money.', async () => {
    process.env.PAYMENTS_LIVE = 'true'
    try {
      const u = await makeUser({ phoneVerified: true, wallet: 20 })
      const friend = await makeUser()
      const t = await signIn(u)
      const event = await makeEvent()
      const ticket = await prisma.ticket.create({ data: { userId: u.id, eventId: event.id, quantity: 1, unitPrice: 10, totalPrice: 10, code: ticketCode() } })

      // Each action refuses without the check…
      const refused = [
        await call(refundBalance, { token: t, body: {} }),
        await call(sendTicket, { token: t, params: { id: ticket.id }, body: { email: friend.email } }),
        await call(emailStart, { token: t, body: { email: `new-${uid()}@example.test` } }),
        await call(phoneStart, { token: t, body: { phone: '+1 876 555 0199' } }),
      ]
      for (const r of refused) expect(r.json.code).toBe('STEP_UP_REQUIRED')

      // …and goes through with it. A check is for one purpose only.
      const refundStep = await stepUp(t, u.email, 'refund_balance')
      expect((await call(sendTicket, { token: t, params: { id: ticket.id }, body: { email: friend.email }, headers: { 'x-step-up': refundStep } })).json.code).toBe('STEP_UP_REQUIRED')
      const r1 = await call(refundBalance, { token: t, body: {}, headers: { 'x-step-up': refundStep } })
      expect(r1.json).toMatchObject({ status: 'SENT', refundedCents: 2000 })
      const sendStep = await stepUp(t, u.email, 'send_ticket')
      expect((await call(sendTicket, { token: t, params: { id: ticket.id }, body: { email: friend.email }, headers: { 'x-step-up': sendStep } })).status).toBe(200)
      const contactStep = await stepUp(t, u.email, 'change_contact')
      expect((await call(emailStart, { token: t, body: { email: `new-${uid()}@example.test` }, headers: { 'x-step-up': contactStep } })).json.sent).toBe(true)
      expect((await call(phoneStart, { token: t, body: { phone: '+1 876 555 0199' }, headers: { 'x-step-up': contactStep } })).json.sent).toBe(true)

      // Top-ups and payments don't ask (3D Secure checks top-ups).
      const vendor = await makeVendor()
      expect((await call(pay, { token: t, body: { vendorId: vendor.id, amount: 1, rail: 'ETA Wallet' } })).json.code).not.toBe('STEP_UP_REQUIRED')
    } finally {
      process.env.PAYMENTS_LIVE = 'false'
    }
  })

  it("A new phone sign-in sends a notice; This wasn't me signs out everywhere and pauses the wallet.", async () => {
    const u = await makeUser({ phoneVerified: true })
    const first = await signIn(u, 'home-phone')
    expect(lastEmailTo(u.email)).toBeNull() // the account's first phone: no notice
    await signIn(u, 'home-phone')
    expect(lastEmailTo(u.email)).toBeNull() // a phone it knows: no notice
    await signIn(u, 'strange-phone')
    const notice = lastEmailTo(u.email)
    expect(notice?.subject).toMatch(/New sign-in/)
    const token = notice!.text.match(/not-me#(\S+)/)![1]
    expect((await call(notMe, { body: { token } })).status).toBe(200)
    expect((await call(me, { token: first })).status).toBe(401)
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(after.pausedAt).not.toBeNull()
    expect(await prisma.session.count({ where: { userId: u.id, revokedAt: null } })).toBe(0)
    expect(await prisma.supportCase.count({ where: { userId: u.id, kind: 'NOT_ME' } })).toBe(1)
    // The paused wallet can't pay.
    const again = await signIn(await prisma.user.findUniqueOrThrow({ where: { id: u.id } }), 'home-phone')
    expect((await call(pay, { token: again, body: { vendorId: (await makeVendor()).id, amount: 1, rail: 'ETA Wallet' } })).json.code).toBe('ACCOUNT_PAUSED')
  })
})
