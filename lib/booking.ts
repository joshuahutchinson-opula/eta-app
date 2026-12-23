// lib/booking.ts — the one booking system (Spec 3) for tables, experiences
// and rides. A Bookable holds the vendor's weekly times, places, party size,
// confirm mode, payment and cancellation rule; a Booking takes places at one
// time. Places are counted inside one locked step, so two people can't take
// the last place at the same moment.
//
// Money: pay-now and deposit amounts come from the ETA Wallet (behind
// PAYMENTS_LIVE). On-request bookings take nothing until the vendor accepts.
// Refunds go back to the wallet under the booking's rule and take back their
// points. Stage 7 moves the wallet onto the ledger.
import crypto from 'node:crypto'
import type { Booking, Bookable, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { paymentsLive } from '@/lib/flags'
import { addJmDays, formatJm, jmAt, jmDay, jmDayEnd, jmTime } from '@/lib/jm-time'
import { payFromWallet, refundWallet, WalletError, type TxClient } from '@/lib/wallet-pay'
import { earn, EARN } from '@/lib/points-ledger'
import { cantBookReason, pauseBusiness } from '@/lib/biz'
import { shortName } from '@/lib/privacy'
import { atLeast } from '@/lib/rewardTiers'
import { bookingNotice } from '@/lib/booking-notices'
import { allocate } from '@/lib/money'

export class BookingError extends Error {
  constructor(message: string, public code: string, public status = 409, public extra: Record<string, unknown> = {}) { super(message) }
}

export type Rule = 'FLEXIBLE' | 'STANDARD' | 'STRICT'
export type Payment = 'FREE' | 'PAY_NOW' | 'DEPOSIT' | 'AT_PLACE'

/** Statuses that hold places. */
export const HOLDING = ['PENDING', 'REQUESTED', 'CONFIRMED', 'COMPLETED'] as const
const OPEN = ['PENDING', 'REQUESTED', 'CONFIRMED'] as const

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
export function weekdayOf(day: string): (typeof WEEKDAYS)[number] {
  return WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()]
}

// ── Cancellation rules ───────────────────────────────────────────────────

const RULES: Record<Rule, Array<{ minHours: number; share: number }>> = {
  FLEXIBLE: [{ minHours: 24, share: 1 }],
  STANDARD: [{ minHours: 48, share: 1 }, { minHours: 24, share: 0.5 }],
  STRICT: [{ minHours: 7 * 24, share: 0.5 }],
}

export function asRule(v: string | null | undefined): Rule {
  const u = (v ?? '').toUpperCase()
  return u === 'FLEXIBLE' || u === 'STRICT' ? u : 'STANDARD'
}

/** Share of what was paid that comes back if the guest cancels now. */
export function refundShare(rule: Rule, start: Date, now = new Date()): number {
  const h = (start.getTime() - now.getTime()) / 3_600_000
  for (const r of RULES[rule]) if (h >= r.minHours) return r.share
  return 0
}

export const RULE_LINE: Record<Rule, string> = {
  FLEXIBLE: 'Free cancellation until 24 hours before',
  STANDARD: 'Full refund until 48 hours before, half until 24 hours before',
  STRICT: 'Half refund until 7 days before, then no refund',
}

// ── Places and price ─────────────────────────────────────────────────────

export function placesFor(b: Pick<Bookable, 'countBy' | 'tableSize'>, partySize: number): number {
  if (b.countBy === 'TABLES') return b.tableSize ? Math.ceil(partySize / b.tableSize) : 1
  return partySize
}

export interface Price { payment: Payment; priceCents: number; dueNowCents: number; depositCents: number; depositForNoShows: boolean }

/** What the booking costs and what's due now (deposit forced after repeated no-shows). */
export async function priceFor(b: Bookable, partySize: number, userId?: string, overrideCents?: number): Promise<Price> {
  // Rides are priced by distance on the server (lib/transfers.ts fareFor).
  const priceCents = overrideCents ?? (b.perPerson ? b.priceCents * partySize : b.priceCents)
  let payment = b.payment as Payment
  let depositCents = payment === 'DEPOSIT' ? Math.round((priceCents * b.depositBps) / 10_000) : 0
  let depositForNoShows = false
  if (userId && (payment === 'FREE' || payment === 'AT_PLACE') && (await needsNoShowDeposit(userId))) {
    const s = await settings('bookings')
    depositForNoShows = true
    depositCents = payment === 'FREE' ? s.noShowDepositCentsPerPerson * partySize : Math.round((priceCents * (b.depositBps || s.noShowDepositBps)) / 10_000)
    payment = 'DEPOSIT'
  }
  const dueNowCents = payment === 'PAY_NOW' ? priceCents : payment === 'DEPOSIT' ? depositCents : 0
  return { payment, priceCents: payment === 'FREE' ? 0 : Math.max(priceCents, depositCents), dueNowCents, depositCents, depositForNoShows }
}

