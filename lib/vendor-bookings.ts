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
import { acceptBooking, BookingError, cancelBooking, declineBooking, markBooking } from '@/lib/booking'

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

export type VendorMove = 'confirm' | 'decline' | 'suggest' | 'arrived' | 'no_show' | 'cancel' | 'complete'

/**
 * The vendor's answer, through the one booking system (lib/booking.ts):
 * Accept, Decline, Suggest another time, Arrived, No-show, Cancel. Each
 * moves the booking once and tells the guest.
 */
export async function moveBooking(vendorId: string, bookingId: string, action: VendorMove, opts: { note?: string | null; suggestedTime?: Date | null } = {}) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { experience: { select: { name: true, ...FIRST_STOP } } } })
  if (!b || bookingVendorId(b) !== vendorId) throw new VendorBookingError('Not found', 404)
  // Older experience bookings without a vendor on the row: put it there so the engine can check.
  if (!b.vendorId) await prisma.booking.update({ where: { id: b.id }, data: { vendorId } })
  try {
    switch (action) {
      case 'confirm': return await acceptBooking(vendorId, b.id)
      case 'decline': return await declineBooking(b.id, 'VENDOR', { vendorId })
      case 'suggest': return await declineBooking(b.id, 'SUGGESTED', { vendorId, suggestedTime: opts.suggestedTime ?? null })
      case 'arrived':
      case 'complete': return await markBooking(vendorId, b.id, 'ARRIVED')
      case 'no_show': return await markBooking(vendorId, b.id, 'NO_SHOW')
      case 'cancel': return (await cancelBooking(b.id, 'VENDOR', { vendorId })).booking
    }
  } catch (e) {
    if (e instanceof BookingError) throw new VendorBookingError(e.message, e.status)
    throw e
  }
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
      where: { userId, status: 'CONFIRMED', date: { gte: from, lte: to }, OR: [{ vendorId }, { vendorId: null, experience: { stops: { some: { vendorId } } } }] },
      include: { experience: { select: { ...FIRST_STOP } } }
    })
    const done: string[] = []
    for (const b of candidates) {
      if (bookingVendorId(b) !== vendorId || dayKey(b.date) !== today) continue
      const changed = await prisma.booking.updateMany({ where: { id: b.id, status: 'CONFIRMED' }, data: { status: 'COMPLETED', arrivedAt: now, completedAt: now } })
      if (changed.count === 1) { await onBookingCompleted(b.id); done.push(b.id) }
    }
    return done
  } catch (error) {
    console.error('Completing bookings on scan failed:', error)
    return []
  }
}
