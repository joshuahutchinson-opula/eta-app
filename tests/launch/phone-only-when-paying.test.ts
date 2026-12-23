// Spec 6: a verified email is enough for anything free (free tickets and
// RSVPs, free bookings, free trips); a verified phone is needed only to pay.
// The price is always the server's own (the ticket type, the bookable), never
// anything the app sends.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as getTicket } from '@/app/api/events/[id]/tickets/route'
import { POST as reserveTable } from '@/app/api/events/[id]/tables/route'
import { POST as bookRoute } from '@/app/api/bookings/route'
import { POST as payBooking } from '@/app/api/bookings/[id]/pay/route'
import { POST as decideSplit } from '@/app/api/bookings/[id]/split/route'
import { POST as bookTrip } from '@/app/api/trips/[slug]/book/route'
import { addJmDays, jmDay } from '@/lib/jm-time'
import { call, makeBookable, makeEvent, makeTicketType, makeUser, makeVendor, signIn, uid, withPaymentsLive } from '../helpers'

const noPhone = () => makeUser({ emailVerified: true, phoneVerified: false })

describe('Event tickets: a phone only when the ticket costs something', () => {
  it('a free RSVP works with no verified phone', async () => {
    const ev = await makeEvent()
    const free = await makeTicketType(ev.id, { kind: 'FREE' })
    const u = await noPhone()
    const r = await call(getTicket, { token: await signIn(u), params: { id: ev.id }, body: { typeId: free.id } })
    expect(r.status).toBe(201)
    expect(r.json.status).toBe('CONFIRMED')
    expect(r.json.priceCents).toBe(0)
  })

  it('a paid ticket is refused without a verified phone, whatever the app sends', async () => {
    const ev = await makeEvent()
    const paid = await makeTicketType(ev.id, { kind: 'PAID', priceCents: 3000 })
    const u = await noPhone()
    const token = await signIn(u)
    for (const live of [false, true]) {
      const run = () => call(getTicket, { token, params: { id: ev.id }, body: { typeId: paid.id, priceCents: 0, free: true } })
      const r = live ? await withPaymentsLive(run) : await run()
      expect(r.status).toBe(403)
      expect(r.json.code).toBe('PHONE_UNVERIFIED')
    }
    expect(await prisma.ticket.count({ where: { userId: u.id } })).toBe(0)
    expect((await prisma.ticketType.findUniqueOrThrow({ where: { id: paid.id } })).taken).toBe(0)
  })

  it('a paid ticket goes through once the phone is verified', async () => {
    const ev = await makeEvent()
    const paid = await makeTicketType(ev.id, { kind: 'PAID', priceCents: 3000 })
    const u = await makeUser({ phoneVerified: true })
    const ok = await withPaymentsLive(async () => call(getTicket, { token: await signIn(u), params: { id: ev.id }, body: { typeId: paid.id } }))
    expect(ok.status).toBe(201)
    expect(ok.json.status).toBe('HELD')
  })

  it('every ticket, free ones too, still needs a verified email and an unpaused account', async () => {
    const ev = await makeEvent()
    const free = await makeTicketType(ev.id, { kind: 'FREE' })
    const noEmail = await makeUser({ emailVerified: false })
    const r1 = await call(getTicket, { token: await signIn(noEmail), params: { id: ev.id }, body: { typeId: free.id } })
    expect(r1.status).toBe(403)
    expect(r1.json.code).toBe('EMAIL_UNVERIFIED')
    const paused = await makeUser({ paused: true })
    const r2 = await call(getTicket, { token: await signIn(paused), params: { id: ev.id }, body: { typeId: free.id } })
    expect(r2.status).toBe(403)
    expect(await prisma.ticket.count({ where: { userId: { in: [noEmail.id, paused.id] } } })).toBe(0)
  })

  it('tables follow the same rule: free without a phone, paid needs one', async () => {
    const ev = await makeEvent()
    const freeTable = await makeTicketType(ev.id, { kind: 'TABLE', priceCents: 0, tableSize: 4 })
    const paidTable = await makeTicketType(ev.id, { kind: 'TABLE', priceCents: 20000, tableSize: 4 })
    const u = await noPhone()
    const token = await signIn(u)
    expect((await call(reserveTable, { token, params: { id: ev.id }, body: { typeId: freeTable.id } })).status).toBe(201)
    const paid = await withPaymentsLive(() => call(reserveTable, { token, params: { id: ev.id }, body: { typeId: paidTable.id } }))
    expect(paid.status).toBe(403)
    expect(paid.json.code).toBe('PHONE_UNVERIFIED')
  })
})