export async function needsNoShowDeposit(userId: string, now = new Date()): Promise<boolean> {
  const s = await settings('bookings')
  const n = await prisma.booking.count({ where: { userId, status: 'NO_SHOW', noShowAt: { gte: new Date(now.getTime() - s.noShowWindowDays * 86_400_000) } } })
  return n >= s.depositAfterNoShows
}

// ── Availability ─────────────────────────────────────────────────────────

export interface Slot { time: string; startAt: string; free: number; available: boolean }

async function takenAt(db: TxClient, bookableId: string, startAt: Date, exceptId?: string): Promise<number> {
  const r = await db.booking.aggregate({ where: { bookableId, date: startAt, status: { in: [...HOLDING] }, ...(exceptId ? { id: { not: exceptId } } : {}) }, _sum: { places: true } })
  return r._sum.places ?? 0
}

async function capacityOn(b: Bookable, day: string, time: string): Promise<number | null> {
  if (!b.experienceId) return b.placesPerTime
  const o = await prisma.experienceSlot.findUnique({ where: { experienceId_date_time: { experienceId: b.experienceId, date: day, time } } })
  if (o?.closed) return null
  return o?.capacity ?? b.placesPerTime
}

/** The bookable times on a day: each with its free places; full or too-soon ones unavailable. */
export async function availability(bookableId: string, day: string, partySize: number, now = new Date()): Promise<Slot[]> {
  const b = await prisma.bookable.findUnique({ where: { id: bookableId }, include: { vendor: { select: { name: true, state: true, closedOn: true } } } })
  if (!b || !b.active) return []
  if (b.closedDays.includes(day)) return []
  if (b.vendor && (b.vendor.state !== 'LIVE' || b.vendor.closedOn === day)) return []
  const s = await settings('bookings')
  const minAhead = (b.minAheadHours ?? s.minAheadHours) * 3_600_000
  const times = ((b.times as Record<string, string[]>)[weekdayOf(day)] ?? []).slice().sort()
  const need = placesFor(b, partySize)
  const out: Slot[] = []
  for (const time of times) {
    const startAt = jmAt(day, time)
    const tooSoon = startAt.getTime() - now.getTime() < minAhead
    const tooFar = startAt.getTime() - now.getTime() > b.maxAheadDays * 86_400_000
    const cap = await capacityOn(b, day, time)
    const free = cap === null ? 0 : Math.max(0, cap - (await takenAt(prisma, b.id, startAt)))
    out.push({ time, startAt: startAt.toISOString(), free, available: !tooSoon && !tooFar && cap !== null && free >= need })
  }
  return out
}

async function nextFree(bookableId: string, day: string, partySize: number): Promise<string[]> {
  const out: string[] = []
  for (let i = 0; i < 3 && out.length < 3; i++) {
    const d = addJmDays(day, i)
    for (const s of await availability(bookableId, d, partySize)) if (s.available && out.length < 3) out.push(s.startAt)
  }
  return out
}

// ── Codes and trips ──────────────────────────────────────────────────────

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
export const newBookingCode = () => Array.from(crypto.randomBytes(6), x => LETTERS[x % LETTERS.length]).join('')

/** The user's live trip covering that day, if any (bookings land in it). */
export async function tripCovering(userId: string, day: string): Promise<string | null> {
  const t = await prisma.trip.findFirst({
    where: { state: { in: ['UPCOMING', 'ACTIVE'] }, startDay: { lte: day }, endDay: { gte: day }, members: { some: { userId } } },
    select: { id: true },
  })
  return t?.id ?? null
}

// ── Booking it ───────────────────────────────────────────────────────────

export interface BookInput {
  bookableId: string
  day: string
  time: string
  partySize: number
  note?: string | null
  requestKey?: string | null
  /** Crew members on the booking too (booking for the crew). */
  crewUserIds?: string[]
  allowOverlap?: boolean
  pickup?: string | null
  dropoff?: string | null
  /** Server-side only: a price worked out for this booking (a ride's fare). */
  priceCents?: number
  /** Server-side only: the smart package this stop belongs to. */
  packageId?: string | null
  /** Server-side only (lib/splits.ts): split with crew; the booker's share is paid now. */
  split?: { shares: Array<{ userId: string; cents: number }>; dueAt: Date }
}

