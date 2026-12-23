// lib/splits.ts — Split with crew (Spec 4 "Splitting Costs"). Each person
// pays their own share of a pay-now booking straight from their own wallet to
// the vendor: nobody fronts money and nobody owes anyone. No money ever moves
// from one guest's wallet to another's.
//
//   1. The booker picks who's in and the shares (even, or by amount); the
//      shares add up exactly to the price. The booker's share is paid at once
//      and holds the places (lib/booking.ts book()).
//   2. Everyone else gets "Pay your $40 share of the catamaran" and pays in
//      one tap (payShare). Each share earns its payer's points.
//   3. Shares are due within 2 hours, or 1 hour before the start if that's
//      sooner. When the time is up, the booker chooses Cover the rest or
//      Cancel (a full refund to everyone who paid).
//   4. Cancelling later follows the booking's rule, each share refunded to
//      the wallet it came from (refundToWallet in lib/booking.ts).
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { paymentsLive } from '@/lib/flags'
import { allocate, formatCents } from '@/lib/money'
import { formatJm, jmAt } from '@/lib/jm-time'
import { payFromWallet, refundWallet, WalletError } from '@/lib/wallet-pay'
import { notifyUser } from '@/lib/notify'
import { shortName } from '@/lib/privacy'
import { book, priceFor, tripCovering, type BookInput } from '@/lib/booking'
import { ON_TRIP } from '@/lib/trip'

export class SplitError extends Error {
  constructor(message: string, public code: string, public status = 409, public extra: Record<string, unknown> = {}) { super(message) }
}

const HOUR = 3_600_000

/** When the other shares are due: 2 hours, or 1 hour before the start if that's sooner (Spec 4 decision 2). */
export async function shareDueAt(startAt: Date, now = new Date()): Promise<Date> {
  const s = await settings('bookings')
  return new Date(Math.min(now.getTime() + s.splitShareHours * HOUR, startAt.getTime() - s.splitShareMinBeforeStartHours * HOUR))
}

export interface SplitBookInput extends BookInput {
  mode: 'EVEN' | 'AMOUNT'
  /** Who's in besides the booker; with AMOUNT, each one's cents (the booker's too). */
  shares: Array<{ userId: string; cents?: number }>
}

/** Books for the crew and splits the cost. Returns the booking (the booker's share already paid). */
export async function splitBooking(bookerId: string, input: SplitBookInput, now = new Date()) {
  const ids = Array.from(new Set([bookerId, ...input.shares.map(x => x.userId)]))
  if (ids.length < 2) throw new SplitError('Pick at least one person to split with', 'NO_ONE', 400)
  // Only people on the booker's trip for that day.
  const tripId = await tripCovering(bookerId, input.day)
  const members = tripId ? (await prisma.tripMember.findMany({ where: { tripId, ...ON_TRIP }, select: { userId: true } })).map(m => m.userId) : []
  if (ids.some(id => id !== bookerId && !members.includes(id))) throw new SplitError('You can split only with people on your trip', 'NOT_CREW', 403)
  const b = await prisma.bookable.findUnique({ where: { id: input.bookableId } })
  if (!b) throw new SplitError('This can’t be booked on ETA', 'NOT_BOOKABLE', 404)
  const price = await priceFor(b, input.partySize, bookerId, input.priceCents)
  let shares: Array<{ userId: string; cents: number }>
  if (input.mode === 'EVEN') {
    // Evenly; any odd cents go to the booker first.
    const parts = allocate(price.priceCents, ids.map(() => 1))
    shares = ids.map((userId, i) => ({ userId, cents: parts[i] }))
  } else {
    shares = ids.map(userId => ({ userId, cents: Math.round(input.shares.find(x => x.userId === userId)?.cents ?? 0) }))
  }
  const startAt = jmAt(input.day, input.time)
  const dueAt = await shareDueAt(startAt, now)
  if (dueAt <= now) throw new SplitError('It’s too close to the start to split this', 'TOO_LATE', 400)
  const others = ids.filter(id => id !== bookerId)
  const booking = await book(bookerId, { ...input, crewUserIds: Array.from(new Set([...(input.crewUserIds ?? []), ...others])), split: { shares, dueAt } }, now)
  await askForShares(booking.id)
  return { booking, shares }
}