describe('Bookings: a phone only when money is due', () => {
  const day = (n: number) => addJmDays(jmDay(), n)

  it('a free booking works with no verified phone', async () => {
    const v = await makeVendor()
    const bk = await makeBookable(v.id, { payment: 'FREE' })
    const u = await noPhone()
    const r = await call(bookRoute, { token: await signIn(u), body: { bookableId: bk.id, date: day(3), time: '12:00', partySize: 2 } })
    expect(r.status).toBe(201)
  })

  it('a pay-now or deposit booking is refused without a verified phone', async () => {
    const v = await makeVendor()
    const payNow = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 4000 })
    const deposit = await makeBookable(v.id, { payment: 'DEPOSIT', priceCents: 4000, depositBps: 2500 })
    const u = await noPhone()
    const token = await signIn(u)
    for (const bk of [payNow, deposit]) {
      const r = await withPaymentsLive(() => call(bookRoute, { token, body: { bookableId: bk.id, date: day(3), time: '12:00', partySize: 2, priceCents: 0 } }))
      expect(r.status).toBe(403)
      expect(r.json.code).toBe('PHONE_UNVERIFIED')
    }
    expect(await prisma.booking.count({ where: { userId: u.id } })).toBe(0)
  })

  it('paying an accepted booking needs a verified phone', async () => {
    const u = await noPhone()
    const r2 = await withPaymentsLive(async () => call(payBooking, { token: await signIn(u), params: { id: 'nope' }, body: {} }))
    expect(r2.status).toBe(403)
    expect(r2.json.code).toBe('PHONE_UNVERIFIED')
  })

  it("a split booking: Cover the rest needs a phone, Cancel doesn't", async () => {
    const u = await noPhone()
    const token = await signIn(u)
    const cover = await call(decideSplit, { token, params: { id: 'nope' }, body: { choice: 'COVER' } })
    expect(cover.status).toBe(403)
    expect(cover.json.code).toBe('PHONE_UNVERIFIED')
    const cancel = await call(decideSplit, { token, params: { id: 'nope' }, body: { choice: 'CANCEL' } })
    expect(cancel.json.code).not.toBe('PHONE_UNVERIFIED')
  })
})

describe('Trips: a phone only when the trip costs something', () => {
  async function plannedTrip(ownerId: string) {
    const slug = `t-${uid()}`
    const trip = await prisma.trip.create({ data: { slug, name: 'Walk the cliffs', ownerId, status: 'PLANNING', source: 'app' } as never })
    await prisma.tripMember.create({ data: { tripId: trip.id, userId: ownerId, name: 'Owner', isOwner: true } as never })
    return slug
  }

  it('a free trip books with no verified phone; a paid one is refused', async () => {
    const u = await noPhone()
    const token = await signIn(u)
    const free = await call(bookTrip, { token, params: { slug: await plannedTrip(u.id) }, body: { estimatedPrice: 0 } })
    expect(free.json.code).not.toBe('PHONE_UNVERIFIED')
    expect(free.status).toBe(200)
    const paid = await withPaymentsLive(async () => call(bookTrip, { token, params: { slug: await plannedTrip(u.id) }, body: { estimatedPrice: 40 } }))
    expect(paid.status).toBe(403)
    expect(paid.json.code).toBe('PHONE_UNVERIFIED')
  })
})