async function overlapping(userId: string, start: Date, end: Date, exceptId?: string) {
  const rows = await prisma.booking.findMany({
    where: { status: { in: [...OPEN] }, date: { lt: end }, OR: [{ userId }, { guests: { some: { userId } } }], ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { id: true, date: true, endAt: true, bookable: { select: { name: true } }, vendor: { select: { name: true } } },
  })
  return rows.filter(r => (r.endAt ?? new Date(r.date.getTime() + 2 * 3_600_000)) > start)
}

/** Makes a booking. Throws BookingError with a code the app can act on. */
export async function book(userId: string, input: BookInput, now = new Date()): Promise<Booking> {
  if (input.requestKey) {
    const dup = await prisma.booking.findUnique({ where: { requestKey: input.requestKey } })
    if (dup) {
      if (dup.userId !== userId) throw new BookingError('Something went wrong — try again', 'BAD_KEY', 400)
      return dup
    }
  }
  const b = await prisma.bookable.findUnique({ where: { id: input.bookableId }, include: { vendor: { select: { id: true, name: true, state: true, closedOn: true } } } })
  if (!b || !b.active) throw new BookingError('This can’t be booked on ETA. Call or message them instead.', 'NOT_BOOKABLE', 404)
  if (b.vendor) {
    const why = cantBookReason(b.vendor, jmAt(input.day, '12:00'))
    if (why) throw new BookingError(why, 'BUSINESS_NOT_AVAILABLE')
  }
  if (input.partySize < b.partyMin || input.partySize > b.partyMax) throw new BookingError(`Bookings here are for ${b.partyMin}–${b.partyMax} people. For a bigger group, message the vendor.`, 'PARTY_SIZE', 400)
  const slots = await availability(b.id, input.day, input.partySize, now)
  const slot = slots.find(s => s.time === input.time)
  if (!slot) throw new BookingError('That time can’t be booked', 'NO_SUCH_TIME', 400)
  const startAt = jmAt(input.day, input.time)
  const endAt = new Date(startAt.getTime() + b.durationMinutes * 60_000)

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { pausedAt: true, walletBalance: true, name: true, lifetimePoints: true, phoneVerifiedAt: true } })
  const price = await priceFor(b, input.partySize, userId, input.priceCents)
  // Spec 6: free bookings need only a verified email; paying needs a phone.
  if (price.dueNowCents > 0 && !user.phoneVerifiedAt) throw new BookingError('Add and verify your phone number first', 'PHONE_UNVERIFIED', 403)
  if (price.dueNowCents > 0 && !paymentsLive()) throw new BookingError('Coming soon', 'COMING_SOON', 403)
  // Split with crew (Spec 4): pay-now bookings that confirm at once; the shares add up exactly to the price.
  const bookerShare = input.split?.shares.find(x => x.userId === userId)?.cents ?? 0
  if (input.split) {
    if (price.payment !== 'PAY_NOW' || b.confirmMode !== 'INSTANT') throw new BookingError('Only pay-now bookings that confirm straight away can be split', 'CANT_SPLIT', 400)
    if (input.split.shares.reduce((n, x) => n + x.cents, 0) !== price.priceCents || bookerShare <= 0 || input.split.shares.some(x => !Number.isInteger(x.cents) || x.cents <= 0)) throw new BookingError('The shares have to add up exactly to the price', 'SHARES_DONT_ADD_UP', 400, { priceCents: price.priceCents })
  }
  if (price.dueNowCents > 0 && user.pausedAt) throw new BookingError('Your account is paused while ETA checks it.', 'ACCOUNT_PAUSED', 403)

  if (!input.allowOverlap) {
    const clash = await overlapping(userId, startAt, endAt)
    if (clash.length) throw new BookingError('You already have something booked then', 'OVERLAP', 409, { overlaps: clash.map(c => ({ id: c.id, at: c.date, name: c.bookable?.name ?? c.vendor?.name ?? 'Booking' })) })
  }

  const instant = b.confirmMode === 'INSTANT'
  const s = await settings('bookings')
  const need = placesFor(b, input.partySize)
  const tripId = await tripCovering(userId, input.day)
  const crew = Array.from(new Set((input.crewUserIds ?? []).filter(id => id !== userId)))

  let booking: Booking
  try {
    booking = await prisma.$transaction(async db => {
      // One booker at a time per bookable time.
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${b.id}|${startAt.toISOString()}`}))`
      const cap = await capacityOn(b, input.day, input.time)
      const taken = await takenAt(db, b.id, startAt)
      if (cap === null || cap - taken < need) throw new BookingError('Just taken', 'JUST_TAKEN')
      const respondBy = instant ? null : new Date(Math.min(now.getTime() + s.vendorReplyHours * 3_600_000, startAt.getTime() - s.vendorReplyMinBeforeStartHours * 3_600_000))
      const made = await db.booking.create({
        data: {
          userId, vendorId: b.vendorId, experienceId: b.experienceId, transferServiceId: b.transferServiceId, bookableId: b.id,
          kind: b.kind, status: instant ? 'CONFIRMED' : 'REQUESTED', date: startAt, endAt, time: input.time, partySize: input.partySize, places: need,
          payment: price.payment, priceCents: price.priceCents, depositCents: price.depositCents, totalPrice: price.priceCents / 100,
          unitPrice: b.perPerson ? b.priceCents / 100 : null, rule: b.rule, note: input.note?.trim() || null, respondBy, code: newBookingCode(),
          requestKey: input.requestKey ?? null, tripId, pickup: input.pickup ?? null, dropoff: input.dropoff ?? null, packageId: input.packageId ?? null,
          acceptedAt: instant ? now : null, priority: atLeast(user.lifetimePoints, 'INSIDER'),
          guests: crew.length ? { create: crew.map(id => ({ userId: id })) } : undefined,
        },
      })
      if (input.split) {
        // The booker's share is paid at once and holds the places; everyone else pays their own.
        const paid = await chargeBooking(db, made, bookerShare, b.vendor?.name ?? b.name)
        await db.bookingShare.createMany({ data: input.split.shares.map(x => ({ bookingId: made.id, userId: x.userId, cents: x.cents, status: x.userId === userId ? 'PAID' : 'DUE', transactionId: x.userId === userId ? paid.id : null, paidAt: x.userId === userId ? now : null })) })
        await db.booking.update({ where: { id: made.id }, data: { splitDueAt: input.split.dueAt, splitState: 'OPEN' } })
      } else if (price.dueNowCents > 0) {
        if (instant) {
          await chargeBooking(db, made, price.dueNowCents, b.vendor?.name ?? b.name)
        } else if (user.walletBalance * 100 < price.dueNowCents - 0.5) {
          // On request: nothing is taken now, but the wallet must cover it.
          throw new WalletError('Not enough in your ETA Wallet')
        }
      }
      return db.booking.findUniqueOrThrow({ where: { id: made.id } })
    })
  } catch (e) {
    if (e instanceof BookingError && e.code === 'JUST_TAKEN') throw new BookingError('Just taken', 'JUST_TAKEN', 409, { next: await nextFree(b.id, input.day, input.partySize) })
    if (e instanceof WalletError) throw new BookingError('Top up your wallet to book this', 'WALLET_SHORT', 402, { dueNowCents: input.split ? bookerShare : price.dueNowCents })
    if ((e as { code?: string }).code === 'P2002' && input.requestKey) return prisma.booking.findUniqueOrThrow({ where: { requestKey: input.requestKey } })
    throw e
  }
  await bookingNotice(booking.id, instant ? 'confirmed' : 'requested')
  return booking
}

