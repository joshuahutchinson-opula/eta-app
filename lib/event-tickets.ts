// lib/event-tickets.ts — buying, holding and returning event tickets (Spec 5).
//
// One ticket per person, one per account per event (a partial unique index
// backs this up). Buying is two steps: a hold (10 minutes, a place taken in
// one conditional update on the type's counter, so 500 buyers for the last
// 20 places get exactly 20 holds), then one wallet payment. A hold that runs
// out is released with nothing charged. Every place that comes back (a
// refund, a released hold, a sell back) is offered to the waitlist first,
// 15 minutes per person.
//
// Money is US cents; the wallet balance is still dollars (Stage 7 moves it
// onto the ledger). Nothing here moves real money: the wallet is ETA's own
// balance, and paid tickets need PAYMENTS_LIVE.
import crypto from 'node:crypto'
import { Prisma, type Event, type Ticket, type TicketType } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { payFromWallet, WalletError, type TxClient } from '@/lib/wallet-pay'
import { earn, EARN } from '@/lib/points-ledger'
import { atLeast } from '@/lib/rewardTiers'
import { paymentsLive } from '@/lib/flags'
import { settings } from '@/lib/settings'
import { notifyUser } from '@/lib/notify'
import { formatJm, jmDay } from '@/lib/jm-time'
import { tripCovering } from '@/lib/booking'
import { ticketCode } from '@/lib/tickets'

export class TicketError extends Error {
  constructor(message: string, public code: string, public status = 409, public extra: Record<string, unknown> = {}) { super(message) }
}

/** Live tickets: held (not run out), valid or checked in. */
export const ACTIVE_TICKET = ['HELD', 'CONFIRMED', 'USED'] as const

const MIN = 60_000
const HOUR = 3_600_000
const DAY = 86_400_000

export const endOf = (e: Pick<Event, 'startAt' | 'endAt'>) => e.endAt ?? new Date(e.startAt.getTime() + 6 * HOUR)

export function onSale(t: Pick<TicketType, 'salesStart' | 'salesEnd' | 'endedAt'>, now: Date): boolean {
  if (t.endedAt) return false
  if (t.salesStart && t.salesStart > now) return false
  if (t.salesEnd && t.salesEnd <= now) return false
  return true
}

/** Places anyone can hold right now (not counting sell-back tickets). */
export const freePlaces = (t: Pick<TicketType, 'quantity' | 'taken' | 'reserved'>) => Math.max(0, t.quantity - t.taken - t.reserved)

export const newQrSecret = () => crypto.randomBytes(16).toString('hex')

const REFUND_LINE: Record<Event['refundRule'], string> = {
  NONE: 'No refunds, unless the event is cancelled or changes a lot',
  DAYS_7: 'Full refund until 7 days before the start',
  HOURS_24: 'Full refund until 24 hours before the start',
}
export const refundLine = (e: Pick<Event, 'refundRule' | 'sellBack'>) => `${REFUND_LINE[e.refundRule]}${e.sellBack ? '. Sell back is on.' : '.'}`

// ── Releasing holds and the waitlist ─────────────────────────────────────

/**
 * Releases one hold: back on sale, nothing charged. A hold on a sell-back
 * ticket frees that ticket for the next buyer instead. A waitlist offer the
 * hold came from is used up.
 */
async function release(ticketId: string, now: Date, status: 'RELEASED' = 'RELEASED'): Promise<boolean> {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId } })
  if (!t || t.status !== 'HELD') return false
  const done = await prisma.$transaction(async tx => {
    const r = await tx.ticket.updateMany({ where: { id: t.id, status: 'HELD' }, data: { status, releasedAt: now, holdUntil: null } })
    if (!r.count) return false
    if (t.replacesId) await tx.ticket.updateMany({ where: { id: t.replacesId, sellBackHeldBy: t.id }, data: { sellBackHeldBy: null } })
    else if (t.typeId) await tx.$executeRaw`UPDATE "TicketType" SET "taken" = "taken" - 1 WHERE "id" = ${t.typeId} AND "taken" > 0`
    if (t.userId) await tx.eventWaitlist.updateMany({ where: { eventId: t.eventId, userId: t.userId, status: 'HOLDING' }, data: { status: 'PASSED' } })
    return true
  })
  if (done && t.typeId) await offerNext(t.typeId, now)
  return done
}

/** Holds that ran out go back on sale. */
export async function releaseExpiredHolds(now = new Date(), where: Prisma.TicketWhereInput = {}): Promise<number> {
  const held = await prisma.ticket.findMany({ where: { ...where, status: 'HELD', holdUntil: { lt: now } }, select: { id: true } })
  let n = 0
  for (const h of held) if (await release(h.id, now)) n++
  return n
}

/** Backing out of a hold before paying. */
export async function cancelHold(userId: string, ticketId: string, now = new Date()): Promise<void> {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { userId: true, status: true } })
  if (!t || t.userId !== userId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (t.status !== 'HELD') throw new TicketError('This ticket isn’t on hold', 'NOT_HELD')
  await release(ticketId, now)
}

