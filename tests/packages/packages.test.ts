// Smart packages (they replace Plan My Day). Not a spec checklist of their
// own: these check the rules other specs set for them — labels drive them
// (Spec 7), one booking per stop through the booking system (Spec 3), each
// vendor paid their own part when booking (Spec 1), one group on the plan (Spec 4).
import { describe, expect, it, vi } from 'vitest'

// No calls out to the public routing server from tests: travel times fall back to estimates.
vi.hoisted(() => {
  process.env.OSRM_DRIVING_URL = 'http://127.0.0.1:9/route'
  process.env.OSRM_FOOT_URL = 'http://127.0.0.1:9/route'
})

import { prisma } from '@/lib/prisma'
import { generateBundles } from '@/lib/experience-generator'
import { bookPackage, quotePackage } from '@/lib/packages'
import { createTrip, plan } from '@/lib/trip'
import { addJmDays, jmDay } from '@/lib/jm-time'
import { makeBookable, makeUser, uid, withPaymentsLive } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)

async function place(o: { labels: string[]; bestTimes?: string[]; city?: 'LUCEA' | 'NEGRIL'; category?: string; lat?: number }) {
  return prisma.vendor.create({
    data: {
      name: `Package place ${uid()}`, category: (o.category ?? 'FOOD') as never, city: o.city ?? 'LUCEA', description: 'A place', neighborhood: 'Town',
      lat: o.lat ?? 18.45, lng: -78.17, priceRange: '$$', state: 'LIVE', labels: o.labels, bestTimes: o.bestTimes ?? [],
    },
  })
}