/** Takes money for a booking from the guest's wallet, and the points it earns. */
async function chargeBooking(db: TxClient, b: Booking, cents: number, description: string) {
  // Points are credited by payFromWallet, like every wallet payment (Spec 1).
  const tx = await payFromWallet(db, { userId: b.userId, cents, description, bookingId: b.id, vendorId: b.vendorId, earnReason: 'booking' })
  await db.booking.update({ where: { id: b.id }, data: { paidCents: { increment: cents } } })
  return tx
}

// ── The vendor's answer ──────────────────────────────────────────────────

async function forVendor(vendorId: string, id: string) {
  const b = await prisma.booking.findUnique({ where: { id } })
  if (!b || b.vendorId !== vendorId) throw new BookingError('Not found', 'NOT_FOUND', 404)
  return b
}

/** Accept: confirms and takes what's due. If the wallet is short, the guest has a short while to top up. */
export async function acceptBooking(vendorId: string, id: string, now = new Date()) {
  const b = await forVendor(vendorId, id)
  if ((b.status !== 'REQUESTED' && b.status !== 'PENDING') || b.acceptedAt) throw new BookingError('This request has already been answered', 'ANSWERED')
  const due = dueNow(b)
  if (due > 0) {
    try {
      await prisma.$transaction(async db => {
        const claimed = await db.booking.updateMany({ where: { id, status: { in: ['REQUESTED', 'PENDING'] }, acceptedAt: null }, data: { status: 'CONFIRMED', acceptedAt: now } })
        if (!claimed.count) throw new BookingError('This request has already been answered', 'ANSWERED')
        await chargeBooking(db, b, due, await vendorName(vendorId))
      })
    } catch (e) {
      if (!(e instanceof WalletError)) throw e
      const s = await settings('bookings')
      const payBy = new Date(Math.min(now.getTime() + s.topUpAfterAcceptHours * 3_600_000, b.date.getTime() - s.vendorReplyMinBeforeStartHours * 3_600_000))
      await prisma.booking.update({ where: { id }, data: { acceptedAt: now, payBy } })
      await bookingNotice(id, 'accepted_topup')
      return prisma.booking.findUniqueOrThrow({ where: { id } })
    }
  } else {
    const claimed = await prisma.booking.updateMany({ where: { id, status: { in: ['REQUESTED', 'PENDING'] }, acceptedAt: null }, data: { status: 'CONFIRMED', acceptedAt: now } })
    if (!claimed.count) throw new BookingError('This request has already been answered', 'ANSWERED')
  }
  await bookingNotice(id, 'accepted')
  const answered = await prisma.booking.findUniqueOrThrow({ where: { id } })
  // Money held back from a leftover refund for this request is free now (Spec 1).
  await releaseHeldFor(answered.userId)
  return answered
}

