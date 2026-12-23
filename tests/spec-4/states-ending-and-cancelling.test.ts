// Spec 4 · States, ending and cancelling — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book } from '@/lib/booking'
import { activateTrip, cancelTrip, changeTrip, createTrip, endTrip, endTripEarly, joinTrip, runTripJobs } from '@/lib/trip'
import { tripsFor } from '@/lib/travel-trips'
import { stageFor } from '@/lib/stage'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { makeBookable, makeUser, makeVendor, withPaymentsLive } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)
const state = async (id: string) => (await prisma.trip.findUniqueOrThrow({ where: { id } })).state
const cardRefunds = (userId: string) => prisma.transaction.count({ where: { userId, type: 'REFUND', rail: 'card' } })

describe("Spec 4 · States, ending and cancelling", () => {
  it("Upcoming becomes Active only after a tap; Active becomes Ended at 11:59 pm Jamaica time on the last day or on End trip early.", async () => {
    const u = await makeUser()
    const t = await createTrip(u.id, { city: 'NEGRIL', start: day(0), end: day(2) })
    // Nothing switches by itself on the first day.
    await runTripJobs(jmAt(day(0), '15:00'))
    expect(await state(t.id)).toBe('UPCOMING')
    // Not before the first day.
    const later = await createTrip(u.id, { city: 'KINGSTON', start: day(10), end: day(12) })
    await expect(activateTrip(u.id, later.id)).rejects.toMatchObject({ code: 'TOO_EARLY' })
    // The tap.
    await activateTrip(u.id, t.id)
    expect(await state(t.id)).toBe('ACTIVE')
    await runTripJobs(jmAt(day(2), '23:58'))
    expect(await state(t.id)).toBe('ACTIVE')
    await runTripJobs(jmAt(day(2), '23:59'))
    expect(await state(t.id)).toBe('ENDED')
    // End trip early.
    const v = await makeUser()
    const t2 = await createTrip(v.id, { city: 'NEGRIL', start: day(0), end: day(5) })
    await activateTrip(v.id, t2.id)
    await endTripEarly(v.id, t2.id)
    expect(await state(t2.id)).toBe('ENDED')
    // Ended is final.
    await expect(activateTrip(v.id, t2.id)).rejects.toMatchObject({ code: 'TRIP_OVER' })
  })

  it("Ending refunds each person's wallet leftover once, unless they chose Keep my balance.", async () => {
    const a = await makeUser({ wallet: 30 })
    const b = await makeUser({ wallet: 20 })
    await prisma.user.update({ where: { id: b.id }, data: { keepWalletBalance: true } })
    const t = await createTrip(a.id, { city: 'NEGRIL', start: day(0), end: day(1) })
    await joinTrip(b.id, t.linkCode!)
    await activateTrip(a.id, t.id)
    const [r1, r2] = await Promise.all([endTrip(t.id), endTrip(t.id)])
    expect([r1.ended, r2.ended].filter(Boolean)).toHaveLength(1)
    await runTripJobs(jmAt(day(2), '12:00'))
    expect(await cardRefunds(a.id)).toBe(1)
    expect((await prisma.transaction.findFirstOrThrow({ where: { userId: a.id, type: 'REFUND', rail: 'card' } })).amount).toBe(30)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: a.id } })).walletBalance).toBe(0)
    expect(await cardRefunds(b.id)).toBe(0)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: b.id } })).walletBalance).toBe(20)
  })

  it("Shortening a trip shows each affected booking's refund before confirming, and applies it exactly.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const flex = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 8000, perPerson: false, rule: 'FLEXIBLE' })
      const strict = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 5000, perPerson: false, rule: 'STRICT' })
      const u = await makeUser({ wallet: 300 })
      const t = await createTrip(u.id, { city: 'NEGRIL', start: day(3), end: day(9) })
      const keep = await book(u.id, { bookableId: flex.id, day: day(4), time: '12:00', partySize: 1 })
      const dropFlex = await book(u.id, { bookableId: flex.id, day: day(8), time: '12:00', partySize: 1 })
      const dropStrict = await book(u.id, { bookableId: strict.id, day: day(9), time: '12:00', partySize: 1 })
      const r = await changeTrip(u.id, t.id, { end: day(6) })
      expect('needsConfirm' in r && r.needsConfirm).toBe(true)
      const p = (r as { preview: { outside: Array<{ bookingId: string; refundCents: number }>; totalRefundCents: number } }).preview
      expect(p.outside.map(o => [o.bookingId, o.refundCents]).sort()).toEqual([[dropFlex.id, 8000], [dropStrict.id, 2500]].sort())
      expect(p.totalRefundCents).toBe(10500)
      // Nothing changed yet.
      expect((await prisma.trip.findUniqueOrThrow({ where: { id: t.id } })).endDay).toBe(day(9))
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: dropFlex.id } })).status).toBe('CONFIRMED')
      const before = (await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance
      await changeTrip(u.id, t.id, { end: day(6) }, { confirm: true })
      expect((await prisma.trip.findUniqueOrThrow({ where: { id: t.id } })).endDay).toBe(day(6))
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: dropFlex.id } })).status).toBe('CANCELLED')
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: dropStrict.id } })).status).toBe('CANCELLED')
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: keep.id } })).status).toBe('CONFIRMED')
      expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(before + 105)
      // Two changes at once: the first wins, the second is told to look again.
      await expect(changeTrip(u.id, t.id, { end: day(7) }, { basedOn: { start: day(3), end: day(9) } })).rejects.toMatchObject({ code: 'CHANGED' })
    })
  })

  it("Cancelling cancels every booking under its own rule and refunds every wallet, once each, even if tapped twice.", async () => {
    await withPaymentsLive(async () => {
      const v = await makeVendor()
      const flex = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 4000, perPerson: false, rule: 'FLEXIBLE' })
      const std = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 6000, perPerson: false, rule: 'STANDARD' })
      const org = await makeUser({ wallet: 100 })
      const crew = await makeUser({ wallet: 100 })
      const t = await createTrip(org.id, { city: 'NEGRIL', start: day(1), end: day(4) })
      await joinTrip(crew.id, t.linkCode!)
      await book(org.id, { bookableId: flex.id, day: day(3), time: '19:30', partySize: 1 })
      await book(crew.id, { bookableId: std.id, day: day(3), time: '19:00', partySize: 1 })
      // 30 hours before the 7 pm booking: Flexible gives all back, Standard half.
      const now = new Date(jmAt(day(3), '19:00').getTime() - 30 * 3600_000)
      const preview = await cancelTrip(org.id, t.id, {}, now)
      expect('preview' in preview && preview.preview?.byPerson).toEqual({ [org.id]: 4000, [crew.id]: 3000 })
      const [a, b] = await Promise.all([cancelTrip(org.id, t.id, { confirm: true }, now), cancelTrip(org.id, t.id, { confirm: true }, now)])
      expect([a, b].filter(r => 'cancelled' in r && r.cancelled)).toHaveLength(1)
      expect(await prisma.booking.count({ where: { tripId: t.id, status: 'CANCELLED' } })).toBe(2)
      // Each booking refunded once under its rule, then each wallet goes back to the card once.
      expect(await prisma.transaction.count({ where: { userId: org.id, type: 'REFUND', rail: 'ETA Wallet' } })).toBe(1)
      expect(await prisma.transaction.count({ where: { userId: crew.id, type: 'REFUND', rail: 'ETA Wallet' } })).toBe(1)
      expect((await prisma.transaction.findFirstOrThrow({ where: { userId: org.id, type: 'REFUND', rail: 'card' } })).amount).toBe(100)
      expect((await prisma.transaction.findFirstOrThrow({ where: { userId: crew.id, type: 'REFUND', rail: 'card' } })).amount).toBe(70)
      expect(await cardRefunds(org.id)).toBe(1)
      expect(await cardRefunds(crew.id)).toBe(1)
      expect(await state(t.id)).toBe('CANCELLED')
      // A crew member can't cancel the trip.
      const t2 = await createTrip(org.id, { city: 'NEGRIL', start: day(20), end: day(22) })
      await joinTrip(crew.id, t2.linkCode!)
      await expect(cancelTrip(crew.id, t2.id, { confirm: true })).rejects.toMatchObject({ code: 'ORGANISER_ONLY' })
    })
  })

  it("Home shows the right stage for each trip state.", async () => {
    const base = { signedIn: true, travelerType: 'VISITOR' as const, position: null, regionCity: 'NEGRIL' as const, cruise: null, dismissed: {} }
    const stageOf = async (userId: string) => stageFor({ ...base, trips: await tripsFor(userId) }).stage
    const u = await makeUser()
    const t = await createTrip(u.id, { city: 'NEGRIL', start: day(0), end: day(3) })
    expect(await stageOf(u.id)).toBe('countdown')
    await activateTrip(u.id, t.id)
    expect(await stageOf(u.id)).toBe('trip')
    await endTrip(t.id)
    expect(await stageOf(u.id)).toBe('between')
    const v = await makeUser()
    const c = await createTrip(v.id, { city: 'NEGRIL', start: day(5), end: day(6) })
    await cancelTrip(v.id, c.id, { confirm: true })
    expect(await stageOf(v.id)).toBe('browsing')
  })
})