/** "Pay your $40 share of the catamaran" to everyone with a share still due. */
async function askForShares(bookingId: string) {
  const b = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { shares: true, bookable: { select: { name: true } }, vendor: { select: { name: true } } } })
  const what = b.bookable?.name ?? b.vendor?.name ?? 'booking'
  const by = b.splitDueAt ? formatJm(b.splitDueAt, { hour: 'numeric', minute: '2-digit' }) : ''
  await Promise.all(b.shares.filter(x => x.status === 'DUE').map(x => notifyUser(x.userId, 'crew', `share:${b.id}:${x.userId}`, { title: `Pay your ${formatCents(x.cents, 'USD')} share of the ${what}`, body: by ? `Due by ${by}. One tap from your ETA Wallet.` : 'One tap from your ETA Wallet.', url: `/bookings/${b.id}/share` })))
}

/** A crew member pays their share from their own wallet, straight to the vendor. */
export async function payShare(userId: string, bookingId: string, now = new Date()) {
  if (!paymentsLive()) throw new SplitError('Coming soon', 'COMING_SOON', 403)
  const share = await prisma.bookingShare.findUnique({ where: { bookingId_userId_kind: { bookingId, userId, kind: 'SHARE' } }, include: { booking: { include: { bookable: { select: { name: true } }, vendor: { select: { name: true } } } } } })
  if (!share) throw new SplitError('Not found', 'NOT_FOUND', 404)
  if (share.status === 'PAID') return { share, already: true }
  if (share.status !== 'DUE') throw new SplitError('This share is no longer due', 'NOT_DUE')
  const b = share.booking
  if (b.splitState !== 'OPEN' || !b.splitDueAt || b.splitDueAt <= now) throw new SplitError('The time to pay this share is up', 'TIME_UP')
  try {
    await prisma.$transaction(async tx => {
      const claimed = await tx.bookingShare.updateMany({ where: { id: share.id, status: 'DUE' }, data: { status: 'PAID', paidAt: now } })
      if (!claimed.count) throw new SplitError('This share is no longer due', 'NOT_DUE')
      const open = await tx.booking.updateMany({ where: { id: b.id, splitState: 'OPEN', status: { in: ['CONFIRMED', 'REQUESTED'] } }, data: { paidCents: { increment: share.cents } } })
      if (!open.count) throw new SplitError('The time to pay this share is up', 'TIME_UP')
      const paid = await payFromWallet(tx, { userId, cents: share.cents, description: b.bookable?.name ?? b.vendor?.name ?? 'Booking', bookingId: b.id, vendorId: b.vendorId, earnReason: 'booking' })
      await tx.bookingShare.update({ where: { id: share.id }, data: { transactionId: paid.id } })
      if (!(await tx.bookingShare.count({ where: { bookingId: b.id, status: 'DUE' } }))) await tx.booking.update({ where: { id: b.id }, data: { splitState: 'DONE' } })
    })
  } catch (e) {
    if (e instanceof WalletError) throw new SplitError('Top up your wallet to pay your share', 'WALLET_SHORT', 402, { dueCents: share.cents, shortCents: e.shortCents })
    throw e
  }
  const after = await prisma.booking.findUniqueOrThrow({ where: { id: b.id } })
  if (after.splitState === 'DONE') {
    await notifyUser(b.userId, 'crew', `split:${b.id}:done`, { title: `Everyone has paid for the ${b.bookable?.name ?? 'booking'}`, body: 'All shares are in.', url: `/bookings/${b.id}/share` }).catch(() => false)
  }
  return { share: await prisma.bookingShare.findUniqueOrThrow({ where: { id: share.id } }), already: false }
}