/** The guest tops up after an accept and pays what's due: the booking is confirmed. */
export async function payAcceptedBooking(userId: string, id: string) {
  const b = await prisma.booking.findUnique({ where: { id } })
  if (!b || b.userId !== userId) throw new BookingError('Not found', 'NOT_FOUND', 404)
  if (b.status !== 'REQUESTED' || !b.acceptedAt) throw new BookingError('Nothing to pay on this booking', 'NOTHING_DUE')
  try {
    await prisma.$transaction(async db => {
      const claimed = await db.booking.updateMany({ where: { id, status: 'REQUESTED', acceptedAt: { not: null } }, data: { status: 'CONFIRMED', payBy: null } })
      if (!claimed.count) throw new BookingError('Nothing to pay on this booking', 'NOTHING_DUE')
      await chargeBooking(db, b, dueNow(b), await vendorName(b.vendorId))
    })
  } catch (e) {
    if (e instanceof WalletError) throw new BookingError('Top up your wallet to pay', 'WALLET_SHORT', 402, { dueNowCents: dueNow(b) })
    throw e
  }
  await bookingNotice(id, 'accepted')
  const answered = await prisma.booking.findUniqueOrThrow({ where: { id } })
  // Money held back from a leftover refund for this request is free now (Spec 1).
  await releaseHeldFor(answered.userId)
  return answered
}

const dueNow = (b: Pick<Booking, 'payment' | 'priceCents' | 'depositCents' | 'paidCents'>) =>
  Math.max(0, (b.payment === 'PAY_NOW' ? b.priceCents : b.payment === 'DEPOSIT' ? b.depositCents : 0) - b.paidCents)

async function vendorName(vendorId: string | null) {
  if (!vendorId) return 'ETA booking'
  return (await prisma.vendor.findUnique({ where: { id: vendorId }, select: { name: true } }))?.name ?? 'ETA booking'
}

/** Decline (or no reply, or lapsed): nothing was charged; anything paid comes back in full. */
export async function declineBooking(id: string, reason: 'VENDOR' | 'NO_REPLY' | 'LAPSED' | 'SUGGESTED', opts: { suggestedTime?: Date | null; vendorId?: string } = {}, now = new Date()) {
  const b = opts.vendorId ? await forVendor(opts.vendorId, id) : await prisma.booking.findUniqueOrThrow({ where: { id } })
  if (b.status !== 'REQUESTED' && b.status !== 'PENDING') throw new BookingError('This request has already been answered', 'ANSWERED')
  const status = reason === 'LAPSED' ? 'LAPSED' : 'DECLINED'
  const done = await prisma.$transaction(async db => {
    const claimed = await db.booking.updateMany({ where: { id, status: { in: ['REQUESTED', 'PENDING'] } }, data: { status, declinedAt: now, declineReason: reason, suggestedTime: opts.suggestedTime ?? null } })
    if (!claimed.count) return false
    if (b.paidCents > 0) await refundToWallet(db, b, b.paidCents, 'declined')
    return true
  })
  if (done) await bookingNotice(id, reason === 'SUGGESTED' ? 'suggested' : reason === 'NO_REPLY' ? 'no_reply' : reason === 'LAPSED' ? 'lapsed' : 'declined')
  if (done) await releaseHeldFor(b.userId)
  return prisma.booking.findUniqueOrThrow({ where: { id } })
}

async function releaseHeldFor(userId: string) {
  const { releaseHeld } = await import('@/lib/wallet')
  await releaseHeld(userId).catch(err => console.error('Releasing held money failed:', err))
}

// ── Cancelling and changing ──────────────────────────────────────────────

async function refundToWallet(db: TxClient, b: Booking, cents: number, why: string) {
  if (cents <= 0) return
  // A split booking: each paid share gets the same part back, to the wallet it came from (Spec 4).
  const shares = await db.bookingShare.findMany({ where: { bookingId: b.id, status: 'PAID', transactionId: { not: null } }, orderBy: { createdAt: 'asc' } })
  if (shares.length) {
    const parts = allocate(Math.min(cents, shares.reduce((n, x) => n + x.cents, 0)), shares.map(x => x.cents))
    for (let i = 0; i < shares.length; i++) {
      const sh = shares[i]
      if (parts[i] > 0) await refundWallet(db, { userId: sh.userId, cents: parts[i], paymentId: sh.transactionId, bookingId: b.id, vendorId: b.vendorId, description: `Refund · ${why}` })
      if (parts[i] >= sh.cents) await db.bookingShare.update({ where: { id: sh.id }, data: { status: 'REFUNDED' } })
    }
    await db.bookingShare.updateMany({ where: { bookingId: b.id, status: 'DUE' }, data: { status: 'CANCELLED' } })
    await db.booking.update({ where: { id: b.id }, data: { refundAmount: cents / 100 } })
    return
  }
  await refundWallet(db, { userId: b.userId, cents, bookingId: b.id, vendorId: b.vendorId, description: `Refund · ${why}` })
  await db.booking.update({ where: { id: b.id }, data: { refundAmount: cents / 100 } })
  // Points come back in proportion through refundWallet (Spec 1).
}

/** What cancelling would give back now (for the preview screens). */
export function cancelRefundCents(b: Pick<Booking, 'paidCents' | 'rule' | 'date' | 'payment'>, by: 'GUEST' | 'TRIP' | 'VENDOR' | 'ETA', now = new Date()): number {
  if (by === 'VENDOR' || by === 'ETA') return b.paidCents
  return Math.round(b.paidCents * refundShare(asRule(b.rule), b.date, now))
}

