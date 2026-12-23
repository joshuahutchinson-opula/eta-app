// Spec 3 · Cancelling and changing — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { acceptBooking, book, cancelBooking, changeBooking, declineBooking, runBookingJobs } from '@/lib/booking'
import { cancelTrip, createTrip } from '@/lib/trip'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { makeBookable, makeUser, makeVendor, withPaymentsLive } from '../helpers'

const day = (n = 12) => addJmDays(jmDay(), n)
const HOUR = 3600_000
const wallet = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).walletBalance
const points = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).points

async function paidBooking(rule: 'FLEXIBLE' | 'STANDARD' | 'STRICT') {
  const v = await makeVendor()
  const b = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 10000, perPerson: false, rule })
  const u = await makeUser({ wallet: 100 })
  const made = await book(u.id, { bookableId: b.id, day: day(), time: '19:00', partySize: 2 })
  return { u, made, start: jmAt(day(), '19:00') }
}

describe("Spec 3 · Cancelling and changing", () => {
  it("Each rule (Flexible, Standard, Strict) refunds exactly the right share at the right times, to the wallet, with points taken back.", async () => {
    await withPaymentsLive(async () => {
      const cases: Array<['FLEXIBLE' | 'STANDARD' | 'STRICT', number, number]> = [
        ['FLEXIBLE', 25, 100], ['FLEXIBLE', 23, 0],
        ['STANDARD', 49, 100], ['STANDARD', 30, 50], ['STANDARD', 23, 0],
        ['STRICT', 8 * 24, 50], ['STRICT', 6 * 24, 0],
      ]
      for (const [rule, hoursBefore, back] of cases) {
        const { u, made, start } = await paidBooking(rule)
        const earned = await points(u.id)
        expect(earned).toBeGreaterThan(0)
        const r = await cancelBooking(made.id, 'GUEST', { userId: u.id }, new Date(start.getTime() - hoursBefore * HOUR))
        expect([rule, hoursBefore, r.refundCents]).toEqual([rule, hoursBefore, back * 100])
        expect(await wallet(u.id)).toBe(back)
        // Points come back off in the same share.
        expect(await points(u.id)).toBe(earned - Math.floor((earned * back) / 100))
      }
    })
  })

  it("Vendor cancellations, declines and no replies always refund in full.", async () => {
    await withPaymentsLive(async () => {
      // Vendor cancels an hour before the start: full refund.
      const { u, made, start } = await paidBooking('STRICT')
      const r = await cancelBooking(made.id, 'VENDOR', { vendorId: made.vendorId! }, new Date(start.getTime() - HOUR))
      expect(r.refundCents).toBe(10000)
      expect(await wallet(u.id)).toBe(100)
      // An accepted request whose guest then had to top up, declined later: anything paid comes back.
      const v = await makeVendor()
      const req = await makeBookable(v.id, { confirmMode: 'REQUEST', payment: 'PAY_NOW', priceCents: 3000, rule: 'STRICT' })
      const g = await makeUser({ wallet: 40 })
      const one = await book(g.id, { bookableId: req.id, day: day(), time: '12:00', partySize: 1 })
      await declineBooking(one.id, 'VENDOR', { vendorId: v.id })
      const two = await book(g.id, { bookableId: req.id, day: day(13), time: '12:00', partySize: 1 })
      await runBookingJobs(new Date(two.respondBy!.getTime() + 1000))
      expect(await prisma.booking.findUniqueOrThrow({ where: { id: two.id } })).toMatchObject({ status: 'DECLINED', declineReason: 'NO_REPLY' })
      expect(await wallet(g.id)).toBe(40)
      // A short wallet after accept lapses with nothing charged.
      const three = await book(g.id, { bookableId: req.id, day: day(14), time: '12:00', partySize: 1 })
      await prisma.user.update({ where: { id: g.id }, data: { walletBalance: 0 } })
      const acc = await acceptBooking(v.id, three.id)
      expect(acc).toMatchObject({ status: 'REQUESTED', paidCents: 0 })
      await runBookingJobs(new Date(acc.payBy!.getTime() + 1000))
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: three.id } })).status).toBe('LAPSED')
    })
  })

  it("Changes are free only while a full refund applies, and only into a free place.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const b = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 2000, rule: 'STANDARD', places: 2, times: ['12:00', '19:00'] })
      const u = await makeUser({ wallet: 200 })
      const other = await makeUser({ wallet: 200 })
      const made = await book(u.id, { bookableId: b.id, day: day(), time: '19:00', partySize: 1 })
      await book(other.id, { bookableId: b.id, day: day(), time: '12:00', partySize: 2 })
      const start = jmAt(day(), '19:00')
      const early = new Date(start.getTime() - 72 * HOUR)
      // The 12:00 time is full.
      await expect(changeBooking(u.id, made.id, { time: '12:00' }, early)).rejects.toMatchObject({ code: 'JUST_TAKEN' })
      // Another day with room, and a bigger party: the difference is charged.
      const moved = await changeBooking(u.id, made.id, { day: day(13), partySize: 2 }, early)
      expect(moved).toMatchObject({ partySize: 2, paidCents: 4000 })
      expect(await wallet(u.id)).toBe(160)
      // Inside 48 hours a full refund no longer applies: no free change.
      await expect(changeBooking(u.id, made.id, { time: '12:00' }, new Date(jmAt(day(13), '19:00').getTime() - 30 * HOUR))).rejects.toMatchObject({ code: 'CHANGE_NOT_FREE' })
      // Free bookings can always change (into a free place).
      const free = await makeBookable(v.id, { times: ['12:00', '19:00'] })
      const f = await book(u.id, { bookableId: free.id, day: day(15), time: '19:00', partySize: 2 })
      expect((await changeBooking(u.id, f.id, { time: '12:00' }, new Date(jmAt(day(15), '19:00').getTime() - 3 * HOUR))).time).toBe('12:00')
    })
  })

  it("Cancelling a trip cancels its bookings each under its own rule.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const flex = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 4000, perPerson: false, rule: 'FLEXIBLE' })
      const strict = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 6000, perPerson: false, rule: 'STRICT' })
      const u = await makeUser({ wallet: 100 })
      const trip = await createTrip(u.id, { city: 'NEGRIL', start: day(3), end: day(5) })
      await book(u.id, { bookableId: flex.id, day: day(4), time: '12:00', partySize: 1 })
      await book(u.id, { bookableId: strict.id, day: day(4), time: '19:00', partySize: 1 })
      const preview = await cancelTrip(u.id, trip.id)
      // Flexible (more than 24 h out): all back. Strict (under 7 days): nothing.
      expect('preview' in preview && preview.preview?.totalRefundCents).toBe(4000)
      const done = await cancelTrip(u.id, trip.id, { confirm: true })
      expect(done).toMatchObject({ cancelled: true })
      const rows = await prisma.booking.findMany({ where: { userId: u.id }, orderBy: { priceCents: 'asc' } })
      expect(rows.map(r => [r.status, r.refundAmount ?? 0])).toEqual([['CANCELLED', 40], ['CANCELLED', 0]])
    })
  })
})