/** Time's up with shares unpaid: the booker covers the rest, or cancels (everyone who paid gets it all back). */
export async function decideSplit(bookerId: string, bookingId: string, choice: 'COVER' | 'CANCEL', now = new Date()) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { bookable: { select: { name: true } }, vendor: { select: { name: true } } } })
  if (!b || b.userId !== bookerId) throw new SplitError('Not found', 'NOT_FOUND', 404)
  const deciding = b.splitState === 'DECIDE' || (b.splitState === 'OPEN' && b.splitDueAt && b.splitDueAt <= now)
  if (!deciding) throw new SplitError(b.splitState === 'OPEN' ? 'Your crew still has time to pay' : 'Nothing to decide on this booking', 'NOT_DECIDING')
  const what = b.bookable?.name ?? b.vendor?.name ?? 'booking'
  if (choice === 'COVER') {
    if (!paymentsLive()) throw new SplitError('Coming soon', 'COMING_SOON', 403)
    try {
      await prisma.$transaction(async tx => {
        const claimed = await tx.booking.updateMany({ where: { id: b.id, splitState: { in: ['DECIDE', 'OPEN'] } }, data: { splitState: 'COVERED' } })
        if (!claimed.count) throw new SplitError('Nothing to decide on this booking', 'NOT_DECIDING')
        const fresh = await tx.booking.findUniqueOrThrow({ where: { id: b.id } })
        const rest = fresh.priceCents - fresh.paidCents
        await tx.bookingShare.updateMany({ where: { bookingId: b.id, status: 'DUE' }, data: { status: 'CANCELLED' } })
        if (rest > 0) {
          // The booker's own wallet, to the vendor: nothing moves between guests.
          const paid = await payFromWallet(tx, { userId: bookerId, cents: rest, description: what, bookingId: b.id, vendorId: b.vendorId, earnReason: 'booking' })
          await tx.bookingShare.create({ data: { bookingId: b.id, userId: bookerId, cents: rest, status: 'PAID', kind: 'COVER', transactionId: paid.id, paidAt: now } })
          await tx.booking.update({ where: { id: b.id }, data: { paidCents: { increment: rest } } })
        }
      })
    } catch (e) {
      if (e instanceof WalletError) throw new SplitError('Top up your wallet to cover the rest', 'WALLET_SHORT', 402, { dueCents: b.priceCents - b.paidCents, shortCents: e.shortCents })
      throw e
    }
    return prisma.booking.findUniqueOrThrow({ where: { id: b.id } })
  }
  return cancelSplit(b.id, now)
}

/** Cancel: every paid share back in full, to the wallet it came from. */
async function cancelSplit(bookingId: string, now: Date) {
  const refunded = await prisma.$transaction(async tx => {
    const claimed = await tx.booking.updateMany({ where: { id: bookingId, splitState: { in: ['DECIDE', 'OPEN'] }, status: { in: ['CONFIRMED', 'REQUESTED'] } }, data: { status: 'CANCELLED', cancelledAt: now, cancelledBy: 'GUEST', splitState: 'CANCELLED' } })
    if (!claimed.count) throw new SplitError('Nothing to decide on this booking', 'NOT_DECIDING')
    const b = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } })
    const paid = await tx.bookingShare.findMany({ where: { bookingId, status: 'PAID' } })
    for (const sh of paid) {
      await refundWallet(tx, { userId: sh.userId, cents: sh.cents, paymentId: sh.transactionId, bookingId, vendorId: b.vendorId, description: 'Refund · split cancelled' })
      await tx.bookingShare.update({ where: { id: sh.id }, data: { status: 'REFUNDED' } })
    }
    await tx.bookingShare.updateMany({ where: { bookingId, status: 'DUE' }, data: { status: 'CANCELLED' } })
    await tx.booking.update({ where: { id: bookingId }, data: { refundAmount: b.paidCents / 100 } })
    return paid
  })
  const b = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { bookable: { select: { name: true } } } })
  for (const sh of refunded) {
    await notifyUser(sh.userId, 'crew', `split:${bookingId}:refund:${sh.userId}`, { title: `The ${b.bookable?.name ?? 'booking'} was cancelled`, body: `Your ${formatCents(sh.cents, 'USD')} is back in your ETA Wallet.`, url: '/wallet' }).catch(() => false)
  }
  return b
}