/** Cancels a booking: by the guest or a trip under its rule; by the vendor or ETA in full. Once. */
export async function cancelBooking(id: string, by: 'GUEST' | 'TRIP' | 'VENDOR' | 'ETA', opts: { userId?: string; vendorId?: string } = {}, now = new Date()) {
  const b = await prisma.booking.findUnique({ where: { id } })
  if (!b) throw new BookingError('Not found', 'NOT_FOUND', 404)
  if (opts.userId && b.userId !== opts.userId) throw new BookingError('Not found', 'NOT_FOUND', 404)
  if (opts.vendorId && b.vendorId !== opts.vendorId) throw new BookingError('Not found', 'NOT_FOUND', 404)
  if (!(OPEN as readonly string[]).includes(b.status)) return { booking: b, refundCents: 0, already: true }
  const refundCents = cancelRefundCents(b, by, now)
  const done = await prisma.$transaction(async db => {
    const claimed = await db.booking.updateMany({ where: { id, status: { in: [...OPEN] } }, data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: by } })
    if (!claimed.count) return false
    await refundToWallet(db, b, refundCents, by === 'VENDOR' ? 'cancelled by the vendor' : 'cancelled')
    return true
  })
  if (done) {
    await bookingNotice(id, by === 'VENDOR' ? 'vendor_cancelled' : 'cancelled')
    if (by === 'VENDOR' && b.vendorId) await checkVendorCancellations(b.vendorId, now)
  }
  return { booking: await prisma.booking.findUniqueOrThrow({ where: { id } }), refundCents: done ? refundCents : 0, already: !done }
}

async function checkVendorCancellations(vendorId: string, now: Date) {
  const s = await settings('bookings')
  const n = await prisma.booking.count({ where: { vendorId, cancelledBy: 'VENDOR', cancelledAt: { gte: new Date(now.getTime() - s.vendorCancellationWindowDays * 86_400_000) } } })
  if (n >= s.pauseAfterVendorCancellations) {
    const v = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { state: true } })
    if (v?.state === 'LIVE') await pauseBusiness(vendorId, `${n} vendor cancellations in ${s.vendorCancellationWindowDays} days: new bookings paused until ETA reviews`)
  }
}

