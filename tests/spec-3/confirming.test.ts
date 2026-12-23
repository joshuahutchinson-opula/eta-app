// Spec 3 · Confirming — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { acceptBooking, book, declineBooking, runBookingJobs } from '@/lib/booking'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { makeBookable, makeUser, makeVendor, withPaymentsLive } from '../helpers'

const day = (n = 10) => addJmDays(jmDay(), n)
const wallet = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).walletBalance
const notified = (userId: string, key: string) => prisma.notificationLog.count({ where: { userId, key } })

describe("Spec 3 · Confirming", () => {
  it("Instant vendors confirm and charge immediately; on-request bookings charge nothing until the vendor accepts.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const u = await makeUser({ wallet: 100 })
      const instant = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 3000 })
      const a = await book(u.id, { bookableId: instant.id, day: day(), time: '12:00', partySize: 1 })
      expect(a).toMatchObject({ status: 'CONFIRMED', paidCents: 3000 })
      expect(await wallet(u.id)).toBe(70)

      const onRequest = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 2000, confirmMode: 'REQUEST' })
      const r = await book(u.id, { bookableId: onRequest.id, day: day(11), time: '12:00', partySize: 1 })
      expect(r).toMatchObject({ status: 'REQUESTED', paidCents: 0 })
      expect(await wallet(u.id)).toBe(70)
      // The place is held while it waits.
      expect(await prisma.booking.aggregate({ where: { bookableId: onRequest.id, status: 'REQUESTED' }, _sum: { places: true } })).toMatchObject({ _sum: { places: 1 } })
      const accepted = await acceptBooking(v.id, r.id)
      expect(accepted).toMatchObject({ status: 'CONFIRMED', paidCents: 2000 })
      expect(await wallet(u.id)).toBe(50)
      // The app only checks there's enough when requesting: short now means no request.
      const poor = await makeUser({ wallet: 5 })
      await expect(book(poor.id, { bookableId: onRequest.id, day: day(12), time: '12:00', partySize: 1 })).rejects.toMatchObject({ code: 'WALLET_SHORT' })
    })
  })

  it("Accept, Decline and Suggest another time each move the booking to the right state and notify the customer.", async () => {
    const v = await makeVendor()
    const b = await makeBookable(v.id, { confirmMode: 'REQUEST' })
    const u = await makeUser()
    const one = await book(u.id, { bookableId: b.id, day: day(), time: '12:00', partySize: 2 })
    const two = await book(u.id, { bookableId: b.id, day: day(11), time: '12:00', partySize: 2 })
    const three = await book(u.id, { bookableId: b.id, day: day(12), time: '12:00', partySize: 2 })
    expect((await acceptBooking(v.id, one.id)).status).toBe('CONFIRMED')
    expect((await declineBooking(two.id, 'VENDOR', { vendorId: v.id })).status).toBe('DECLINED')
    const at = jmAt(day(12), '19:00')
    const s = await declineBooking(three.id, 'SUGGESTED', { vendorId: v.id, suggestedTime: at })
    expect(s).toMatchObject({ status: 'DECLINED', declineReason: 'SUGGESTED' })
    expect(s.suggestedTime?.toISOString()).toBe(at.toISOString())
    expect(await notified(u.id, `booking:${one.id}:accepted`)).toBe(1)
    expect(await notified(u.id, `booking:${two.id}:declined`)).toBe(1)
    expect(await notified(u.id, `booking:${three.id}:suggested`)).toBe(1)
    // Answered once: a second answer is refused.
    await expect(acceptBooking(v.id, two.id)).rejects.toMatchObject({ code: 'ANSWERED' })
  })

  it("No reply in 2 hours (or 1 hour before start) declines with nothing charged.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const b = await makeBookable(v.id, { confirmMode: 'REQUEST', payment: 'PAY_NOW', priceCents: 1500, minAheadHours: 1 })
      const u = await makeUser({ wallet: 50 })
      const now = jmAt(day(), '08:00')
      const far = await book(u.id, { bookableId: b.id, day: day(), time: '19:00', partySize: 1 }, now)
      expect(far.respondBy?.getTime()).toBe(now.getTime() + 2 * 3600_000)
      const near = await book(u.id, { bookableId: b.id, day: day(), time: '12:00', partySize: 1, allowOverlap: true }, new Date(jmAt(day(), '10:30')))
      // 1 hour before the start comes first here.
      expect(near.respondBy?.toISOString()).toBe(jmAt(day(), '11:00').toISOString())
      await runBookingJobs(new Date(now.getTime() + 2 * 3600_000 + 1000))
      expect(await prisma.booking.findUniqueOrThrow({ where: { id: far.id } })).toMatchObject({ status: 'DECLINED', declineReason: 'NO_REPLY', paidCents: 0 })
      await runBookingJobs(new Date(jmAt(day(), '11:00').getTime() + 1000))
      expect(await prisma.booking.findUniqueOrThrow({ where: { id: near.id } })).toMatchObject({ status: 'DECLINED', declineReason: 'NO_REPLY', paidCents: 0 })
      expect(await wallet(u.id)).toBe(50)
      expect(await prisma.transaction.count({ where: { userId: u.id } })).toBe(0)
      expect(await notified(u.id, `booking:${far.id}:no_reply`)).toBe(1)
    })
  })
})