/** Someone left or was removed from the trip with a share still due: it's cancelled and the booker chooses. */
export async function sharesOnLeaving(userId: string, tripId: string, now = new Date()) {
  const due = await prisma.bookingShare.findMany({ where: { userId, status: 'DUE', booking: { tripId, splitState: 'OPEN' } }, select: { id: true, bookingId: true } })
  for (const d of due) {
    await prisma.bookingShare.update({ where: { id: d.id }, data: { status: 'CANCELLED' } })
    await prisma.booking.updateMany({ where: { id: d.bookingId, splitState: 'OPEN' }, data: { splitState: 'DECIDE' } })
    await askBooker(d.bookingId, now)
  }
}

async function askBooker(bookingId: string, now: Date) {
  const b = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { shares: true, bookable: { select: { name: true } } } })
  const unpaid = b.shares.filter(x => x.kind === 'SHARE' && x.status !== 'PAID' && x.status !== 'REFUNDED')
  const users = await prisma.user.findMany({ where: { id: { in: unpaid.map(x => x.userId) } }, select: { name: true } })
  const names = users.map(u => shortName(u.name) ?? 'Someone').join(', ')
  void now
  await notifyUser(b.userId, 'crew', `split:${b.id}:decide`, {
    title: `Not everyone paid for the ${b.bookable?.name ?? 'booking'}`,
    body: `${names || 'Some shares'} weren’t paid (${formatCents(b.priceCents - b.paidCents, 'USD')}). Cover the rest, or cancel and everyone who paid gets it all back.`,
    url: `/bookings/${b.id}/share`,
  }).catch(() => false)
}

/**
 * Cron: shares past their time put the booking to the booker's choice. A
 * choice not made by the start cancels it, with everyone who paid refunded
 * in full.
 */
export async function runSplitJobs(now = new Date()) {
  const due = await prisma.booking.findMany({ where: { splitState: 'OPEN', splitDueAt: { lte: now } }, select: { id: true } })
  let deciding = 0
  for (const d of due) {
    const left = await prisma.bookingShare.count({ where: { bookingId: d.id, status: 'DUE' } })
    if (!left) {
      await prisma.booking.updateMany({ where: { id: d.id, splitState: 'OPEN' }, data: { splitState: 'DONE' } })
      continue
    }
    const moved = await prisma.booking.updateMany({ where: { id: d.id, splitState: 'OPEN' }, data: { splitState: 'DECIDE' } })
    if (moved.count) { deciding++; await askBooker(d.id, now) }
  }
  const undecided = await prisma.booking.findMany({ where: { splitState: 'DECIDE', date: { lte: now }, status: { in: ['CONFIRMED', 'REQUESTED'] } }, select: { id: true } })
  for (const u of undecided) await cancelSplit(u.id, now).catch(() => null)
  return { deciding, cancelled: undecided.length }
}

/** The booking's shares for the booking screen: who's in, how much, paid or not. */
export async function sharesView(bookingId: string, userId: string) {
  const b = await prisma.booking.findUnique({ where: { id: bookingId }, include: { shares: { orderBy: { createdAt: 'asc' } } } })
  if (!b || !b.shares.some(x => x.userId === userId)) return null
  const users = await prisma.user.findMany({ where: { id: { in: b.shares.map(x => x.userId) } }, select: { id: true, name: true } })
  const name = (id: string) => shortName(users.find(u => u.id === id)?.name) ?? 'Someone'
  return {
    state: b.splitState, dueAt: b.splitDueAt?.toISOString() ?? null, priceCents: b.priceCents, paidCents: b.paidCents, isBooker: b.userId === userId,
    shares: b.shares.map(x => ({ userId: x.userId, name: name(x.userId), cents: x.cents, status: x.status, kind: x.kind, mine: x.userId === userId })),
  }
}