/** Change time or party size: free while a full refund applies, and only into a free place. */
export async function changeBooking(userId: string, id: string, change: { day?: string; time?: string; partySize?: number }, now = new Date()) {
  const b = await prisma.booking.findUnique({ where: { id }, include: { bookable: true } })
  if (!b || b.userId !== userId || !b.bookable) throw new BookingError('Not found', 'NOT_FOUND', 404)
  if (!(OPEN as readonly string[]).includes(b.status)) throw new BookingError('This booking can’t be changed', 'CLOSED')
  const free = b.paidCents === 0 || refundShare(asRule(b.rule), b.date, now) === 1
  if (!free) throw new BookingError('Changes are free only while a full refund applies. Cancel under the rule and book again.', 'CHANGE_NOT_FREE')
  const day = change.day ?? jmDay(b.date)
  const time = change.time ?? b.time ?? jmTime(b.date)
  const partySize = change.partySize ?? b.partySize
  if (partySize < b.bookable.partyMin || partySize > b.bookable.partyMax) throw new BookingError(`Bookings here are for ${b.bookable.partyMin}–${b.bookable.partyMax} people`, 'PARTY_SIZE', 400)
  const slot = (await availability(b.bookable.id, day, 1, now)).find(s => s.time === time)
  if (!slot) throw new BookingError('That time can’t be booked', 'NO_SUCH_TIME', 400)
  const startAt = jmAt(day, time)
  const need = placesFor(b.bookable, partySize)
  const bookable = b.bookable
  const price = await priceFor(bookable, partySize, userId)
  await prisma.$transaction(async db => {
    await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`${bookable.id}|${startAt.toISOString()}`}))`
    const cap = await capacityOn(bookable, day, time)
    if (cap === null || cap - (await takenAt(db, bookable.id, startAt, b.id)) < need) throw new BookingError('Just taken', 'JUST_TAKEN')
    await db.booking.update({ where: { id }, data: { date: startAt, endAt: new Date(startAt.getTime() + bookable.durationMinutes * 60_000), time, partySize, places: need, priceCents: price.priceCents, totalPrice: price.priceCents / 100, depositCents: price.depositCents, rescheduledAt: now } })
    // A different party size settles the difference on what was paid upfront.
    const target = b.payment === 'PAY_NOW' ? price.priceCents : b.payment === 'DEPOSIT' ? price.depositCents : 0
    if (target > b.paidCents) await chargeBooking(db, { ...b, date: startAt }, target - b.paidCents, bookable.name)
    else if (target < b.paidCents) {
      await refundToWallet(db, b, b.paidCents - target, 'party size changed')
      await db.booking.update({ where: { id }, data: { paidCents: target } })
    }
  }).catch(e => { if (e instanceof WalletError) throw new BookingError('Top up your wallet to change this', 'WALLET_SHORT', 402); throw e })
  await bookingNotice(id, 'changed', { at: startAt.toISOString(), partySize })
  return prisma.booking.findUniqueOrThrow({ where: { id } })
}

// ── On the day ───────────────────────────────────────────────────────────

const sameJmDay = (a: Date, b: Date) => jmDay(a) === jmDay(b)

/** Arrived or No-show, until midnight of the booking's day. */
export async function markBooking(vendorId: string, id: string, mark: 'ARRIVED' | 'NO_SHOW', now = new Date()) {
  const b = await forVendor(vendorId, id)
  if (b.status !== 'CONFIRMED') throw new BookingError('Only a confirmed booking can be marked', 'NOT_CONFIRMED')
  if (now > jmDayEnd(jmDay(b.date))) throw new BookingError('Bookings can be marked until midnight on the day', 'TOO_LATE')
  if (mark === 'NO_SHOW' && now < b.date) throw new BookingError('No-show can be marked after the start time', 'TOO_EARLY')
  const data = mark === 'ARRIVED' ? { status: 'COMPLETED' as const, arrivedAt: now, completedAt: now } : { status: 'NO_SHOW' as const, noShowAt: now }
  const claimed = await prisma.booking.updateMany({ where: { id, status: 'CONFIRMED' }, data })
  if (claimed.count && mark === 'ARRIVED') await bookingNotice(id, 'completed')
  return prisma.booking.findUniqueOrThrow({ where: { id } })
}

export type ProofStatus = 'PAID_IN_FULL' | 'DEPOSIT' | 'PAY_AT_PLACE' | 'FREE'

export function proofOf(b: Pick<Booking, 'payment' | 'priceCents' | 'paidCents'>): { status: ProofStatus; dueCents: number } {
  const dueCents = Math.max(0, b.priceCents - b.paidCents)
  if (b.payment === 'FREE' && b.priceCents === 0) return { status: 'FREE', dueCents: 0 }
  if (dueCents === 0) return { status: 'PAID_IN_FULL', dueCents: 0 }
  if (b.paidCents > 0) return { status: 'DEPOSIT', dueCents }
  return { status: 'PAY_AT_PLACE', dueCents }
}

export type ScanResult =
  | { valid: true; bookingId: string; code: string; status: ProofStatus; paidCents: number; dueCents: number; name: string; partySize: number; at: string; completed: boolean }
  | { valid: false; reason: 'NOT_FOUND' | 'CANCELLED' | 'OTHER_VENDOR' | 'OTHER_DAY'; message: string }

/** QR, typed code or tapping the name in Today: the true status from ETA, and the booking completes. */
export async function checkBooking(vendorId: string, input: { code?: string; bookingId?: string }, now = new Date()): Promise<ScanResult> {
  const raw = (input.code ?? '').trim().toUpperCase().replace(/^ETA-BK:/, '')
  const b = input.bookingId
    ? await prisma.booking.findUnique({ where: { id: input.bookingId }, include: { user: { select: { name: true } } } })
    : raw ? await prisma.booking.findUnique({ where: { code: raw }, include: { user: { select: { name: true } } } }) : null
  if (!b) return { valid: false, reason: 'NOT_FOUND', message: 'Not valid: no booking with that code' }
  if (b.vendorId !== vendorId) return { valid: false, reason: 'OTHER_VENDOR', message: 'Not valid: this booking is for another business' }
  if (!['CONFIRMED', 'COMPLETED'].includes(b.status)) return { valid: false, reason: 'CANCELLED', message: `Not valid: this booking is ${b.status.toLowerCase().replace('_', '-')}` }
  if (!sameJmDay(b.date, now)) return { valid: false, reason: 'OTHER_DAY', message: `Not valid: this booking is for ${formatJm(b.date, { weekday: 'short', month: 'short', day: 'numeric' })}` }
  let completed = b.status === 'COMPLETED'
  if (!completed) {
    const c = await prisma.booking.updateMany({ where: { id: b.id, status: 'CONFIRMED' }, data: { status: 'COMPLETED', arrivedAt: now, completedAt: now } })
    if (c.count) { completed = true; await bookingNotice(b.id, 'completed') }
  }
  const p = proofOf(b)
  const extra = b.partySize > 1 ? ` + ${b.partySize - 1}` : ''
  return { valid: true, bookingId: b.id, code: b.code ?? '', status: p.status, paidCents: b.paidCents, dueCents: p.dueCents, name: `${shortName(b.user.name).split(' ')[0]}${extra}`, partySize: b.partySize, at: b.date.toISOString(), completed }
}

/** Scan & Pay at a vendor: the guest's booking there today, if any. */
export async function bookingTodayAt(userId: string, vendorId: string, now = new Date()) {
  const day = jmDay(now)
  return prisma.booking.findFirst({ where: { userId, vendorId, status: { in: ['CONFIRMED', 'COMPLETED'] }, date: { gte: jmAt(day, '00:00'), lte: jmDayEnd(day) } }, orderBy: { date: 'asc' } })
}

/** Before Scan & Pay moves money: refuse when today's booking here is already paid in full. */
export async function assertNotPaidTwice(userId: string, vendorId: string, now = new Date()) {
  const b = await bookingTodayAt(userId, vendorId, now)
  if (b && b.priceCents > 0 && b.paidCents >= b.priceCents) {
    throw new BookingError(`You’ve already paid US$${(b.paidCents / 100).toFixed(2)} for this booking.`, 'ALREADY_PAID', 409, { bookingId: b.id })
  }
}

/** After Scan & Pay at a vendor that day: the payment counts toward the booking, which completes. */
export async function applyVendorPayment(db: TxClient, userId: string, vendorId: string, cents: number, now = new Date()) {
  const b = await bookingTodayAt(userId, vendorId, now)
  if (!b) return null
  const toBalance = Math.min(cents, Math.max(0, b.priceCents - b.paidCents))
  await db.booking.update({ where: { id: b.id }, data: { paidCents: { increment: toBalance }, ...(b.status === 'CONFIRMED' ? { status: 'COMPLETED', completedAt: now } : {}) } })
  return b.id
}

// ── Timed work (cron, every few minutes) ─────────────────────────────────

export async function runBookingJobs(now = new Date()) {
  const s = await settings('bookings')
  const out = { noReply: 0, lapsed: 0, vendorNudges: 0, reminders: 0, closed: 0 }
  // No reply in time: declined, nothing charged.
  for (const b of await prisma.booking.findMany({ where: { status: { in: ['REQUESTED', 'PENDING'] }, acceptedAt: null, respondBy: { lte: now } }, select: { id: true } })) {
    await declineBooking(b.id, 'NO_REPLY', {}, now).catch(() => {}); out.noReply++
  }
  // Accepted but never paid: lapses with nothing charged.
  for (const b of await prisma.booking.findMany({ where: { status: 'REQUESTED', acceptedAt: { not: null }, payBy: { lte: now } }, select: { id: true } })) {
    await declineBooking(b.id, 'LAPSED', {}, now).catch(() => {}); out.lapsed++
  }
  // Vendor reminder for requests still unanswered after 30 minutes.
  const nudgeBefore = new Date(now.getTime() - s.vendorReplyReminderMinutes * 60_000)
  for (const b of await prisma.booking.findMany({ where: { status: 'REQUESTED', acceptedAt: null, createdAt: { lte: nudgeBefore } }, select: { id: true } })) {
    if (await bookingNotice(b.id, 'request_reminder')) out.vendorNudges++
  }
  // 24 h and 2 h reminders (once each; skip anything not confirmed).
  for (const h of s.reminderBeforeHours) {
    const due = await prisma.booking.findMany({ where: { status: 'CONFIRMED', date: { gt: now, lte: new Date(now.getTime() + h * 3_600_000) } }, select: { id: true, date: true } })
    for (const b of due) {
      // Only within the reminder's own window (a booking made 3 h ahead gets the 2 h one, not the 24 h one).
      if (h === 24 && b.date.getTime() - now.getTime() <= 2 * 3_600_000) continue
      if (await bookingNotice(b.id, h === 24 ? 'reminder_24h' : 'reminder_2h')) out.reminders++
    }
  }
  // Midnight: untouched bookings from earlier days close.
  const today = jmDay(now)
  const stale = await prisma.booking.findMany({ where: { status: 'CONFIRMED', date: { lt: jmAt(today, '00:00') } }, select: { id: true, priceCents: true, paidCents: true } })
  for (const b of stale) {
    const paid = b.priceCents > 0 && b.paidCents >= b.priceCents
    const c = await prisma.booking.updateMany({ where: { id: b.id, status: 'CONFIRMED' }, data: paid ? { status: 'COMPLETED', completedAt: now } : { status: 'UNCONFIRMED' } })
    out.closed += c.count
  }
  return out
}

// ── For screens ──────────────────────────────────────────────────────────

export function bookingView(b: Booking & { bookable?: { name: string } | null; vendor?: { name: string } | null }) {
  const p = proofOf(b)
  return {
    id: b.id, code: b.code, qr: b.code ? `ETA-BK:${b.code}` : null, kind: b.kind, status: b.status, at: b.date.toISOString(), day: jmDay(b.date), time: b.time,
    partySize: b.partySize, name: b.bookable?.name ?? b.vendor?.name ?? 'Booking', vendorId: b.vendorId, tripId: b.tripId,
    payment: b.payment, priceCents: b.priceCents, paidCents: b.paidCents, proof: p.status, dueCents: p.dueCents,
    rule: asRule(b.rule), ruleLine: RULE_LINE[asRule(b.rule)], respondBy: b.respondBy, payBy: b.payBy, suggestedTime: b.suggestedTime, note: b.note,
  }
}

export type { Prisma }
