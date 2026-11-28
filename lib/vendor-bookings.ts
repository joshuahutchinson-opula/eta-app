// lib/vendor-bookings.ts — the vendor's side of bookings and reservations:
// whose booking it is, telling the vendor's owner about new ones (inbox,
// push, and email when configured), the vendor-app status changes, and
// auto-completing a booking when the guest scans that vendor's QR card on
// the booked day.
//
// A booking belongs to its vendor (Booking.vendorId) or, for an experience,
// to the vendor at its first stop — the same rule PUT /api/bookings/[id] uses.
import type { BookingStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { notifyUser } from '@/lib/notify'
import { vendorNewBookingEmail } from '@/lib/email'
import { onBookingCompleted } from '@/lib/booking-events'
import { formatMoney } from '@/lib/money'

const TZ = 'America/Jamaica'

const when = (d: Date) => d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: TZ })
const dayKey = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: TZ })

/** The vendor a booking belongs to. */
export function bookingVendorId(b: { vendorId: string | null; experience?: { stops: Array<{ vendorId: string | null }> } | null }): string | null {
  return b.vendorId ?? b.experience?.stops.find(s => s.vendorId)?.vendorId ?? null
}

const FIRST_STOP = { stops: { where: { vendorId: { not: null } }, orderBy: { order: 'asc' as const }, take: 1, select: { vendorId: true } } }

async function ownerOf(vendorId: string) {
  return prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true, ownerId: true, owner: { select: { email: true, deletedAt: true } } } })
}

/** A new booking: the vendor's owner hears about it. Never throws. */
export async function notifyVendorOfBooking(bookingId: string): Promise<void> {
  try {
    const b = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { user: { select: { name: true } }, experience: { select: { name: true, ...FIRST_STOP } }, transferService: { select: { airport: true } } }
    })
    if (!b) return
    const vendorId = bookingVendorId(b)
    if (!vendorId) return
    const vendor = await ownerOf(vendorId)
    if (!vendor?.ownerId || !vendor.owner || vendor.owner.deletedAt) return
    const title = b.experience?.name ?? (b.transferServiceId ? `Ride ${b.pickup ?? ''} → ${b.dropoff ?? ''}`.trim() : vendor.name)
    const line = `${when(b.date)} · ${b.partySize} ${b.partySize === 1 ? 'person' : 'people'} · ${b.user.name}`
    await notifyUser(vendor.ownerId, 'bookings', `vendor-booking:${b.id}`, { title: `New booking: ${title}`, body: line, url: '/' }, {
      whatsapp: false,
      email: vendorNewBookingEmail(vendor.owner.email, { vendorName: vendor.name, kind: 'booking', title, when: when(b.date), partySize: b.partySize, guest: b.user.name, total: b.totalPrice > 0 ? formatMoney(b.totalPrice, 'USD') : null, note: null, priority: b.priority })
    })
  } catch (error) {
    console.error('Vendor booking notification failed:', error)
  }
}

/** A new reservation request: the vendor's owner hears about it. Never throws. */
export async function notifyVendorOfReservation(reservationId: string): Promise<void> {
  try {
    const r = await prisma.reservationRequest.findUnique({ where: { id: reservationId }, include: { user: { select: { name: true } } } })
    if (!r) return
    const vendor = await ownerOf(r.vendorId)
    if (!vendor?.ownerId || !vendor.owner || vendor.owner.deletedAt) return
    const line = `${when(r.date)} · ${r.partySize} ${r.partySize === 1 ? 'person' : 'people'} · ${r.user.name}${r.note ? ` · “${r.note}”` : ''}`
    await notifyUser(vendor.ownerId, 'bookings', `vendor-reservation:${r.id}`, { title: `Reservation request at ${vendor.name}`, body: line, url: '/' }, {
      whatsapp: false,
      email: vendorNewBookingEmail(vendor.owner.email, { vendorName: vendor.name, kind: 'reservation', title: vendor.name, when: when(r.date), partySize: r.partySize, guest: r.user.name, total: null, note: r.note, priority: false })
    })
  } catch (error) {
    console.error('Vendor reservation notification failed:', error)
  }
}

/** A vendor's bookings (theirs directly, or experiences they run), newest date first. */
export async function bookingsForVendor(vendorId: string, opts: { status?: BookingStatus; from?: Date; to?: Date; take?: number } = {}) {
  const rows = await prisma.booking.findMany({
    where: {
      ...(opts.status ? { status: opts.status } : {}),
      ...(opts.from || opts.to ? { date: { ...(opts.from ? { gte: opts.from } : {}), ...(opts.to ? { lte: opts.to } : {}) } } : {}),
      OR: [{ vendorId }, { vendorId: null, experience: { stops: { some: { vendorId } } } }]
    },
    orderBy: { date: 'asc' },
    take: Math.min(opts.take ?? 200, 500),
    include: {
      user: { select: { id: true, name: true, avatarUrl: true } },
      experience: { select: { id: true, name: true, ...FIRST_STOP } },
      transferService: { select: { id: true, airport: true, vehicle: true } },
      transactions: { select: { id: true, amount: true, status: true, rail: true } }
    }
  })
  return rows
    .filter(b => bookingVendorId(b) === vendorId)
    .map(({ experience, ...b }) => ({ ...b, experience: experience ? { id: experience.id, name: experience.name } : null, paid: b.transactions.some(t => t.status === 'COMPLETED' && t.amount > 0) }))
}

