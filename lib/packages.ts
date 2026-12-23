// lib/packages.ts — booking a smart package (they replace Plan My Day).
//
// A package is a few nearby stops (lib/experience-generator.ts). Each stop
// that can be booked on ETA becomes its own booking through the Spec 3
// engine, at its own price, rule and confirm mode, so each vendor is paid
// their own part (Spec 1); on-request stops charge nothing until the vendor
// accepts. Walk-in stops and photo spots are on the plan to pay there with
// Scan & Pay. Booked together: if one stop can't be booked, the ones already
// made are cancelled with a full refund and nothing is kept. The package
// sits on the trip's plan as one group (Spec 4).
import type { Booking, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { availability, book, BookingError, cancelBooking, priceFor, tripCovering } from '@/lib/booking'
import type { CityCode } from '@/lib/regions'

export interface PackageStopInput {
  type: 'vendor' | 'photospot'
  id: string
  /** When the package gets there, HH:MM Jamaica time. */
  time: string
}

export interface PackageInput {
  title: string
  city: CityCode
  day: string
  partySize: number
  stops: PackageStopInput[]
  crewUserIds?: string[]
  requestKey?: string | null
}

export interface QuotedStop {
  type: 'vendor' | 'photospot'
  id: string
  name: string
  time: string
  /** Bookable on ETA: what, when, the price for the party and what's paid now. */
  booking: null | { bookableId: string; name: string; time: string; priceCents: number; dueNowCents: number; payment: string; confirmMode: string; rule: string }
  /** No bookable times: walk in, pay there. */
  walkIn: boolean
}

const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0) }

/** The bookable a business offers for a package stop: tables first, then experiences. */
async function bookableFor(vendorId: string) {
  const all = await prisma.bookable.findMany({ where: { vendorId, active: true, kind: { in: ['TABLE', 'EXPERIENCE'] } }, orderBy: { createdAt: 'asc' } })
  return all.find(b => b.kind === 'TABLE') ?? all[0] ?? null
}

/**
 * Prices a package for the party on the day: every bookable stop at its
 * real price and the nearest free time at or after the package gets there
 * (up to 45 minutes later). Each business appears once.
 */
export async function quotePackage(userId: string | null, input: Pick<PackageInput, 'day' | 'partySize' | 'stops'>, now = new Date()) {
  const seen = new Set<string>()
  const stops: QuotedStop[] = []
  for (const s of input.stops) {
    if (seen.has(`${s.type}:${s.id}`)) throw new BookingError('A place appears once per package', 'DUPLICATE_STOP', 400)
    seen.add(`${s.type}:${s.id}`)
    if (s.type === 'photospot') {
      const p = await prisma.photoSpot.findUnique({ where: { id: s.id }, select: { name: true } })
      if (!p) throw new BookingError('A stop in this package is gone', 'STOP_GONE', 404)
      stops.push({ type: 'photospot', id: s.id, name: p.name, time: s.time, booking: null, walkIn: true })
      continue
    }
    const v = await prisma.vendor.findUnique({ where: { id: s.id }, select: { name: true, labels: true, state: true } })
    if (!v || v.state !== 'LIVE') throw new BookingError('A stop in this package isn’t on ETA right now', 'STOP_GONE', 404)
    if (!v.labels.length) throw new BookingError(`${v.name} can’t be in a package`, 'NO_LABELS', 400)
    const b = await bookableFor(s.id)
    if (!b) { stops.push({ type: 'vendor', id: s.id, name: v.name, time: s.time, booking: null, walkIn: true }); continue }
    const free = await availability(b.id, input.day, input.partySize, now)
    const want = toMin(s.time)
    const slot = free.filter(f => f.available && toMin(f.time) >= want - 15 && toMin(f.time) <= want + 45).sort((a, c) => Math.abs(toMin(a.time) - want) - Math.abs(toMin(c.time) - want))[0]
    if (!slot) throw new BookingError(`${v.name} has no time free then for ${input.partySize}`, 'STOP_FULL', 409, { stopId: s.id })
    const price = await priceFor(b, input.partySize, userId ?? undefined)
    stops.push({ type: 'vendor', id: s.id, name: v.name, time: slot.time, walkIn: false, booking: { bookableId: b.id, name: b.name, time: slot.time, priceCents: price.priceCents, dueNowCents: price.dueNowCents, payment: price.payment, confirmMode: b.confirmMode, rule: b.rule } })
  }
  const booked = stops.filter(s => s.booking)
  return {
    stops,
    priceCents: booked.reduce((n, s) => n + s.booking!.priceCents, 0),
    dueNowCents: booked.reduce((n, s) => n + (s.booking!.confirmMode === 'INSTANT' ? s.booking!.dueNowCents : 0), 0),
    onRequest: booked.filter(s => s.booking!.confirmMode === 'REQUEST').length,
    walkIns: stops.filter(s => s.walkIn).length,
  }
}

/**
 * Books the package: one booking per bookable stop, grouped. All or
 * nothing: a stop that fails cancels the ones already made (full refund).
 */
export async function bookPackage(userId: string, input: PackageInput, now = new Date()) {
  if (input.requestKey) {
    const dup = await prisma.tripPackage.findFirst({ where: { userId, stops: { path: ['requestKey'], equals: input.requestKey } } }).catch(() => null)
    if (dup) return { package: dup, bookings: await prisma.booking.findMany({ where: { packageId: dup.id } }) }
  }
  const quote = await quotePackage(userId, input, now)
  const pkg = await prisma.tripPackage.create({
    data: {
      userId, title: input.title, city: input.city, day: input.day, partySize: input.partySize,
      tripId: await tripCovering(userId, input.day),
      stops: { requestKey: input.requestKey ?? null, list: quote.stops.map(s => ({ type: s.type, id: s.id, name: s.name, time: s.time, walkIn: s.walkIn })) } as unknown as Prisma.InputJsonValue,
    },
  })
  const made: Booking[] = []
  try {
    for (const s of quote.stops) {
      if (!s.booking) continue
      const b = await book(userId, { bookableId: s.booking.bookableId, day: input.day, time: s.booking.time, partySize: input.partySize, crewUserIds: input.crewUserIds, allowOverlap: true, packageId: pkg.id }, now)
      made.push(b)
    }
  } catch (err) {
    // All or nothing: undo what was booked, in full.
    for (const b of made) await cancelBooking(b.id, 'ETA', {}, now).catch(() => {})
    await prisma.booking.updateMany({ where: { packageId: pkg.id }, data: { packageId: null } })
    await prisma.tripPackage.delete({ where: { id: pkg.id } })
    throw err
  }
  const list = (pkg.stops as unknown as { list: Array<Record<string, unknown>> }).list
  const withIds = list.map(s => ({ ...s, bookingId: made.find(b => quote.stops.find(q => q.id === s.id)?.booking?.bookableId === b.bookableId)?.id ?? null }))
  const saved = await prisma.tripPackage.update({ where: { id: pkg.id }, data: { stops: { requestKey: input.requestKey ?? null, list: withIds } as unknown as Prisma.InputJsonValue } })
  return { package: saved, bookings: made }
}

/** The stops of a package as stored. */
export function packageStops(p: { stops: unknown }): Array<{ type: string; id: string; name: string; time: string; walkIn: boolean; bookingId?: string | null }> {
  const s = p.stops as { list?: unknown[] } | null
  return Array.isArray(s?.list) ? (s!.list as Array<{ type: string; id: string; name: string; time: string; walkIn: boolean; bookingId?: string | null }>) : []
}
