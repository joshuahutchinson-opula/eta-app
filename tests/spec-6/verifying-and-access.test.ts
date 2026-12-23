// Spec 6 · Verifying and access — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { fakeIdProvider, shouldPromptId } from '@/lib/id-verify'
import { scanTicket } from '@/lib/door'
import { ticketCode } from '@/lib/tickets'
import { POST as review } from '@/app/api/reviews/route'
import { POST as joinTravelTrip } from '@/app/api/travel-trips/join/route'
import { POST as reserve } from '@/app/api/reservations/route'
import { POST as pay } from '@/app/api/pay/route'
import { POST as redeem } from '@/app/api/rewards/redeem/route'
import { GET as referrals } from '@/app/api/referrals/route'
import { POST as donate } from '@/app/api/causes/[id]/donate/route'
import { POST as refundBalance } from '@/app/api/wallet/refund-balance/route'
import { POST as phoneStart } from '@/app/api/account/phone/start/route'
import { POST as phoneConfirm } from '@/app/api/account/phone/confirm/route'
import { PUT as updateMe } from '@/app/api/users/me/route'
import { GET as vendorBookings } from '@/app/api/vendor-app/vendors/[id]/bookings/route'
import { GET as fraudAlerts } from '@/app/api/fraud-alerts/route'
import { GET as listVendors } from '@/app/api/vendors/route'
import { GET as vendorDetail } from '@/app/api/vendors/[id]/route'
import { GET as listEvents } from '@/app/api/events/route'
import { GET as eventDetail } from '@/app/api/events/[id]/route'
import { POST as ageCheck } from '@/app/api/account/age/route'
import { GET as myTickets } from '@/app/api/tickets/route'
import { POST as snooze } from '@/app/api/account/id/snooze/route'
import { POST as idStart } from '@/app/api/account/id/start/route'
import { POST as idComplete } from '@/app/api/account/id/complete/route'
import { POST as getTicket } from '@/app/api/events/[id]/tickets/route'
import { call, makeEvent, makeTicketType, makeUser, makeVendor, signIn, uid, withPaymentsLive } from '../helpers'

const ADULT_DOB = '1990-04-02'
const MINOR_DOB = '2012-04-02'

async function ticketFor(userId: string, eventId: string) {
  return prisma.ticket.create({ data: { userId, eventId, quantity: 1, unitPrice: 0, totalPrice: 0, code: ticketCode() } })
}