export class VendorBookingError extends Error {
  constructor(message: string, public status = 409) { super(message) }
}

const MOVES: Record<'confirm' | 'decline' | 'complete', { from: BookingStatus[]; to: BookingStatus }> = {
  confirm: { from: ['PENDING'], to: 'CONFIRMED' },
  decline: { from: ['PENDING', 'CONFIRMED'], to: 'CANCELLED' },
  complete: { from: ['PENDING', 'CONFIRMED'], to: 'COMPLETED' }
}

/** Confirm, decline or complete one of the vendor's bookings; the guest is told. */
export async function moveBooking(vendorId: string, bookingId: string, action: keyof typeof MOVES, note?: string | null) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { experience: { select: { name: true, ...FIRST_STOP } }, vendor: { select: { name: true } } } })
  if (!b || bookingVendorId(b) !== vendorId) throw new VendorBookingError('Not found', 404)
  const move = MOVES[action]
  if (b.status === move.to) return b
  if (!move.from.includes(b.status)) throw new VendorBookingError('That booking is already finished')
  // Conditional update, so a double tap (or a QR scan racing it) can't apply twice.
  const changed = await prisma.booking.updateMany({
    where: { id: b.id, status: { in: move.from } },
    data: { status: move.to, ...(move.to === 'CANCELLED' ? { cancelledAt: new Date() } : {}) }
  })
  if (changed.count === 0) throw new VendorBookingError('That booking is already finished')
  if (move.to === 'COMPLETED') await onBookingCompleted(b.id)
  const title = b.experience?.name ?? b.vendor?.name ?? 'Your booking'
  const msg = action === 'confirm' ? { title: `Confirmed: ${title}`, body: when(b.date) }
    : action === 'decline' ? { title: `${title} can’t take your booking`, body: `${when(b.date)}${note ? ` · “${note}”` : ''}` }
    : { title: `Thanks for visiting ${title}`, body: b.pointsEarned > 0 ? `+${b.pointsEarned} points added` : when(b.date) }
  await notifyUser(b.userId, 'bookings', `booking:${b.id}:${move.to.toLowerCase()}`, { ...msg, url: '/bookings' }).catch(() => {})
  return prisma.booking.findUnique({ where: { id: b.id } })
}

/**
 * The guest scanned this vendor's QR card: a booking of theirs with this
 * vendor for today (Jamaica time) that isn't finished yet is completed, and
 * its points are paid. Returns the completed booking ids. Never throws.
 */
export async function completeBookingsOnScan(userId: string, vendorId: string, now = new Date()): Promise<string[]> {
  try {
    const today = dayKey(now)
    const from = new Date(now.getTime() - 36 * 3600000)
    const to = new Date(now.getTime() + 36 * 3600000)
    const candidates = await prisma.booking.findMany({
      where: { userId, status: { in: ['PENDING', 'CONFIRMED'] }, date: { gte: from, lte: to }, OR: [{ vendorId }, { vendorId: null, experience: { stops: { some: { vendorId } } } }] },
      include: { experience: { select: { ...FIRST_STOP } } }
    })
    const done: string[] = []
    for (const b of candidates) {
      if (bookingVendorId(b) !== vendorId || dayKey(b.date) !== today) continue
      const changed = await prisma.booking.updateMany({ where: { id: b.id, status: { in: ['PENDING', 'CONFIRMED'] } }, data: { status: 'COMPLETED' } })
      if (changed.count === 1) { await onBookingCompleted(b.id); done.push(b.id) }
    }
    return done
  } catch (error) {
    console.error('Completing bookings on scan failed:', error)
    return []
  }
}

const RES_MOVES: Record<'confirm' | 'decline' | 'complete', { from: Array<'REQUESTED' | 'CONFIRMED'>; to: 'CONFIRMED' | 'DECLINED' | 'COMPLETED' }> = {
  confirm: { from: ['REQUESTED'], to: 'CONFIRMED' },
  decline: { from: ['REQUESTED', 'CONFIRMED'], to: 'DECLINED' },
  complete: { from: ['REQUESTED', 'CONFIRMED'], to: 'COMPLETED' }
}

/** Confirm, decline or complete one of the vendor's reservation requests; the guest is told (not on complete). */
export async function moveReservation(vendorId: string, reservationId: string, action: keyof typeof RES_MOVES, note?: string | null) {
  const r = await prisma.reservationRequest.findUnique({ where: { id: reservationId }, include: { vendor: { select: { name: true } } } })
  if (!r || r.vendorId !== vendorId) throw new VendorBookingError('Not found', 404)
  const move = RES_MOVES[action]
  if (r.status === move.to) return r
  const changed = await prisma.reservationRequest.updateMany({
    where: { id: r.id, status: { in: move.from } },
    data: { status: move.to, respondedAt: new Date(), ...(note !== undefined ? { vendorNote: note || null } : {}) }
  })
  if (changed.count === 0) throw new VendorBookingError('That reservation is already answered')
  if (action !== 'complete') {
    await notifyUser(r.userId, 'bookings', `reservation:${r.id}:${move.to}`, {
      title: move.to === 'CONFIRMED' ? `${r.vendor.name} accepted your reservation` : `${r.vendor.name} can’t take your reservation`,
      body: `${when(r.date)} · ${r.partySize} people${note ? ` · “${note}”` : ''}`,
      url: '/bookings'
    }).catch(err => console.error('Reservation notification failed:', err))
  }
  return prisma.reservationRequest.findUnique({ where: { id: r.id } })
}