/**
 * Offers places that came back to the waitlist, first come first served:
 * a free place is reserved for them (taken from public sale), a sell-back
 * ticket is marked as theirs, for 15 minutes.
 */
export async function offerNext(typeId: string, now = new Date()): Promise<number> {
  const type = await prisma.ticketType.findUnique({ where: { id: typeId }, include: { event: { select: { id: true, title: true, status: true, startAt: true } } } })
  if (!type || type.event.status !== 'LIVE' || type.event.startAt <= now) return 0
  const minutes = (await settings('tickets')).waitlistOfferMinutes
  let offered = 0
  for (;;) {
    const next = await prisma.eventWaitlist.findFirst({ where: { eventId: type.eventId, status: 'WAITING' }, orderBy: { createdAt: 'asc' } })
    if (!next) break
    const until = new Date(now.getTime() + minutes * MIN)
    const made = await prisma.$transaction(async tx => {
      // A free place first, then a ticket someone sold back.
      const free = await tx.$executeRaw`UPDATE "TicketType" SET "reserved" = "reserved" + 1 WHERE "id" = ${typeId} AND "taken" + "reserved" < "quantity"`
      let sellBackId: string | null = null
      if (!free) {
        const sb = await tx.ticket.findFirst({ where: { typeId, status: 'CONFIRMED', sellBackAt: { not: null }, sellBackHeldBy: null, sellBackOfferTo: null }, orderBy: { sellBackAt: 'asc' }, select: { id: true } })
        if (!sb) return false
        const c = await tx.ticket.updateMany({ where: { id: sb.id, sellBackHeldBy: null, sellBackOfferTo: null }, data: { sellBackOfferTo: next.id } })
        if (!c.count) return false
        sellBackId = sb.id
      }
      const e = await tx.eventWaitlist.updateMany({ where: { id: next.id, status: 'WAITING' }, data: { status: 'OFFERED', offerTypeId: typeId, offerSellBackId: sellBackId, offerUntil: until } })
      if (!e.count) throw new TicketError('Waitlist moved', 'RETRY')
      return true
    }).catch(err => { if (err instanceof TicketError) return null; throw err })
    if (made === null) continue
    if (!made) break
    offered++
    await notifyUser(next.userId, 'events', `waitlist:${next.id}:${until.getTime()}`, {
      title: `A ticket for ${type.event.title} is yours`,
      body: `${type.name} · it’s held for you for ${minutes} minutes`,
      url: `/events/${type.eventId}`,
    }).catch(() => {})
  }
  return offered
}

/** Offers that ran out pass to the next person. */
export async function expireOffers(now = new Date()): Promise<number> {
  const gone = await prisma.eventWaitlist.findMany({ where: { status: 'OFFERED', offerUntil: { lt: now } } })
  for (const o of gone) {
    await prisma.$transaction(async tx => {
      const r = await tx.eventWaitlist.updateMany({ where: { id: o.id, status: 'OFFERED' }, data: { status: 'PASSED' } })
      if (!r.count) return
      if (o.offerSellBackId) await tx.ticket.updateMany({ where: { id: o.offerSellBackId, sellBackOfferTo: o.id }, data: { sellBackOfferTo: null } })
      else if (o.offerTypeId) await tx.$executeRaw`UPDATE "TicketType" SET "reserved" = "reserved" - 1 WHERE "id" = ${o.offerTypeId} AND "reserved" > 0`
    })
    if (o.offerTypeId) await offerNext(o.offerTypeId, now)
  }
  return gone.length
}

export async function joinWaitlist(userId: string, eventId: string, now = new Date()) {
  const ev = await prisma.event.findUnique({ where: { id: eventId }, include: { types: true } })
  if (!ev || ev.status !== 'LIVE') throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (endOf(ev) <= now) throw new TicketError('This event is over', 'OVER', 410)
  const mine = await prisma.ticket.count({ where: { eventId, userId, status: { in: [...ACTIVE_TICKET] } } })
  if (mine) throw new TicketError('You already have a ticket', 'ONE_PER_EVENT')
  const sellable = ev.types.filter(t => t.kind !== 'TABLE' && onSale(t, now))
  if (sellable.some(t => freePlaces(t) > 0)) throw new TicketError('Tickets are still on sale', 'NOT_SOLD_OUT')
  return prisma.eventWaitlist.upsert({
    where: { eventId_userId: { eventId, userId } },
    create: { eventId, userId },
    update: { status: 'WAITING', offerTypeId: null, offerSellBackId: null, offerUntil: null, createdAt: now },
  })
}

export async function leaveWaitlist(userId: string, eventId: string, now = new Date()) {
  const e = await prisma.eventWaitlist.findUnique({ where: { eventId_userId: { eventId, userId } } })
  if (!e) return
  if (e.status === 'OFFERED') {
    // Pass the offer on straight away.
    await prisma.eventWaitlist.update({ where: { id: e.id }, data: { offerUntil: new Date(now.getTime() - 1) } })
    await expireOffers(now)
  }
  await prisma.eventWaitlist.updateMany({ where: { id: e.id, status: { in: ['WAITING', 'PASSED'] } }, data: { status: 'LEFT' } })
}

