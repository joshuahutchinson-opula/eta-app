// Spec 3 · On the day — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book, checkBooking, markBooking, priceFor, runBookingJobs } from '@/lib/booking'
import { issuePayCode, payWithCode } from '@/lib/biz-pay'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { addMember, makeBookable, makeUser, makeVendor, withPaymentsLive } from '../helpers'

/** A booking for today at 00:01 Jamaica time, made the evening before. */
async function bookToday(bookableId: string, userId: string, partySize = 1) {
  const today = jmDay()
  return book(userId, { bookableId, day: today, time: '00:01', partySize, allowOverlap: true }, new Date(jmAt(today, '00:01').getTime() - 3 * 3600_000))
}

describe("Spec 3 · On the day", () => {
  it("Scan & Pay at that vendor that day, or scanning the booking QR, completes the booking once.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const staff = await makeUser()
      await addMember(v.id, staff.id, 'STAFF')
      const b = await makeBookable(v.id, { times: ['00:01'], payment: 'AT_PLACE', priceCents: 4000, perPerson: false })
      const guest = await makeUser({ wallet: 100, phoneVerified: true })
      const one = await bookToday(b.id, guest.id)
      const { code } = await issuePayCode(v.id, staff.id)
      await payWithCode({ userId: guest.id, code, amount: 40 })
      const paid = await prisma.booking.findUniqueOrThrow({ where: { id: one.id } })
      expect(paid).toMatchObject({ status: 'COMPLETED', paidCents: 4000 })
      const completedAt = paid.completedAt
      // Scanning afterwards doesn't complete it again.
      const again = await checkBooking(v.id, { code: `ETA-BK:${one.code}` })
      expect(again).toMatchObject({ valid: true, completed: true })
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: one.id } })).completedAt?.toISOString()).toBe(completedAt?.toISOString())

      const other = await makeUser()
      const two = await bookToday(b.id, other.id)
      const scan = await checkBooking(v.id, { code: `ETA-BK:${two.code}` })
      expect(scan).toMatchObject({ valid: true, completed: true })
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: two.id } })).status).toBe('COMPLETED')
      expect(await prisma.notificationLog.count({ where: { userId: other.id, key: `booking:${two.id}:completed` } })).toBe(0) // the review prompt, not a push
      expect(await prisma.reviewPrompt.count({ where: { userId: other.id, vendorId: v.id } })).toBe(1)
    })
  })

  it("Arrived and No-show work until midnight; untouched bookings close as Completed (paid) or Unconfirmed (free) at midnight.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const today = jmDay()
      const free = await makeBookable(v.id, { times: ['00:01'] })
      const paidB = await makeBookable(v.id, { times: ['00:01'], payment: 'PAY_NOW', priceCents: 1000 })
      const [a, b, c, d] = await Promise.all([makeUser(), makeUser(), makeUser(), makeUser({ wallet: 50 })])
      const arrived = await bookToday(free.id, a.id)
      const noShow = await bookToday(free.id, b.id)
      const untouchedFree = await bookToday(free.id, c.id)
      const untouchedPaid = await bookToday(paidB.id, d.id)
      const evening = jmAt(today, '22:00')
      expect((await markBooking(v.id, arrived.id, 'ARRIVED', evening)).status).toBe('COMPLETED')
      expect((await markBooking(v.id, noShow.id, 'NO_SHOW', evening)).status).toBe('NO_SHOW')
      // After midnight it's too late to mark.
      const after = new Date(jmAt(addJmDays(today, 1), '00:00').getTime() + 60_000)
      await expect(markBooking(v.id, untouchedFree.id, 'NO_SHOW', after)).rejects.toMatchObject({ code: 'TOO_LATE' })
      await runBookingJobs(after)
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: untouchedFree.id } })).status).toBe('UNCONFIRMED')
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: untouchedPaid.id } })).status).toBe('COMPLETED')
    })
  })

  it("2 no-shows in 90 days require a deposit for free bookings.", async () => {
    const v = await makeVendor()
    const free = await makeBookable(v.id, { times: ['00:01'] })
    const u = await makeUser()
    expect((await priceFor(free, 2, u.id)).payment).toBe('FREE')
    for (let i = 0; i < 2; i++) {
      const vv = await makeVendor()
      const bb = await makeBookable(vv.id, { times: ['00:01'] })
      const made = await bookToday(bb.id, u.id)
      await markBooking(vv.id, made.id, 'NO_SHOW', jmAt(jmDay(), '22:00'))
    }
    const p = await priceFor(free, 2, u.id)
    expect(p).toMatchObject({ payment: 'DEPOSIT', depositForNoShows: true, dueNowCents: 2000 })
    // Booking now needs the deposit (and payments switched on).
    await expect(book(u.id, { bookableId: free.id, day: addJmDays(jmDay(), 5), time: '00:01', partySize: 2 })).rejects.toMatchObject({ code: 'COMING_SOON' })
  })
})
