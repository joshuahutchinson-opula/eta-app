// Spec 3 · Proof of payment — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book, bookingView, cancelBooking, checkBooking } from '@/lib/booking'
import { issuePayCode, payWithCode } from '@/lib/biz-pay'
import { offlineCheck, type TodayRow } from '@/lib/booking-offline'
import { GET as today } from '@/app/api/biz/[id]/today/route'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { addMember, call, makeBookable, makeUser, makeVendor, signIn, withPaymentsLive } from '../helpers'

async function bookToday(bookableId: string, userId: string, partySize = 1) {
  const d = jmDay()
  return book(userId, { bookableId, day: d, time: '00:01', partySize, allowOverlap: true }, new Date(jmAt(d, '00:01').getTime() - 3 * 3600_000))
}

describe("Spec 3 · Proof of payment", () => {
  it("Scanning a booking QR shows the vendor the true status from ETA (paid in full, deposit plus balance, or pay at the place) within 2 seconds.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const full = await makeBookable(v.id, { times: ['00:01'], payment: 'PAY_NOW', priceCents: 8000 })
      const dep = await makeBookable(v.id, { times: ['00:01'], payment: 'DEPOSIT', priceCents: 16000, perPerson: false, depositBps: 2500 })
      const atPlace = await makeBookable(v.id, { times: ['00:01'], payment: 'AT_PLACE', priceCents: 8000, perPerson: false })
      const u = await makeUser({ wallet: 500, name: 'Jordan Brown' })
      const a = await bookToday(full.id, u.id, 2)
      const b = await bookToday(dep.id, u.id, 2)
      const c = await bookToday(atPlace.id, u.id, 2)
      const t0 = Date.now()
      const ra = await checkBooking(v.id, { code: `ETA-BK:${a.code}` })
      expect(Date.now() - t0).toBeLessThan(2000)
      expect(ra).toMatchObject({ valid: true, status: 'PAID_IN_FULL', paidCents: 16000, dueCents: 0, name: 'Jordan + 1' })
      expect(await checkBooking(v.id, { code: `ETA-BK:${b.code}` })).toMatchObject({ valid: true, status: 'DEPOSIT', paidCents: 4000, dueCents: 12000 })
      expect(await checkBooking(v.id, { code: `ETA-BK:${c.code}` })).toMatchObject({ valid: true, status: 'PAY_AT_PLACE', paidCents: 0, dueCents: 8000 })
    })
  })

  it("A QR for a cancelled booking, another vendor or another day shows \"Not valid\" with the reason.", async () => {
    const v = await makeVendor()
    const other = await makeVendor()
    const b = await makeBookable(v.id, { times: ['00:01'] })
    const u = await makeUser()
    const cancelled = await bookToday(b.id, u.id)
    await cancelBooking(cancelled.id, 'GUEST', { userId: u.id })
    const r1 = await checkBooking(v.id, { code: `ETA-BK:${cancelled.code}` })
    expect(r1).toMatchObject({ valid: false, reason: 'CANCELLED' })
    expect((r1 as { message: string }).message).toMatch(/^Not valid: /)
    const mine = await bookToday(b.id, (await makeUser()).id)
    expect(await checkBooking(other.id, { code: `ETA-BK:${mine.code}` })).toMatchObject({ valid: false, reason: 'OTHER_VENDOR' })
    const later = await book(u.id, { bookableId: b.id, day: addJmDays(jmDay(), 3), time: '00:01', partySize: 1 })
    const r3 = await checkBooking(v.id, { code: `ETA-BK:${later.code}` })
    expect(r3).toMatchObject({ valid: false, reason: 'OTHER_DAY' })
    expect(await checkBooking(v.id, { code: 'ETA-BK:NOPE' })).toMatchObject({ valid: false, reason: 'NOT_FOUND' })
  })

  it("The booking code and tapping the name in Today give the same result as scanning.", async () => {
    const v = await makeVendor()
    const b = await makeBookable(v.id, { times: ['00:01'], payment: 'AT_PLACE', priceCents: 3000 })
    const made = await bookToday(b.id, (await makeUser({ name: 'Maya Lee' })).id, 3)
    const pick = (r: Awaited<ReturnType<typeof checkBooking>>) => r.valid ? { status: r.status, paid: r.paidCents, due: r.dueCents, name: r.name, id: r.bookingId } : r
    const scanned = pick(await checkBooking(v.id, { code: `ETA-BK:${made.code}` }))
    const typed = pick(await checkBooking(v.id, { code: made.code!.toLowerCase() }))
    const tapped = pick(await checkBooking(v.id, { bookingId: made.id }))
    expect(typed).toEqual(scanned)
    expect(tapped).toEqual(scanned)
    expect(scanned).toMatchObject({ status: 'PAY_AT_PLACE', due: 9000, name: 'Maya + 2' })
  })

  it("Scan & Pay for a booking already paid in full is stopped before any money moves.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const staff = await makeUser()
      await addMember(v.id, staff.id, 'STAFF')
      const b = await makeBookable(v.id, { times: ['00:01'], payment: 'PAY_NOW', priceCents: 16000, perPerson: false })
      const u = await makeUser({ wallet: 300 })
      await bookToday(b.id, u.id, 2)
      const before = (await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance
      const txs = await prisma.transaction.count({ where: { userId: u.id } })
      const { code } = await issuePayCode(v.id, staff.id)
      await expect(payWithCode({ userId: u.id, code, amount: 160 })).rejects.toMatchObject({ code: 'ALREADY_PAID', message: 'You’ve already paid US$160.00 for this booking.' })
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBe(before)
      expect(await prisma.transaction.count({ where: { userId: u.id } })).toBe(txs)
    })
  })

  it("Paying a balance updates both phones to Paid in full.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const staff = await makeUser()
      await addMember(v.id, staff.id, 'STAFF')
      const b = await makeBookable(v.id, { times: ['00:01'], payment: 'DEPOSIT', priceCents: 16000, perPerson: false, depositBps: 2500 })
      const u = await makeUser({ wallet: 300 })
      const made = await bookToday(b.id, u.id, 2)
      expect(bookingView(made).proof).toBe('DEPOSIT')
      const { code } = await issuePayCode(v.id, staff.id)
      await payWithCode({ userId: u.id, code, amount: 120 })
      // The guest's phone…
      const fresh = await prisma.booking.findUniqueOrThrow({ where: { id: made.id } })
      expect(bookingView(fresh)).toMatchObject({ proof: 'PAID_IN_FULL', dueCents: 0 })
      // …and the vendor's.
      expect(await checkBooking(v.id, { bookingId: made.id })).toMatchObject({ valid: true, status: 'PAID_IN_FULL', dueCents: 0 })
    })
  })

  it("With no signal, the vendor app shows the right status for today's bookings.", async () => {
    await withPaymentsLive(async () => {
      const owner = await makeUser()
      const v = await makeVendor()
      await addMember(v.id, owner.id, 'OWNER')
      const dep = await makeBookable(v.id, { times: ['00:01'], payment: 'DEPOSIT', priceCents: 10000, perPerson: false, depositBps: 2000 })
      const free = await makeBookable(v.id, { times: ['00:01'] })
      const a = await bookToday(dep.id, (await makeUser({ wallet: 100 })).id, 2)
      const b = await bookToday(free.id, (await makeUser()).id)
      // What the phone keeps: today's list from the Today screen (cached offline by biz-sw.js).
      const res = await call(today, { token: await signIn(owner), params: { id: v.id } })
      const rows = res.json.bookings as TodayRow[]
      expect(offlineCheck(rows, { code: `ETA-BK:${a.code}` })).toMatchObject({ valid: true, status: 'DEPOSIT', dueCents: 8000 })
      expect(offlineCheck(rows, { bookingId: b.id })).toMatchObject({ valid: true, status: 'FREE' })
      expect(offlineCheck(rows, { code: 'ZZZZZZ' })).toMatchObject({ valid: false })
      // The same answer as online.
      const online = await checkBooking(v.id, { code: a.code! })
      expect(online).toMatchObject({ status: 'DEPOSIT', dueCents: 8000 })
    })
  })
})
