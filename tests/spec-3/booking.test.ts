// Spec 3 · Booking — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { availability, book, BookingError } from '@/lib/booking'
import { createTrip, plan } from '@/lib/trip'
import { yourDay } from '@/lib/home'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { makeBookable, makeUser, makeVendor, withPaymentsLive } from '../helpers'

const day = (n = 10) => addJmDays(jmDay(), n)

async function codeOf(p: Promise<unknown>) {
  try { await p; return 'OK' } catch (e) { return e instanceof BookingError ? e.code : String(e) }
}

describe("Spec 3 · Booking", () => {
  it("Only times with free places are offered; full times are greyed out.", async () => {
    const v = await makeVendor()
    const b = await makeBookable(v.id, { places: 2, times: ['12:00', '19:00'] })
    const u = await makeUser()
    await book(u.id, { bookableId: b.id, day: day(), time: '19:00', partySize: 2 })
    const slots = await availability(b.id, day(), 2)
    expect(slots.find(s => s.time === '12:00')).toMatchObject({ available: true, free: 2 })
    expect(slots.find(s => s.time === '19:00')).toMatchObject({ available: false, free: 0 })
    // A full time can't be booked either.
    expect(await codeOf(book((await makeUser()).id, { bookableId: b.id, day: day(), time: '19:00', partySize: 1 }))).toBe('JUST_TAKEN')
    // Too soon (inside the 2-hour minimum) is greyed out too.
    const soon = await availability(b.id, day(), 1, new Date(jmAt(day(), '11:00')))
    expect(soon.find(s => s.time === '12:00')?.available).toBe(false)
  })

  it("10 people booking the last place at once: exactly one booking, nothing charged to the others.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const b = await makeBookable(v.id, { places: 1, payment: 'PAY_NOW', priceCents: 2000 })
      const people = await Promise.all(Array.from({ length: 10 }, () => makeUser({ wallet: 100 })))
      const results = await Promise.all(people.map(p => codeOf(book(p.id, { bookableId: b.id, day: day(), time: '19:00', partySize: 1 }))))
      expect(results.filter(r => r === 'OK')).toHaveLength(1)
      expect(results.filter(r => r === 'JUST_TAKEN')).toHaveLength(9)
      expect(await prisma.booking.count({ where: { bookableId: b.id } })).toBe(1)
      const wallets = await prisma.user.findMany({ where: { id: { in: people.map(p => p.id) } }, select: { walletBalance: true } })
      expect(wallets.filter(w => w.walletBalance === 80)).toHaveLength(1)
      expect(wallets.filter(w => w.walletBalance === 100)).toHaveLength(9)
      expect(await prisma.transaction.count({ where: { userId: { in: people.map(p => p.id) }, type: 'PAYMENT' } })).toBe(1)
    })
  })

  it("Pay-now and deposit bookings take exactly the right amount from the wallet; pay-at-the-place takes nothing.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const u = await makeUser({ wallet: 200 })
      const payNow = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 2550 })
      const deposit = await makeBookable(v.id, { payment: 'DEPOSIT', priceCents: 16000, perPerson: false, depositBps: 2500 })
      const atPlace = await makeBookable(v.id, { payment: 'AT_PLACE', priceCents: 8000, perPerson: false })
      const a = await book(u.id, { bookableId: payNow.id, day: day(), time: '12:00', partySize: 2 })
      expect(a.paidCents).toBe(5100)
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(149)
      const d = await book(u.id, { bookableId: deposit.id, day: day(11), time: '12:00', partySize: 2 })
      expect(d).toMatchObject({ paidCents: 4000, depositCents: 4000, priceCents: 16000 })
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(109)
      const p = await book(u.id, { bookableId: atPlace.id, day: day(12), time: '12:00', partySize: 2 })
      expect(p).toMatchObject({ paidCents: 0, priceCents: 8000, payment: 'AT_PLACE' })
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(109)
    })
  })

  it("A failed top-up makes no booking and holds no place.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const b = await makeBookable(v.id, { places: 1, payment: 'PAY_NOW', priceCents: 5000 })
      const u = await makeUser({ wallet: 10 })
      expect(await codeOf(book(u.id, { bookableId: b.id, day: day(), time: '19:00', partySize: 1 }))).toBe('WALLET_SHORT')
      expect(await prisma.booking.count({ where: { bookableId: b.id } })).toBe(0)
      expect((await availability(b.id, day(), 1)).find(s => s.time === '19:00')).toMatchObject({ available: true, free: 1 })
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBe(10)
    })
  })

  it("Overlapping bookings for the same customer are warned about.", async () => {
    const v = await makeVendor()
    const a = await makeBookable(v.id)
    const b = await makeBookable(v.id)
    const u = await makeUser()
    await book(u.id, { bookableId: a.id, day: day(), time: '19:00', partySize: 2 })
    let err: BookingError | null = null
    try { await book(u.id, { bookableId: b.id, day: day(), time: '19:30', partySize: 2 }) } catch (e) { err = e as BookingError }
    expect(err?.code).toBe('OVERLAP')
    expect((err?.extra.overlaps as unknown[]).length).toBe(1)
    // They choose: book it anyway.
    expect((await book(u.id, { bookableId: b.id, day: day(), time: '19:30', partySize: 2, allowOverlap: true })).status).toBe('CONFIRMED')
  })

  it("Every booking appears in the right trip day and on Your Day with its code and QR.", async () => {
    const v = await makeVendor()
    const b = await makeBookable(v.id)
    const u = await makeUser()
    const trip = await createTrip(u.id, { city: 'NEGRIL', start: day(9), end: day(12) })
    const made = await book(u.id, { bookableId: b.id, day: day(10), time: '19:00', partySize: 2 })
    expect(made.tripId).toBe(trip.id)
    expect(made.code).toMatch(/^[A-Z]{6}$/)
    const p = await plan(u.id, trip.id)
    const onDay = p.days.find(d => d.day === day(10))!.booked.find(i => i.id === made.id)!
    expect(onDay).toMatchObject({ code: made.code, qr: `ETA-BK:${made.code}`, time: '19:00' })
    expect(p.days.filter(d => d.day !== day(10)).flatMap(d => d.booked)).toHaveLength(0)
    const yd = await yourDay(u.id, jmAt(day(10), '09:00'))
    expect(yd.items.find(i => i.id === made.id)).toMatchObject({ code: made.code, qr: `ETA-BK:${made.code}` })
  })
})