// ── Holding ──────────────────────────────────────────────────────────────

export interface HoldInput { typeId: string; source?: string | null }

/** Can this person buy tickets for this event at all? (18+, early access) */
async function checkBuyer(userId: string, ev: Event, now: Date) {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { lifetimePoints: true, dateOfBirth: true, ageConfirmedAt: true, idVerifiedAt: true, emailVerifiedAt: true } })
  if (!me) throw new TicketError('Log in to get tickets', 'AUTH', 401)
  if (!me.emailVerifiedAt) throw new TicketError('Confirm your email to get tickets', 'EMAIL_UNVERIFIED', 403)
  if (ev.adultOnly && !me.idVerifiedAt && !me.dateOfBirth && !me.ageConfirmedAt) throw new TicketError('This event is 18+. Add your date of birth first.', 'DOB_NEEDED', 403)
  if (ev.earlyAccessUntil && ev.earlyAccessUntil > now && !atLeast(me.lifetimePoints, 'INSIDER')) {
    throw new TicketError('Insider early access: tickets open to everyone soon', 'EARLY_ACCESS', 403, { opensAt: ev.earlyAccessUntil })
  }
}

/**
 * Holds one ticket for 10 minutes. Free tickets are confirmed straight away.
 * Sold out: SOLD_OUT, with waitlist: true when every type is gone.
 */
export async function holdTicket(userId: string, eventId: string, input: HoldInput, now = new Date()): Promise<Ticket> {
  const ev = await prisma.event.findUnique({ where: { id: eventId } })
  if (!ev || ev.status !== 'LIVE') throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (endOf(ev) <= now || ev.startAt <= now) throw new TicketError('This event has started', 'OVER', 410)
  if (ev.vendorId) {
    const v = await prisma.vendor.findUnique({ where: { id: ev.vendorId }, select: { state: true, name: true } })
    if (v && v.state !== 'LIVE') throw new TicketError(`${v.name} isn’t selling tickets on ETA right now.`, 'NOT_AVAILABLE', 403)
  }
  const type = await prisma.ticketType.findUnique({ where: { id: input.typeId } })
  if (!type || type.eventId !== eventId || type.kind === 'TABLE') throw new TicketError('Not found', 'NOT_FOUND', 404)
  await checkBuyer(userId, ev, now)
  if (type.priceCents > 0 && !paymentsLive()) throw new TicketError('Coming soon', 'COMING_SOON', 403)

  // My own hold that ran out shouldn't block me.
  await releaseExpiredHolds(now, { eventId, userId })
  const mine = await prisma.ticket.findFirst({ where: { eventId, userId, status: { in: [...ACTIVE_TICKET] } } })
  if (mine) throw new TicketError('You already have a ticket for this event', 'ONE_PER_EVENT', 409, { ticketId: mine.id })
  await releaseExpiredHolds(now, { typeId: type.id })

  const offer = await prisma.eventWaitlist.findFirst({ where: { eventId, userId, status: 'OFFERED', offerUntil: { gt: now }, offerTypeId: type.id } })
  if (!offer && !onSale(type, now)) throw new TicketError(type.salesEnd && type.salesEnd <= now ? `${type.name} has ended` : `${type.name} isn’t on sale yet`, 'NOT_ON_SALE')

  const holdMinutes = (await settings('tickets')).holdMinutes
  const holdUntil = new Date(now.getTime() + holdMinutes * MIN)
  let ticket: Ticket
  try {
    ticket = await prisma.$transaction(async tx => {
      let replacesId: string | null = null
      let claimed = false
      if (offer) {
        if (offer.offerSellBackId) {
          const c = await tx.ticket.updateMany({ where: { id: offer.offerSellBackId, sellBackOfferTo: offer.id, sellBackHeldBy: null, status: 'CONFIRMED' }, data: { sellBackOfferTo: null, sellBackHeldBy: 'pending' } })
          if (c.count) { replacesId = offer.offerSellBackId; claimed = true }
        } else {
          claimed = (await tx.$executeRaw`UPDATE "TicketType" SET "taken" = "taken" + 1, "reserved" = "reserved" - 1 WHERE "id" = ${type.id} AND "reserved" > 0`) > 0
        }
        if (claimed) await tx.eventWaitlist.update({ where: { id: offer.id }, data: { status: 'HOLDING' } })
      }
      if (!claimed) {
        claimed = (await tx.$executeRaw`UPDATE "TicketType" SET "taken" = "taken" + 1 WHERE "id" = ${type.id} AND "endedAt" IS NULL AND "taken" + "reserved" < "quantity"`) > 0
      }
      if (!claimed) {
        // A ticket someone sold back, not offered to the waitlist.
        const rows = await tx.$queryRaw<{ id: string }[]>`
          UPDATE "Ticket" SET "sellBackHeldBy" = 'pending' WHERE "id" = (
            SELECT "id" FROM "Ticket" WHERE "typeId" = ${type.id} AND "status" = 'CONFIRMED' AND "sellBackAt" IS NOT NULL
              AND "sellBackHeldBy" IS NULL AND "sellBackOfferTo" IS NULL ORDER BY "sellBackAt" LIMIT 1 FOR UPDATE SKIP LOCKED
          ) RETURNING "id"`
        if (rows.length) { replacesId = rows[0].id; claimed = true }
      }
      if (!claimed) throw new TicketError('Sold out', 'SOLD_OUT')
      const made = await tx.ticket.create({
        data: {
          eventId, userId, typeId: type.id, quantity: 1, status: 'HELD', holdUntil, replacesId,
          priceCents: type.priceCents, unitPrice: type.priceCents / 100, totalPrice: type.priceCents / 100,
          code: ticketCode(), qrSecret: newQrSecret(), source: input.source ?? null,
        },
      })
      if (replacesId) await tx.ticket.update({ where: { id: replacesId }, data: { sellBackHeldBy: made.id } })
      return made
      // A rush of buyers queues for a connection rather than failing.
    }, { maxWait: 30_000, timeout: 30_000 })
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new TicketError('You already have a ticket for this event', 'ONE_PER_EVENT')
    if (err instanceof TicketError && err.code === 'SOLD_OUT') {
      const types = await prisma.ticketType.findMany({ where: { eventId, kind: { not: 'TABLE' } } })
      const anyLeft = types.some(t => onSale(t, now) && freePlaces(t) > 0)
      throw new TicketError(anyLeft ? `${type.name} is sold out` : 'Sold out', 'SOLD_OUT', 409, { waitlist: !anyLeft })
    }
    throw err
  }
  if (ticket.priceCents === 0) return payTicket(userId, ticket.id, {}, now)
  return ticket
}