describe('Smart packages', () => {
  it('Only businesses with labels go into packages; each appears once; best times of day are kept.', async () => {
    const multi = await place({ labels: ['street_food', 'nightlife'] })
    await place({ labels: ['sit_down'], lat: 18.451 })
    await place({ labels: ['craft'], category: 'OTHER', lat: 18.452 })
    await place({ labels: ['beach'], category: 'BEACH', lat: 18.453 })
    const noLabels = await place({ labels: [], lat: 18.4505 })
    const lateOnly = await place({ labels: ['street_food'], bestTimes: ['late'], lat: 18.4502 })
    const seenIds = new Set<string>()
    for (let i = 0; i < 6; i++) {
      const bundles = await generateBundles({ moods: [], time: 'half', crewSize: 2, city: 'LUCEA' })
      for (const b of bundles) {
        const ids = b.stops.filter(s => s.type === 'vendor').map(s => s.id)
        expect(new Set(ids).size).toBe(ids.length) // once per package
        expect(ids).not.toContain(noLabels.id)
        expect(ids).not.toContain(lateOnly.id) // a half day runs 10 am to 3 pm
        for (const s of b.stops) { expect(s.time).toMatch(/^\d{2}:\d{2}$/); seenIds.add(s.id) }
        for (const s of b.stops.filter(x => x.type === 'vendor')) expect(s.labels.length).toBeGreaterThan(0)
      }
    }
    expect(seenIds.size).toBeGreaterThan(0)
    expect(Array.from(seenIds).every(id => id !== noLabels.id)).toBe(true)
    void multi
    await expect(quotePackage(null, { day: day(3), partySize: 2, stops: [{ type: 'vendor', id: noLabels.id, time: '12:00' }] })).rejects.toMatchObject({ code: 'NO_LABELS' })
    await expect(quotePackage(null, { day: day(3), partySize: 2, stops: [{ type: 'vendor', id: multi.id, time: '12:00' }, { type: 'vendor', id: multi.id, time: '19:00' }] })).rejects.toMatchObject({ code: 'DUPLICATE_STOP' })
  })

  it('Booking a package makes one booking per bookable stop, each vendor paid their part, and it sits on the plan as one group.', async () => {
    const lunch = await place({ labels: ['sit_down'] })
    const boat = await place({ labels: ['activity'], category: 'ACTIVITY' })
    const market = await place({ labels: ['craft'], category: 'OTHER' })
    const table = await makeBookable(lunch.id, { kind: 'TABLE', countBy: 'TABLES', tableSize: 4, places: 5, payment: 'PAY_NOW', priceCents: 2000, perPerson: true })
    const trip = await makeBookable(boat.id, { kind: 'EXPERIENCE', confirmMode: 'REQUEST', payment: 'PAY_NOW', priceCents: 5000, perPerson: false })
    const u = await makeUser({ wallet: 200 })
    const t = await createTrip(u.id, { city: 'LUCEA', start: day(2), end: day(5) })
    const input = { title: 'Lucea day', city: 'LUCEA' as const, day: day(3), partySize: 2, stops: [
      { type: 'vendor' as const, id: lunch.id, time: '12:00' }, { type: 'vendor' as const, id: market.id, time: '14:00' }, { type: 'vendor' as const, id: boat.id, time: '19:00' },
    ] }
    const q = await quotePackage(u.id, input)
    expect(q).toMatchObject({ priceCents: 9000, dueNowCents: 4000, onRequest: 1, walkIns: 1 })
    const r = await withPaymentsLive(() => bookPackage(u.id, input))
    expect(r.bookings).toHaveLength(2)
    const byBookable = new Map(r.bookings.map(b => [b.bookableId, b]))
    expect(byBookable.get(table.id)).toMatchObject({ status: 'CONFIRMED', paidCents: 4000, packageId: r.package.id, tripId: t.id })
    expect(byBookable.get(trip.id)).toMatchObject({ status: 'REQUESTED', paidCents: 0, packageId: r.package.id }) // nothing until the vendor accepts
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(160, 10)
    const pay = await prisma.transaction.findMany({ where: { userId: u.id, type: 'PAYMENT' } })
    expect(pay.map(p => [p.vendorId, p.amount])).toEqual([[lunch.id, 40]])
    // One group on the trip's plan: lunch, the walk-in market, the boat.
    const p = await plan(u.id, t.id)
    const items = p.days.find(d => d.day === day(3))!.booked
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ type: 'package', title: 'Lucea day', priceCents: 9000 })
    expect(items[0].stops!.map(s => s.status)).toEqual(['CONFIRMED', 'WALK_IN', 'REQUESTED'])
  })

  it('A package is booked all or nothing: a stop that fails undoes the rest, with a full refund.', async () => {
    const a = await place({ labels: ['sit_down'] })
    const b = await place({ labels: ['activity'], category: 'ACTIVITY' })
    await makeBookable(a.id, { kind: 'TABLE', countBy: 'TABLES', tableSize: 4, places: 5, payment: 'PAY_NOW', priceCents: 3000, perPerson: true })
    await makeBookable(b.id, { kind: 'EXPERIENCE', payment: 'PAY_NOW', priceCents: 20000, perPerson: true })
    const u = await makeUser({ wallet: 100 })
    const input = { title: 'Too much', city: 'LUCEA' as const, day: day(4), partySize: 2, stops: [{ type: 'vendor' as const, id: a.id, time: '12:00' }, { type: 'vendor' as const, id: b.id, time: '19:00' }] }
    await expect(withPaymentsLive(() => bookPackage(u.id, input))).rejects.toMatchObject({ code: 'WALLET_SHORT' })
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(100, 10)
    expect(await prisma.tripPackage.count({ where: { userId: u.id } })).toBe(0)
    expect(await prisma.booking.count({ where: { userId: u.id, status: { in: ['CONFIRMED', 'REQUESTED'] } } })).toBe(0)
    // A full stop stops it before anything is booked.
    const full = await place({ labels: ['sit_down'] })
    await makeBookable(full.id, { kind: 'TABLE', countBy: 'TABLES', tableSize: 4, places: 0 })
    await expect(quotePackage(u.id, { day: day(4), partySize: 2, stops: [{ type: 'vendor', id: full.id, time: '12:00' }] })).rejects.toMatchObject({ code: 'STOP_FULL' })
  })
})