describe('Spec 6 · Verifying and access', () => {
  it('Every action in the Verifying table is refused by the server until its step is done, not just hidden in the app.', async () => {
    const vendor = await makeVendor()
    // Email step: free bookings, joining a trip, reviews.
    const noEmail = await makeUser({ emailVerified: false })
    const t0 = await signIn(noEmail)
    for (const [h, body] of [
      [review, { vendorId: vendor.id, rating: 5, comment: 'Great' }],
      [joinTravelTrip, { code: 'ABCDEFGH' }],
      [reserve, { vendorId: vendor.id, date: new Date(Date.now() + 86_400_000).toISOString(), partySize: 2 }],
    ] as const) {
      const r = await call(h as never, { token: t0, body })
      expect(r.status).toBe(403)
      expect(r.json.code).toBe('EMAIL_UNVERIFIED')
    }
    // Phone step: paying, points, referrals, the wallet.
    const noPhone = await makeUser({ emailVerified: true, phoneVerified: false })
    const t1 = await signIn(noPhone)
    for (const [h, opts] of [
      [pay, { body: { vendorId: vendor.id, amount: 10, rail: 'ETA Wallet' } }],
      [redeem, { body: { rewardId: 'any' } }],
      [referrals, {}],
      [donate, { body: { points: 10 }, params: { id: 'negril' } }],
      [refundBalance, { body: {} }],
    ] as const) {
      const r = await call(h as never, { token: t1, ...(opts as object) })
      expect(r.status).toBe(403)
      expect(r.json.code).toBe('PHONE_UNVERIFIED')
    }
    // Free things need only the email: a free RSVP works without a phone; a
    // paid ticket (priced by the stored ticket type) doesn't.
    const ev = await makeEvent()
    const freeType = await makeTicketType(ev.id, { kind: 'FREE' })
    const paidType = await makeTicketType(ev.id, { kind: 'PAID', priceCents: 2500 })
    const rsvp = await call(getTicket, { token: t1, params: { id: ev.id }, body: { typeId: freeType.id } })
    expect(rsvp.status).toBe(201)
    const paidNoPhone = await withPaymentsLive(() => call(getTicket, { token: t1, params: { id: ev.id }, body: { typeId: paidType.id } }))
    expect(paidNoPhone.status).toBe(403)
    expect(paidNoPhone.json.code).toBe('PHONE_UNVERIFIED')
    // Once the phone is verified, the gate opens (the request gets past it).
    await call(phoneStart, { token: t1, body: { phone: '+1 876 555 0101' } })
    expect((await call(phoneConfirm, { token: t1, body: { phone: '+1 876 555 0101', code: '123456' } })).status).toBe(200)
    const after = await call(pay, { token: t1, body: { vendorId: vendor.id, amount: 10, rail: 'ETA Wallet' } })
    expect(after.json.code).not.toBe('PHONE_UNVERIFIED')
  })

  it('A phone number can be on only one account.', async () => {
    const phone = `+1876${String(Math.floor(Math.random() * 1e7)).padStart(7, '0')}`
    const a = await makeUser({ phoneVerified: false })
    const ta = await signIn(a)
    await call(phoneStart, { token: ta, body: { phone } })
    expect((await call(phoneConfirm, { token: ta, body: { phone, code: '123456' } })).status).toBe(200)
    const b = await makeUser({ phoneVerified: false })
    const tb = await signIn(b)
    const r = await call(phoneStart, { token: tb, body: { phone } })
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('TAKEN')
    expect((await call(updateMe, { method: 'PUT', token: tb, body: { phone } })).status).toBe(409)
  })

  it('Business and admin actions are refused for personal accounts without that link or role.', async () => {
    const owner = await makeUser()
    const vendor = await makeVendor({ ownerId: owner.id })
    const guest = await makeUser()
    const tg = await signIn(guest)
    expect((await call(vendorBookings, { token: tg, params: { id: vendor.id } })).status).toBe(403)
    expect((await call(fraudAlerts, { token: tg })).status).toBe(403)
    // The linked owner and an admin get in.
    expect((await call(vendorBookings, { token: await signIn(owner), params: { id: vendor.id } })).status).toBe(200)
    const admin = await makeUser({ role: 'ADMIN' })
    expect((await call(fraudAlerts, { token: await signIn(admin) })).status).toBe(200)
    // A removed link stops working.
    await prisma.businessMember.updateMany({ where: { vendorId: vendor.id, userId: owner.id }, data: { removedAt: new Date() } })
    expect((await call(vendorBookings, { token: await signIn(owner), params: { id: vendor.id } })).status).toBe(403)
  })

  it("A paused account can't top up, pay or redeem, but its tickets still scan.", async () => {
    const vendor = await makeVendor()
    const u = await makeUser({ phoneVerified: true, paused: true, wallet: 50 })
    const t = await signIn(u)
    expect((await call(pay, { token: t, body: { vendorId: vendor.id, amount: 10, rail: 'ETA Wallet' } })).json.code).toBe('ACCOUNT_PAUSED')
    expect((await call(redeem, { token: t, body: { rewardId: 'any' } })).json.code).toBe('ACCOUNT_PAUSED')
    // Stage 7 adds the top-up route; its paused check is asserted here then.
    const event = await makeEvent()
    const ticket = await ticketFor(u.id, event.id)
    const scan = await scanTicket(event.id, ticket.code)
    expect(scan.status).toBe('VALID')
  })

  it('Age-restricted places and 18+ events show only after the age check or ID verification, and never to anyone under 18.', async () => {
    const bar = await makeVendor({ name: `Rum Bar ${uid()}`, adultOnly: true })
    const party = await makeEvent({ adultOnly: true, startAt: new Date(Date.now() + 2 * 86_400_000) })
    const listed = async (token: string | null) => {
      const v = await call(listVendors, { token, url: `http://localhost/api/vendors?ids=${bar.id}` })
      const e = await call(listEvents, { token, url: `http://localhost/api/events?ids=${party.id}` })
      return { vendor: (v.json as Array<{ id: string }>).some(x => x.id === bar.id), event: (e.json as Array<{ id: string }>).some(x => x.id === party.id) }
    }
    // Nobody signed in, and a person who hasn't done the age check.
    expect(await listed(null)).toEqual({ vendor: false, event: false })
    const unknown = await signIn(await makeUser())
    expect(await listed(unknown)).toEqual({ vendor: false, event: false })
    expect((await call(vendorDetail, { token: unknown, params: { id: bar.id } })).json.code).toBe('AGE_CHECK_REQUIRED')
    // The age check opens it for adults…
    expect((await call(ageCheck, { token: unknown, body: { dateOfBirth: ADULT_DOB } })).json.access).toBe('adult')
    expect(await listed(unknown)).toEqual({ vendor: true, event: true })
    expect((await call(eventDetail, { token: unknown, params: { id: party.id } })).status).toBe(200)
    // …as does ID verification.
    const verified = await signIn(await makeUser({ idVerified: true, dateOfBirth: ADULT_DOB }))
    expect(await listed(verified)).toEqual({ vendor: true, event: true })
    // Never to anyone under 18, by date of birth or ID.
    const minor = await signIn(await makeUser())
    expect((await call(ageCheck, { token: minor, body: { dateOfBirth: MINOR_DOB } })).json.access).toBe('minor')
    expect(await listed(minor)).toEqual({ vendor: false, event: false })
    expect((await call(vendorDetail, { token: minor, params: { id: bar.id } })).status).toBe(404)
    const minorId = await signIn(await makeUser({ idVerified: true, dateOfBirth: MINOR_DOB }))
    expect(await listed(minorId)).toEqual({ vendor: false, event: false })
  })

  it("Tickets for ID-verified people show Verified 18+ with their photo; others don't.", async () => {
    const party = await makeEvent({ adultOnly: true })
    const verified = await makeUser({ idVerified: true, dateOfBirth: ADULT_DOB })
    const plain = await makeUser({ ageConfirmed: true, dateOfBirth: ADULT_DOB })
    const tv = await ticketFor(verified.id, party.id)
    await ticketFor(plain.id, party.id)
    const mine = (await call(myTickets, { token: await signIn(verified) })).json.find((t: { id: string }) => t.id === tv.id)
    expect(mine.verified18).toBe(true)
    expect(mine.verifiedPhotoUrl).toBe('https://img.example.test/face.jpg')
    const theirs = (await call(myTickets, { token: await signIn(plain) })).json[0]
    expect(theirs.verified18).toBe(false)
    expect(theirs.verifiedPhotoUrl).toBeNull()
    // The door sees the same.
    expect(await scanTicket(party.id, tv.code)).toMatchObject({ status: 'VALID', verified18: true, photoUrl: 'https://img.example.test/face.jpg' })
  })

  it('Not now hides the ID prompt for 30 days.', async () => {
    const u = await makeUser()
    expect(await shouldPromptId(u.id)).toBe(true)
    const r = await call(snooze, { token: await signIn(u), body: {} })
    const until = new Date(r.json.until).getTime()
    expect(Math.round((until - Date.now()) / 86_400_000)).toBe(30)
    expect(await shouldPromptId(u.id)).toBe(false)
    await prisma.user.update({ where: { id: u.id }, data: { idPromptSnoozedUntil: new Date(Date.now() - 1) } })
    expect(await shouldPromptId(u.id)).toBe(true)
  })

  it('ETA stores the verification result, not the ID images.', async () => {
    const u = await makeUser()
    const t = await signIn(u)
    const { ref } = (await call(idStart, { token: t, body: {} })).json
    fakeIdProvider.outcomes.set(ref, { ref, status: 'verified', dateOfBirth: ADULT_DOB, photoUrl: 'https://provider.example.test/face-crop.jpg' })
    expect((await call(idComplete, { token: t, body: { ref } })).json.status).toBe('verified')
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(after.idVerifiedAt).not.toBeNull()
    expect(after.dateOfBirth).toBe(ADULT_DOB)
    expect(after.idPhotoUrl).toBe('https://provider.example.test/face-crop.jpg')
    expect(after.idCheckRef).toBeNull()
    // No table has a column for ID document images.
    const cols = await prisma.$queryRawUnsafe<{ column_name: string }[]>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND (column_name ILIKE '%document%' OR column_name ILIKE '%passport%' OR column_name ILIKE 'id%image%' OR column_name ILIKE '%idfront%' OR column_name ILIKE '%idback%')`)
    expect(cols).toEqual([])
  })
})