// ── Paying ───────────────────────────────────────────────────────────────

export interface PayInput { promoCode?: string | null }

/** What a promo code takes off this ticket, in cents (0 when it doesn't apply). */
export function promoDiscount(promo: { amountCents: number | null; percentBps: number | null; typeIds: string[] }, typeId: string, priceCents: number): number {
  if (promo.typeIds.length && !promo.typeIds.includes(typeId)) return 0
  const off = promo.amountCents ?? Math.floor((priceCents * (promo.percentBps ?? 0)) / 10_000)
  return Math.max(0, Math.min(priceCents, off))
}

/**
 * Pays for a held ticket from the wallet: the ticket price minus any promo
 * code, nothing added. A failed payment makes no ticket; the hold runs out
 * as normal. A bought sell-back ticket refunds the person who sold it back.
 */
export async function payTicket(userId: string, ticketId: string, input: PayInput = {}, now = new Date()): Promise<Ticket> {
  const held = await prisma.ticket.findUnique({ where: { id: ticketId }, include: { event: true, type: true } })
  if (!held || held.userId !== userId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (held.status !== 'HELD') throw new TicketError(held.status === 'RELEASED' ? 'Your hold ran out' : 'This ticket is already paid', held.status === 'RELEASED' ? 'HOLD_EXPIRED' : 'PAID')
  if (!held.holdUntil || held.holdUntil <= now) {
    await release(held.id, now)
    throw new TicketError('Your hold ran out. The ticket went back on sale.', 'HOLD_EXPIRED', 410)
  }
  const ev = held.event
  let paid: Ticket
  try {
    paid = await prisma.$transaction(async tx => {
      let discount = 0
      let promoId: string | null = null
      if (input.promoCode && held.priceCents > 0) {
        const promo = await tx.promoCode.findUnique({ where: { eventId_code: { eventId: ev.id, code: input.promoCode.trim().toUpperCase() } } })
        if (!promo) throw new TicketError('That code isn’t valid for this event', 'BAD_PROMO', 400)
        discount = promoDiscount(promo, held.typeId!, held.priceCents)
        if (!discount) throw new TicketError('That code doesn’t apply to this ticket', 'BAD_PROMO', 400)
        const used = promo.maxUses === null
          ? await tx.promoCode.updateMany({ where: { id: promo.id }, data: { uses: { increment: 1 } } })
          : await tx.promoCode.updateMany({ where: { id: promo.id, uses: { lt: promo.maxUses } }, data: { uses: { increment: 1 } } })
        if (!used.count) throw new TicketError('That code has been used up', 'PROMO_USED_UP')
        promoId = promo.id
      }
      const cents = held.priceCents - discount
      const payment = cents > 0
        ? await payFromWallet(tx, { userId, amount: cents / 100, description: `${ev.title} · ${held.type?.name ?? 'Ticket'}`, vendorId: ev.vendorId })
        : null
      const r = await tx.ticket.updateMany({
        where: { id: held.id, status: 'HELD' },
        data: { status: 'CONFIRMED', holdUntil: null, discountCents: discount, paidCents: cents, totalPrice: cents / 100, promoCodeId: promoId, transactionId: payment?.id ?? null, tripId: await tripCovering(userId, jmDay(ev.startAt)) },
      })
      if (!r.count) throw new TicketError('Your hold ran out', 'HOLD_EXPIRED', 410)
      // Points like any wallet payment; free tickets earn nothing.
      if (cents > 0) await earn(tx, { userId, reason: 'ticket', points: Math.floor(cents / 100) * EARN.bookingPerDollar, sourceType: 'ticket', sourceId: held.id, city: ev.city, vendorId: ev.vendorId })
      await tx.eventWaitlist.updateMany({ where: { eventId: ev.id, userId, status: { in: ['HOLDING', 'OFFERED'] } }, data: { status: 'BOUGHT' } })
      // A sell-back ticket: the person who sold it back gets a full refund.
      if (held.replacesId) {
        const old = await tx.ticket.findUnique({ where: { id: held.replacesId } })
        if (old && old.status === 'CONFIRMED') await refundInTx(tx, old, old.paidCents, 'Sold back', now)
      }
      return tx.ticket.findUniqueOrThrow({ where: { id: held.id } })
    })
  } catch (err) {
    if (err instanceof WalletError) throw new TicketError('Not enough in your ETA Wallet. Top up to finish.', 'INSUFFICIENT_FUNDS', 402)
    throw err
  }
  const when = formatJm(ev.startAt)
  await notifyUser(userId, 'bookings', `ticket:${paid.id}:confirmed`, { title: `Ticket: ${ev.title}`, body: `${when} · ${held.type?.name ?? 'Ticket'}`, url: `/tickets/${paid.id}` }).catch(() => {})
  if (held.replacesId) {
    const old = await prisma.ticket.findUnique({ where: { id: held.replacesId }, select: { userId: true } })
    if (old?.userId) await notifyUser(old.userId, 'bookings', `ticket:${held.replacesId}:sold_back`, { title: 'Your ticket sold', body: `${ev.title}: the full price is back in your wallet.`, url: '/wallet' }).catch(() => {})
  }
  return paid
}

// ── Refunds ──────────────────────────────────────────────────────────────

/**
 * Refunds a ticket to the wallet, once, and takes back the points it
 * earned. A normal refund puts the place back on sale (the caller offers it
 * to the waitlist); a sold-back ticket's place has already gone to the buyer.
 */
async function refundInTx(tx: TxClient, t: Ticket, cents: number, why: string, now: Date): Promise<boolean> {
  const r = await tx.ticket.updateMany({ where: { id: t.id, status: { in: ['CONFIRMED', 'USED', 'UNUSED'] } }, data: { status: 'REFUNDED', refundedAt: now, refundCents: cents, refundAmount: cents / 100, cancelledAt: now, sellBackAt: null, sellBackHeldBy: null, sellBackOfferTo: null } })
  if (!r.count) return false
  if (cents > 0 && t.userId) {
    await tx.user.update({ where: { id: t.userId }, data: { walletBalance: { increment: cents / 100 } } })
    const ev = await tx.event.findUnique({ where: { id: t.eventId }, select: { title: true, vendorId: true } })
    await tx.transaction.create({ data: { userId: t.userId, vendorId: ev?.vendorId ?? null, amount: cents / 100, type: 'REFUND', status: 'COMPLETED', rail: 'ETA Wallet', description: `Refund · ${ev?.title ?? 'Ticket'} (${why})` } })
  }
  if (t.userId) {
    const earned = await tx.pointsLedger.findFirst({ where: { userId: t.userId, reason: 'ticket', sourceId: t.id, kind: 'earn' }, select: { points: true } })
    const take = earned && t.paidCents > 0 ? Math.floor((earned.points * cents) / t.paidCents) : 0
    if (take > 0) {
      const made = await tx.pointsLedger.createMany({ data: [{ userId: t.userId, points: -take, kind: 'refund', reason: 'ticket_refund', sourceType: 'ticket', sourceId: t.id }], skipDuplicates: true })
      if (made.count) await tx.user.update({ where: { id: t.userId }, data: { points: { decrement: take } } })
    }
  }
  return true
}

/** Refunds and puts the place back on sale. Returns the cents refunded (0 when it was already refunded). */
export async function refundTicket(ticketId: string, why: string, now = new Date(), cents?: number): Promise<number> {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId } })
  if (!t) return 0
  const amount = cents ?? t.paidCents
  const done = await prisma.$transaction(async tx => {
    // A pending sell-back buyer loses their claim; their hold is released.
    if (t.sellBackHeldBy && t.sellBackHeldBy !== 'pending') await tx.ticket.updateMany({ where: { id: t.sellBackHeldBy, status: 'HELD' }, data: { status: 'RELEASED', releasedAt: now, holdUntil: null } })
    if (t.sellBackOfferTo) await tx.eventWaitlist.updateMany({ where: { id: t.sellBackOfferTo, status: 'OFFERED' }, data: { status: 'WAITING', offerUntil: null, offerSellBackId: null, offerTypeId: null } })
    const ok = await refundInTx(tx, t, amount, why, now)
    if (ok && t.typeId) await tx.$executeRaw`UPDATE "TicketType" SET "taken" = "taken" - 1 WHERE "id" = ${t.typeId} AND "taken" > 0`
    return ok
  })
  if (done && t.typeId) await offerNext(t.typeId, now)
  return done ? amount : 0
}

/** Whether the guest can get a refund now, and why (the refund rule, or a big change). */
export async function refundable(t: Pick<Ticket, 'id' | 'status' | 'createdAt' | 'eventId'>, now = new Date()): Promise<{ ok: boolean; reason: string }> {
  if (t.status !== 'CONFIRMED') return { ok: false, reason: 'This ticket can’t be refunded' }
  const ev = await prisma.event.findUniqueOrThrow({ where: { id: t.eventId }, include: { changes: { where: { kind: 'BIG' } } } })
  if (ev.status === 'CANCELLED') return { ok: true, reason: 'The event was cancelled' }
  const big = ev.changes.find(c => c.refundUntil && c.refundUntil > now && c.createdAt > t.createdAt)
  if (big) return { ok: true, reason: `The event changed: ${big.what}` }
  const before = ev.startAt.getTime() - now.getTime()
  if (ev.refundRule === 'DAYS_7' && before >= 7 * DAY) return { ok: true, reason: REFUND_LINE.DAYS_7 }
  if (ev.refundRule === 'HOURS_24' && before >= 24 * HOUR) return { ok: true, reason: REFUND_LINE.HOURS_24 }
  return { ok: false, reason: `${REFUND_LINE[ev.refundRule]}.${ev.sellBack ? ' You can Sell back instead.' : ''}` }
}

/** The guest asks for a refund under the event's rule. */
export async function requestRefund(userId: string, ticketId: string, now = new Date()): Promise<number> {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId } })
  if (!t || t.userId !== userId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  const can = await refundable(t, now)
  if (!can.ok) throw new TicketError(can.reason, 'NO_REFUND')
  return refundTicket(t.id, 'refund', now)
}

/** Sell back: the ticket goes to the waitlist first, then back on sale at the same price. */
export async function sellBack(userId: string, ticketId: string, now = new Date()) {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId }, include: { event: true } })
  if (!t || t.userId !== userId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (!t.event.sellBack) throw new TicketError('The promoter hasn’t turned on Sell back for this event', 'NO_SELL_BACK')
  if (t.status !== 'CONFIRMED' || !t.typeId) throw new TicketError('This ticket can’t be sold back', 'NOT_VALID')
  if (t.event.startAt <= now) throw new TicketError('The event has started', 'OVER', 410)
  await prisma.ticket.updateMany({ where: { id: t.id, status: 'CONFIRMED', sellBackAt: null }, data: { sellBackAt: now } })
  await offerNext(t.typeId, now)
  return prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })
}

/** Changed your mind: keep the ticket, if nobody is buying it right now. */
export async function keepTicket(userId: string, ticketId: string) {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId } })
  if (!t || t.userId !== userId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  const r = await prisma.ticket.updateMany({ where: { id: t.id, sellBackHeldBy: null, sellBackOfferTo: null }, data: { sellBackAt: null } })
  if (!r.count) throw new TicketError('Someone is buying it right now', 'BUYING')
}

// ── Sending on ───────────────────────────────────────────────────────────

/** Sends a ticket to another ETA user, up to 2 hours before. New holder, new code: the old QR stops at once. */
export async function sendTicket(fromUserId: string, ticketId: string, toUserId: string, now = new Date()) {
  const t = await prisma.ticket.findUnique({ where: { id: ticketId }, include: { event: { select: { startAt: true, title: true } } } })
  if (!t || t.userId !== fromUserId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (t.status !== 'CONFIRMED') throw new TicketError('This ticket can’t be sent', 'NOT_VALID')
  if (t.sellBackHeldBy || t.sellBackOfferTo) throw new TicketError('Someone is buying this ticket right now', 'BUYING')
  const hours = (await settings('tickets')).transferUntilHoursBefore
  if (t.event.startAt.getTime() - now.getTime() < hours * HOUR) throw new TicketError(`Tickets can be sent until ${hours} hours before the start`, 'TOO_LATE')
  if (toUserId === fromUserId) throw new TicketError('That’s you', 'SELF', 400)
  const has = await prisma.ticket.count({ where: { eventId: t.eventId, userId: toUserId, status: { in: [...ACTIVE_TICKET] } } })
  if (has) throw new TicketError('They already have a ticket for this event', 'HAS_TICKET')
  try {
    const r = await prisma.ticket.updateMany({
      where: { id: t.id, userId: fromUserId, status: 'CONFIRMED' },
      data: { userId: toUserId, code: ticketCode(), qrSecret: newQrSecret(), sellBackAt: null, tripId: await tripCovering(toUserId, jmDay(t.event.startAt)) },
    })
    if (!r.count) throw new TicketError('This ticket can’t be sent', 'NOT_VALID')
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new TicketError('They already have a ticket for this event', 'HAS_TICKET')
    throw err
  }
  await notifyUser(toUserId, 'bookings', `ticket:${t.id}:to:${toUserId}`, { title: `A ticket for ${t.event.title}`, body: 'It’s in your tickets now.', url: `/tickets/${t.id}` }).catch(() => {})
  return prisma.ticket.findUniqueOrThrow({ where: { id: t.id } })
}

// ── Tables ───────────────────────────────────────────────────────────────

/** One person reserves and pays for a table. Everyone on it buys their own entry. */
export async function reserveTable(userId: string, eventId: string, typeId: string, now = new Date()) {
  const ev = await prisma.event.findUnique({ where: { id: eventId } })
  const type = await prisma.ticketType.findUnique({ where: { id: typeId } })
  if (!ev || ev.status !== 'LIVE' || !type || type.eventId !== eventId || type.kind !== 'TABLE') throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (ev.startAt <= now) throw new TicketError('This event has started', 'OVER', 410)
  if (!onSale(type, now)) throw new TicketError(`${type.name} isn’t on sale`, 'NOT_ON_SALE')
  await checkBuyer(userId, ev, now)
  if (type.priceCents > 0 && !paymentsLive()) throw new TicketError('Coming soon', 'COMING_SOON', 403)
  try {
    return await prisma.$transaction(async tx => {
      const got = await tx.$executeRaw`UPDATE "TicketType" SET "taken" = "taken" + 1 WHERE "id" = ${type.id} AND "taken" + "reserved" < "quantity"`
      if (!got) throw new TicketError('No tables left', 'SOLD_OUT')
      const pay = type.priceCents > 0 ? await payFromWallet(tx, { userId, amount: type.priceCents / 100, description: `${ev.title} · ${type.name}`, vendorId: ev.vendorId }) : null
      const table = await tx.eventTable.create({ data: { eventId, typeId, ownerId: userId, paidCents: type.priceCents, transactionId: pay?.id ?? null } })
      if (type.priceCents > 0) await earn(tx, { userId, reason: 'ticket', points: Math.floor(type.priceCents / 100) * EARN.bookingPerDollar, sourceType: 'table', sourceId: table.id, city: ev.city, vendorId: ev.vendorId })
      return table
    })
  } catch (err) {
    if (err instanceof WalletError) throw new TicketError('Not enough in your ETA Wallet. Top up to finish.', 'INSUFFICIENT_FUNDS', 402)
    throw err
  }
}

/** The table owner adds people from their trip crew. */
export async function addToTable(userId: string, tableId: string, userIds: string[]) {
  const table = await prisma.eventTable.findUnique({ where: { id: tableId }, include: { type: true, event: { select: { title: true } } } })
  if (!table || table.ownerId !== userId || table.status !== 'RESERVED') throw new TicketError('Not found', 'NOT_FOUND', 404)
  const crew = await prisma.tripMember.findMany({
    where: { userId: { in: userIds }, status: { notIn: ['left', 'removed'] }, trip: { state: { in: ['UPCOMING', 'ACTIVE'] }, members: { some: { userId, status: { notIn: ['left', 'removed'] } } } } },
    select: { userId: true },
  })
  const ok = new Set(crew.map(c => c.userId!))
  const bad = userIds.filter(id => !ok.has(id))
  if (bad.length) throw new TicketError('You can add people from your trip crew', 'NOT_CREW', 400, { userIds: bad })
  const members = Array.from(new Set([...table.members, ...userIds])).filter(id => id !== userId)
  const size = table.type.tableSize ?? 99
  if (members.length + 1 > size) throw new TicketError(`This table seats ${size}`, 'TABLE_FULL')
  for (const id of userIds) await notifyUser(id, 'events', `table:${table.id}:${id}`, { title: `You’re on a table for ${table.event.title}`, body: 'Get your own entry ticket to go.', url: `/events/${table.eventId}` }).catch(() => {})
  return prisma.eventTable.update({ where: { id: tableId }, data: { members } })
}

/** The table a ticket holder sits at, if any. */
export async function tableFor(userId: string, eventId: string) {
  return prisma.eventTable.findFirst({ where: { eventId, status: 'RESERVED', OR: [{ ownerId: userId }, { members: { has: userId } }] }, include: { type: { select: { name: true } } } })
}

// ── Views ────────────────────────────────────────────────────────────────

/** What the event page needs for Get tickets. Prices are the price paid. */
export async function ticketsView(eventId: string, userId: string | null, now = new Date()) {
  const ev = await prisma.event.findUnique({ where: { id: eventId }, include: { types: { orderBy: [{ sort: 'asc' }, { priceCents: 'asc' }] } } })
  if (!ev) return null
  await releaseExpiredHolds(now, { eventId })
  const types = ev.types
    .filter(t => !t.endedAt && !(t.salesEnd && t.salesEnd <= now) && !(t.kind === 'EARLY_BIRD' && t.taken >= t.quantity))
    .map(t => ({ id: t.id, name: t.name, kind: t.kind, description: t.description, priceCents: t.priceCents, tableSize: t.tableSize, onSale: onSale(t, now), opensAt: t.salesStart && t.salesStart > now ? t.salesStart : null, left: freePlaces(t), soldOut: freePlaces(t) === 0 }))
  const sellable = types.filter(t => t.kind !== 'TABLE')
  const soldOut = sellable.length > 0 && sellable.every(t => t.soldOut || !t.onSale)
  const lowest = sellable.length ? Math.min(...sellable.map(t => t.priceCents)) : null
  const mine = userId ? await prisma.ticket.findFirst({ where: { eventId, userId, status: { in: [...ACTIVE_TICKET] } }, select: { id: true, status: true, holdUntil: true, typeId: true } }) : null
  const wait = userId ? await prisma.eventWaitlist.findUnique({ where: { eventId_userId: { eventId, userId } } }) : null
  let crewGoing: { userId: string; name: string }[] = []
  if (userId) {
    const trips = await prisma.trip.findMany({ where: { state: { in: ['UPCOMING', 'ACTIVE'] }, members: { some: { userId, status: { notIn: ['left', 'removed'] } } } }, select: { members: { where: { status: { notIn: ['left', 'removed'] } }, select: { userId: true } } } })
    const crewIds = Array.from(new Set(trips.flatMap(t => t.members.map(m => m.userId)).filter((id): id is string => Boolean(id) && id !== userId)))
    if (crewIds.length) {
      const going = await prisma.ticket.findMany({ where: { eventId, userId: { in: crewIds }, status: { in: ['CONFIRMED', 'USED'] } }, select: { user: { select: { id: true, name: true } } } })
      crewGoing = going.filter(g => g.user).map(g => ({ userId: g.user!.id, name: g.user!.name.split(' ')[0] }))
    }
  }
  return {
    noTicket: ev.noTicket,
    types,
    lowestPriceCents: lowest,
    soldOut,
    refundLine: refundLine(ev),
    holdMinutes: (await settings('tickets')).holdMinutes,
    earlyAccessUntil: ev.earlyAccessUntil && ev.earlyAccessUntil > now ? ev.earlyAccessUntil : null,
    mine,
    waitlist: wait ? { status: wait.status, offerUntil: wait.status === 'OFFERED' ? wait.offerUntil : null, offerTypeId: wait.offerTypeId } : null,
    crewGoing,
  }
}

/** Marks tickets for events that ended without a scan as Unused (the promoter is paid for them; no refund). */
export async function markUnused(now = new Date()): Promise<number> {
  const over = await prisma.event.findMany({ where: { status: 'LIVE', OR: [{ endAt: { lt: now } }, { endAt: null, startAt: { lt: new Date(now.getTime() - 6 * HOUR) } }] }, select: { id: true } })
  if (!over.length) return 0
  const r = await prisma.ticket.updateMany({ where: { eventId: { in: over.map(e => e.id) }, status: 'CONFIRMED' }, data: { status: 'UNUSED', sellBackAt: null } })
  return r.count
}

/** The cron: holds that ran out, waitlist offers that ran out, events that ended. */
export async function runTicketJobs(now = new Date()) {
  const released = await releaseExpiredHolds(now)
  const offersPassed = await expireOffers(now)
  const unused = await markUnused(now)
  return { released, offersPassed, unused }
}

/**
 * A ticket as its holder sees it. Fixed QR: the code from the moment of
 * buying (it can go in Apple and Google Wallet). Live QR: the secret the app
 * makes a new code from every 30 seconds, from 24 hours before the start.
 */
export async function ticketView(userId: string, ticketId: string, now = new Date()) {
  const t = await prisma.ticket.findUnique({
    where: { id: ticketId },
    include: { type: { select: { name: true } }, event: { select: { id: true, title: true, venueName: true, startAt: true, endAt: true, qrMode: true, adultOnly: true, refundRule: true, sellBack: true, imageUrl: true } }, user: { select: { name: true, idVerifiedAt: true, idPhotoUrl: true } } },
  })
  if (!t || t.userId !== userId) return null
  const cfg = await settings('tickets')
  const valid = t.status === 'CONFIRMED' || t.status === 'USED'
  const liveFrom = new Date(t.event.startAt.getTime() - cfg.liveQrShownHoursBefore * HOUR)
  const qr = !valid || now > endOf(t.event)
    ? null
    : t.event.qrMode === 'LIVE' && t.typeId
      ? (now >= liveFrom ? { mode: 'LIVE' as const, secret: t.qrSecret, rotateSeconds: cfg.liveQrRotateSeconds } : { mode: 'LIVE' as const, availableAt: liveFrom })
      : { mode: 'FIXED' as const, payload: `ETA-TK.${t.code}`, code: t.code, addToWallet: true }
  const verified18 = Boolean(t.event.adultOnly && t.user?.idVerifiedAt)
  const table = await tableFor(userId, t.eventId)
  return {
    id: t.id, status: t.status, event: t.event, type: t.type?.name ?? 'General', holder: t.user?.name ?? t.guestName,
    priceCents: t.priceCents, paidCents: t.paidCents, holdUntil: t.status === 'HELD' ? t.holdUntil : null,
    qr, warning: 'This ticket gets one person in. Don’t share a picture of it.',
    verified18, verifiedPhotoUrl: verified18 ? t.user!.idPhotoUrl : null,
    table: table ? { id: table.id, name: table.type.name, owner: table.ownerId === userId } : null,
    refundLine: refundLine(t.event), sellBackAt: t.sellBackAt,
  }
}
