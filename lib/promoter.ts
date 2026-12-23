// lib/promoter.ts — the promoter's side of events (Spec 5): setting up an
// event and its ticket types, changes (big or small), cancelling, promo
// codes, the guest list, sales and getting paid.
//
// Ticket money is held by ETA until the event has happened. After it, the
// normal vendor payout applies: held 7 days, paid the next Monday, minus
// ETA's 5%. Refunded tickets are never paid out. Early payouts (larger
// promoters, ETA decides) never pass 50% of that event's sales. The payout
// itself is sent by Stage 7's payouts; this works out what's owed and when.
import type { Event, Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { notifyUser } from '@/lib/notify'
import { addJmDays, formatJm, jmAt, jmDay, jmDayEnd, jmDayStart, nextJmWeekday } from '@/lib/jm-time'
import { ticketCode } from '@/lib/tickets'
import { endOf, newQrSecret, refundTicket, TicketError } from '@/lib/event-tickets'

const HOUR = 3_600_000
const DAY = 86_400_000

async function ownEvent(vendorId: string, eventId: string) {
  const ev = await prisma.event.findUnique({ where: { id: eventId }, include: { types: true } })
  if (!ev || ev.vendorId !== vendorId) throw new TicketError('Not one of your events', 'NOT_FOUND', 404)
  return ev
}

const soldCount = (eventId: string, typeId?: string) =>
  prisma.ticket.count({ where: { eventId, ...(typeId ? { typeId } : {}), status: { in: ['HELD', 'CONFIRMED', 'USED', 'UNUSED', 'REFUNDED'] } } })

// ── Setting up ───────────────────────────────────────────────────────────

export interface TypeInput {
  name: string
  kind: 'FREE' | 'PAID' | 'EARLY_BIRD' | 'VIP' | 'TABLE'
  description?: string | null
  priceCents: number
  quantity: number
  salesStart?: Date | null
  salesEnd?: Date | null
  tableSize?: number | null
  rank?: number
}

export interface EventInput {
  title: string
  description: string
  venueName: string
  lat?: number | null
  lng?: number | null
  city: Event['city']
  startAt: Date
  endAt: Date
  imageUrl?: string | null
  videos?: string[]
  photos?: string[]
  adultOnly?: boolean
  refundRule?: Event['refundRule']
  sellBack?: boolean
  reentry?: boolean
  qrMode?: Event['qrMode']
  noTicket?: boolean
  earlyAccessUntil?: Date | null
  venueVendorId?: string | null
  types?: TypeInput[]
}

function checkType(t: TypeInput) {
  if (t.kind === 'FREE' && t.priceCents !== 0) throw new TicketError('A free ticket costs nothing', 'BAD_TYPE', 400)
  if (t.kind !== 'FREE' && t.priceCents <= 0) throw new TicketError('Set a price', 'BAD_TYPE', 400)
  if (t.kind === 'TABLE' && !t.tableSize) throw new TicketError('Say how many people sit at a table', 'BAD_TYPE', 400)
  if (t.salesStart && t.salesEnd && t.salesEnd <= t.salesStart) throw new TicketError('Sales end before they start', 'BAD_TYPE', 400)
}

/**
 * A new event goes to ETA to be checked before it's published. The
 * promoter's business has to be approved first.
 */
export async function createEvent(vendorId: string, input: EventInput, now = new Date()) {
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true, state: true } })
  if (v.state !== 'LIVE' && v.state !== 'APPROVED') throw new TicketError('ETA approves promoters before their first event goes live', 'NOT_APPROVED', 403)
  if (input.endAt <= input.startAt) throw new TicketError('The end is before the start', 'BAD_DATES', 400)
  if (input.startAt <= now) throw new TicketError('The start has passed', 'BAD_DATES', 400)
  if (!input.noTicket && !input.types?.length) throw new TicketError('Add at least one ticket type, or choose Free, no ticket needed', 'NO_TYPES', 400)
  if (!input.imageUrl && !input.videos?.length && !input.photos?.length) throw new TicketError('Add at least one video or photo', 'NO_MEDIA', 400)
  input.types?.forEach(checkType)
  const cfg = await settings('tickets')
  const prices = (input.types ?? []).filter(t => t.kind !== 'TABLE').map(t => t.priceCents)
  return prisma.event.create({
    data: {
      title: input.title, promoterName: v.name, description: input.description, venueName: input.venueName, lat: input.lat ?? null, lng: input.lng ?? null,
      city: input.city, startAt: input.startAt, endAt: input.endAt, imageUrl: input.imageUrl ?? input.photos?.[0] ?? null, videoUrl: input.videos?.[0] ?? null,
      videos: input.videos ?? [], photos: input.photos ?? [], adultOnly: input.adultOnly ?? false,
      refundRule: input.refundRule ?? 'NONE', sellBack: input.sellBack ?? true, reentry: input.reentry ?? false, qrMode: input.qrMode ?? cfg.defaultQrMode,
      noTicket: input.noTicket ?? false, isFree: input.noTicket || (prices.length > 0 && prices.every(p => p === 0)), price: prices.length ? Math.min(...prices) / 100 : null,
      inAppTickets: !input.noTicket, earlyAccessUntil: input.earlyAccessUntil ?? null,
      vendorId, status: 'IN_REVIEW', submittedAt: now,
      types: { create: (input.types ?? []).map((t, i) => ({ name: t.name, kind: t.kind, description: t.description ?? null, priceCents: t.priceCents, quantity: t.quantity, salesStart: t.salesStart ?? null, salesEnd: t.salesEnd ?? null, tableSize: t.tableSize ?? null, rank: t.rank ?? (t.kind === 'VIP' ? 1 : 0), sort: i })) },
    },
    include: { types: true },
  })
}

/** ETA checks the event and publishes it. */
export async function approveEvent(eventId: string, now = new Date()) {
  const ev = await prisma.event.findUnique({ where: { id: eventId }, include: { vendor: { select: { state: true } } } })
  if (!ev) throw new TicketError('Not found', 'NOT_FOUND', 404)
  if (ev.vendor && ev.vendor.state !== 'LIVE') throw new TicketError('The promoter isn’t live on ETA yet', 'NOT_APPROVED')
  const r = await prisma.event.updateMany({ where: { id: eventId, status: 'IN_REVIEW' }, data: { status: 'LIVE', approvedAt: now } })
  if (!r.count) throw new TicketError('This event isn’t waiting for a check', 'BAD_STATE')
  return prisma.event.findUniqueOrThrow({ where: { id: eventId } })
}

export async function addType(vendorId: string, eventId: string, t: TypeInput) {
  const ev = await ownEvent(vendorId, eventId)
  if (ev.status === 'CANCELLED') throw new TicketError('This event is cancelled', 'CANCELLED')
  checkType(t)
  return prisma.ticketType.create({ data: { eventId, name: t.name, kind: t.kind, description: t.description ?? null, priceCents: t.priceCents, quantity: t.quantity, salesStart: t.salesStart ?? null, salesEnd: t.salesEnd ?? null, tableSize: t.tableSize ?? null, rank: t.rank ?? (t.kind === 'VIP' ? 1 : 0), sort: ev.types.length } })
}

/**
 * Once a ticket is sold, its type's price can't change and its place can't
 * be lowered; the number available can't drop below what's taken. A type
 * can be ended early.
 */
export async function updateType(vendorId: string, eventId: string, typeId: string, patch: Partial<TypeInput> & { end?: boolean }, now = new Date()) {
  await ownEvent(vendorId, eventId)
  const t = await prisma.ticketType.findUnique({ where: { id: typeId } })
  if (!t || t.eventId !== eventId) throw new TicketError('Not found', 'NOT_FOUND', 404)
  const sold = await soldCount(eventId, typeId) + (await prisma.eventTable.count({ where: { typeId } }))
  if (sold) {
    if (patch.priceCents !== undefined && patch.priceCents !== t.priceCents) throw new TicketError('Tickets of this type are sold, so its price can’t change. Add a new type instead.', 'PRICE_LOCKED')
    if (patch.rank !== undefined && patch.rank < t.rank) throw new TicketError('A sold ticket’s place can’t be lowered', 'RANK_LOCKED')
    if (patch.kind !== undefined && patch.kind !== t.kind) throw new TicketError('A sold type can’t change kind', 'KIND_LOCKED')
  }
  if (patch.quantity !== undefined && patch.quantity < t.taken + t.reserved) throw new TicketError(`${t.taken + t.reserved} are already taken`, 'BELOW_TAKEN')
  const data: Prisma.TicketTypeUpdateInput = {}
  for (const k of ['name', 'description', 'priceCents', 'quantity', 'salesStart', 'salesEnd', 'tableSize', 'rank', 'kind'] as const) if (patch[k] !== undefined) (data as Record<string, unknown>)[k] = patch[k]
  if (patch.end) data.endedAt = now
  return prisma.ticketType.update({ where: { id: typeId }, data })
}

/** A type that has never sold can be removed. */
export async function removeType(vendorId: string, eventId: string, typeId: string) {
  await ownEvent(vendorId, eventId)
  const sold = await soldCount(eventId, typeId) + (await prisma.ticketType.findUnique({ where: { id: typeId }, select: { taken: true } }).then(t => t?.taken ?? 0))
  if (sold) throw new TicketError('This type has sold, so it can’t be removed. End it instead.', 'SOLD')
  await prisma.ticketType.delete({ where: { id: typeId } })
}

// ── Changes ──────────────────────────────────────────────────────────────

export interface EventPatch {
  title?: string
  description?: string
  venueName?: string
  lat?: number | null
  lng?: number | null
  startAt?: Date
  endAt?: Date
  imageUrl?: string | null
  videos?: string[]
  photos?: string[]
  refundRule?: Event['refundRule']
  sellBack?: boolean
  reentry?: boolean
  qrMode?: Event['qrMode']
  earlyAccessUntil?: Date | null
  /** The headliner pulled out: a big change. */
  headlinerOut?: boolean
  /** A lineup addition: a small change. */
  lineupAdded?: string
}

/** Big: new date, new venue, or the headliner pulls out. Small: the start moved an hour or less, media, the lineup grows. */
export function classifyChange(ev: Pick<Event, 'startAt' | 'venueName' | 'lat' | 'lng'>, p: EventPatch): { kind: 'BIG' | 'SMALL' | null; what: string[] } {
  const big: string[] = []
  const small: string[] = []
  if (p.startAt && p.startAt.getTime() !== ev.startAt.getTime()) {
    const moved = Math.abs(p.startAt.getTime() - ev.startAt.getTime())
    if (jmDay(p.startAt) !== jmDay(ev.startAt) || moved > HOUR) big.push(`now ${formatJm(p.startAt)}`)
    else small.push(`starts ${formatJm(p.startAt, { hour: 'numeric', minute: '2-digit' })}`)
  }
  if ((p.venueName && p.venueName !== ev.venueName) || (p.lat !== undefined && p.lat !== ev.lat) || (p.lng !== undefined && p.lng !== ev.lng)) big.push(`new venue: ${p.venueName ?? ev.venueName}`)
  if (p.headlinerOut) big.push('the headliner pulled out')
  if (p.lineupAdded) small.push(`added to the lineup: ${p.lineupAdded}`)
  if (p.videos || p.photos || p.imageUrl !== undefined) small.push('new photos')
  if (big.length) return { kind: 'BIG', what: big }
  if (small.length) return { kind: 'SMALL', what: small }
  return { kind: null, what: [] }
}

/**
 * Edits an event. A big change tells every guest and lets them Get a refund
 * for 7 days, whatever the rule; a small change only tells them. Switching
 * to a live QR is only before tickets go on sale.
 */
export async function changeEvent(vendorId: string, eventId: string, p: EventPatch, now = new Date()) {
  const ev = await ownEvent(vendorId, eventId)
  if (ev.status === 'CANCELLED') throw new TicketError('This event is cancelled', 'CANCELLED')
  const start = p.startAt ?? ev.startAt
  const end = p.endAt ?? ev.endAt
  if (end && end <= start) throw new TicketError('The end is before the start', 'BAD_DATES', 400)
  if (p.qrMode && p.qrMode !== ev.qrMode && (await soldCount(eventId))) throw new TicketError('The QR type can only change before tickets are sold', 'QR_LOCKED')
  const change = classifyChange(ev, p)
  const data: Prisma.EventUpdateInput = {}
  for (const k of ['title', 'description', 'venueName', 'lat', 'lng', 'startAt', 'endAt', 'imageUrl', 'videos', 'photos', 'refundRule', 'sellBack', 'reentry', 'qrMode', 'earlyAccessUntil'] as const) if (p[k] !== undefined) (data as Record<string, unknown>)[k] = p[k]
  if (p.lineupAdded) data.description = `${p.description ?? ev.description}\n\nAlso on the lineup: ${p.lineupAdded}`
  const updated = await prisma.event.update({ where: { id: eventId }, data })
  if (change.kind && ev.status === 'LIVE') {
    const days = (await settings('tickets')).bigChangeRefundDays
    const what = change.what.join('; ')
    const row = await prisma.eventChange.create({ data: { eventId, kind: change.kind, what, refundUntil: change.kind === 'BIG' ? new Date(now.getTime() + days * DAY) : null } })
    const holders = await prisma.ticket.findMany({ where: { eventId, status: 'CONFIRMED', userId: { not: null } }, select: { id: true, userId: true } })
    for (const h of holders) {
      await notifyUser(h.userId!, 'bookings', `event:${eventId}:change:${row.id}`, {
        title: `${ev.title} changed`,
        body: change.kind === 'BIG' ? `${what}. You can get a refund within ${days} days, or keep your ticket.` : what,
        url: `/tickets/${h.id}`,
      }).catch(() => {})
    }
    return { event: updated, change: row }
  }
  return { event: updated, change: null }
}

// ── Cancelling ───────────────────────────────────────────────────────────

/**
 * Cancels the event: every ticket and table is refunded in full at once,
 * holds are released, and guests are told with other events that night.
 * Once only, even if the promoter taps twice.
 */
export async function cancelEvent(eventId: string, now = new Date(), why = 'cancelled') {
  const r = await prisma.event.updateMany({ where: { id: eventId, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED', cancelledAt: now } })
  if (!r.count) throw new TicketError('This event is already cancelled', 'ALREADY_CANCELLED')
  const ev = await prisma.event.findUniqueOrThrow({ where: { id: eventId } })
  await prisma.ticket.updateMany({ where: { eventId, status: 'HELD' }, data: { status: 'RELEASED', releasedAt: now, holdUntil: null } })
  await prisma.eventWaitlist.updateMany({ where: { eventId, status: { in: ['WAITING', 'OFFERED', 'HOLDING'] } }, data: { status: 'LEFT' } })
  const tickets = await prisma.ticket.findMany({ where: { eventId, status: { in: ['CONFIRMED', 'USED', 'UNUSED'] } }, select: { id: true, userId: true, paidCents: true } })
  let refunded = 0
  let refundedCents = 0
  for (const t of tickets) {
    const cents = await refundTicket(t.id, why, now)
    if (cents || t.paidCents === 0) refunded++
    refundedCents += cents
  }
  const tables = await prisma.eventTable.findMany({ where: { eventId, status: 'RESERVED' } })
  for (const tb of tables) {
    await prisma.$transaction(async tx => {
      const d = await tx.eventTable.updateMany({ where: { id: tb.id, status: 'RESERVED' }, data: { status: 'REFUNDED', refundedAt: now } })
      if (!d.count || tb.paidCents <= 0) return
      await tx.user.update({ where: { id: tb.ownerId }, data: { walletBalance: { increment: tb.paidCents / 100 } } })
      await tx.transaction.create({ data: { userId: tb.ownerId, vendorId: ev.vendorId, amount: tb.paidCents / 100, type: 'REFUND', status: 'COMPLETED', rail: 'ETA Wallet', description: `Refund · ${ev.title} table (${why})` } })
      refundedCents += tb.paidCents
    })
  }
  // Tell everyone, with other events that night.
  const day = jmDay(ev.startAt)
  const others = await prisma.event.findMany({ where: { id: { not: eventId }, status: 'LIVE', city: ev.city, startAt: { gte: jmDayStart(day), lte: jmDayEnd(day) } }, select: { title: true }, take: 3 })
  const people = new Set([...tickets.map(t => t.userId), ...tables.flatMap(t => [t.ownerId, ...t.members])].filter((id): id is string => Boolean(id)))
  for (const uid of Array.from(people)) {
    await notifyUser(uid, 'bookings', `event:${eventId}:cancelled`, {
      title: `${ev.title} is cancelled`,
      body: `Your ticket is refunded in full to your ETA Wallet.${others.length ? ` Also on that night: ${others.map(o => o.title).join(', ')}.` : ''}`,
      url: '/events',
    }).catch(() => {})
  }
  return { refunded, refundedCents, tables: tables.length }
}

/** A promoter removed from ETA: their future events are cancelled with full refunds. */
export async function cancelFutureEvents(vendorId: string, now = new Date()) {
  const evs = await prisma.event.findMany({ where: { vendorId, status: { not: 'CANCELLED' }, startAt: { gt: now } }, select: { id: true } })
  let refunded = 0
  for (const e of evs) refunded += (await cancelEvent(e.id, now, 'promoter removed from ETA').catch(() => ({ refunded: 0 }))).refunded
  return { events: evs.length, refunded }
}

// ── Promo codes and the guest list ───────────────────────────────────────

export async function addPromoCode(vendorId: string, eventId: string, input: { code: string; amountCents?: number | null; percentBps?: number | null; typeIds?: string[]; maxUses?: number | null }) {
  const ev = await ownEvent(vendorId, eventId)
  if (!input.amountCents === !input.percentBps) throw new TicketError('Take off an amount or a percentage', 'BAD_PROMO', 400)
  if (input.percentBps && (input.percentBps <= 0 || input.percentBps > 10_000)) throw new TicketError('A percentage from 1 to 100', 'BAD_PROMO', 400)
  const bad = (input.typeIds ?? []).filter(id => !ev.types.some(t => t.id === id))
  if (bad.length) throw new TicketError('Not one of this event’s ticket types', 'BAD_PROMO', 400)
  return prisma.promoCode.create({ data: { eventId, code: input.code.trim().toUpperCase(), amountCents: input.amountCents ?? null, percentBps: input.percentBps ?? null, typeIds: input.typeIds ?? [], maxUses: input.maxUses ?? null } })
}

/** A free ticket the promoter gives out by name or phone. It scans like any ticket and earns no points. */
export async function addGuest(vendorId: string, eventId: string, input: { name: string; phone?: string | null }) {
  const ev = await ownEvent(vendorId, eventId)
  if (ev.status === 'CANCELLED') throw new TicketError('This event is cancelled', 'CANCELLED')
  const user = input.phone ? await prisma.user.findFirst({ where: { phone: input.phone, phoneVerifiedAt: { not: null }, closedAt: null }, select: { id: true } }) : null
  if (user) {
    const has = await prisma.ticket.count({ where: { eventId, userId: user.id, status: { in: ['HELD', 'CONFIRMED', 'USED'] } } })
    if (has) throw new TicketError('They already have a ticket', 'HAS_TICKET')
  }
  return prisma.ticket.create({
    data: { eventId, userId: user?.id ?? null, guestList: true, guestName: input.name, guestPhone: input.phone ?? null, quantity: 1, unitPrice: 0, totalPrice: 0, priceCents: 0, paidCents: 0, status: 'CONFIRMED', code: ticketCode(), qrSecret: newQrSecret(), source: 'guest_list' },
  })
}

// ── Sales and getting paid ───────────────────────────────────────────────

const PAID_FOR = ['CONFIRMED', 'USED', 'UNUSED'] as const

/** Live sales by type, money taken, where buyers came from, and check-ins. */
export async function sales(eventId: string) {
  const ev = await prisma.event.findUniqueOrThrow({ where: { id: eventId }, include: { types: { orderBy: { sort: 'asc' } }, promoCodes: true } })
  const tickets = await prisma.ticket.findMany({ where: { eventId, status: { in: [...PAID_FOR, 'REFUNDED'] } }, select: { typeId: true, status: true, paidCents: true, source: true, promoCodeId: true, guestList: true } })
  const tables = await prisma.eventTable.findMany({ where: { eventId }, select: { typeId: true, status: true, paidCents: true } })
  const live = tickets.filter(t => (PAID_FOR as readonly string[]).includes(t.status))
  const byType = ev.types.map(t => {
    const mine = t.kind === 'TABLE' ? tables.filter(x => x.typeId === t.id && x.status === 'RESERVED') : live.filter(x => x.typeId === t.id)
    return { id: t.id, name: t.name, kind: t.kind, priceCents: t.priceCents, quantity: t.quantity, sold: mine.length, takenCents: mine.reduce((s, x) => s + x.paidCents, 0), endedAt: t.endedAt }
  })
  const sources: Record<string, number> = {}
  for (const t of live) { const s = t.promoCodeId ? 'promo' : t.source ?? 'eta'; sources[s] = (sources[s] ?? 0) + 1 }
  return {
    byType,
    takenCents: live.reduce((s, t) => s + t.paidCents, 0) + tables.filter(t => t.status === 'RESERVED').reduce((s, t) => s + t.paidCents, 0),
    refunded: tickets.filter(t => t.status === 'REFUNDED').length,
    guestList: live.filter(t => t.guestList).length,
    sources,
    promoCodes: ev.promoCodes.map(p => ({ code: p.code, uses: p.uses, maxUses: p.maxUses })),
    checkedIn: live.filter(t => t.status === 'USED').length,
    tickets: live.length,
  }
}

/** The day ticket money for this event can be paid: 7 days after it ends, then the next Monday. */
export async function payableAt(ev: Pick<Event, 'startAt' | 'endAt'>): Promise<Date> {
  const p = await settings('payouts')
  const after = addJmDays(jmDay(endOf(ev)), p.holdDays)
  return jmAt(nextJmWeekday(p.payoutWeekday, jmAt(after, '12:00'), true), '00:00')
}

/**
 * What the promoter is owed for this event: what guests paid for tickets
 * and tables that weren't refunded, minus ETA's 5%, minus any early payout.
 * Nothing until the payout day; nothing at all for a cancelled event.
 */
export async function earnings(eventId: string, now = new Date()) {
  const ev = await prisma.event.findUniqueOrThrow({ where: { id: eventId } })
  const [t, tb, early] = await Promise.all([
    prisma.ticket.aggregate({ where: { eventId, status: { in: [...PAID_FOR] } }, _sum: { paidCents: true } }),
    prisma.eventTable.aggregate({ where: { eventId, status: 'RESERVED' }, _sum: { paidCents: true } }),
    prisma.earlyPayout.aggregate({ where: { eventId, status: 'APPROVED' }, _sum: { amountCents: true } }),
  ])
  const gross = ev.status === 'CANCELLED' ? 0 : (t._sum.paidCents ?? 0) + (tb._sum.paidCents ?? 0)
  const feeBps = (await settings('fees')).etaFeeBps
  const fee = Math.round((gross * feeBps) / 10_000)
  const net = gross - fee
  const paidEarly = early._sum.amountCents ?? 0
  const when = await payableAt(ev)
  const state = ev.status === 'CANCELLED' ? 'CANCELLED' : now < endOf(ev) ? 'HELD_UNTIL_EVENT' : now < when ? 'HOLDING' : 'DUE'
  return { grossCents: gross, feeCents: fee, netCents: net, paidEarlyCents: paidEarly, payableAt: when, state, dueCents: state === 'DUE' ? Math.max(0, net - paidEarly) : 0, owedBackCents: Math.max(0, paidEarly - net) }
}

/** What guests paid so far for tickets and tables that aren't refunded. */
async function salesCents(eventId: string): Promise<number> {
  const [t, tb] = await Promise.all([
    prisma.ticket.aggregate({ where: { eventId, status: { in: [...PAID_FOR] } }, _sum: { paidCents: true } }),
    prisma.eventTable.aggregate({ where: { eventId, status: 'RESERVED' }, _sum: { paidCents: true } }),
  ])
  return (t._sum.paidCents ?? 0) + (tb._sum.paidCents ?? 0)
}

async function earlyRoom(eventId: string, statuses: string[], excludeId?: string): Promise<number> {
  const maxBps = (await settings('tickets')).earlyPromoterPayoutMaxBps
  const cap = Math.floor(((await salesCents(eventId)) * maxBps) / 10_000)
  const out = await prisma.earlyPayout.aggregate({ where: { eventId, status: { in: statuses }, ...(excludeId ? { id: { not: excludeId } } : {}) }, _sum: { amountCents: true } })
  return cap - (out._sum.amountCents ?? 0)
}

/** A promoter asks for part of an event's ticket money early. ETA decides. */
export async function requestEarlyPayout(vendorId: string, eventId: string, amountCents: number, now = new Date()) {
  const ev = await ownEvent(vendorId, eventId)
  if (ev.status !== 'LIVE' || endOf(ev) <= now) throw new TicketError('Early payouts are for live events before they happen', 'BAD_STATE')
  if (amountCents <= 0) throw new TicketError('Ask for an amount', 'BAD_AMOUNT', 400)
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`early:${eventId}`}))`
    const room = await earlyRoom(eventId, ['REQUESTED', 'APPROVED'])
    if (amountCents > room) throw new TicketError(`Up to ${(Math.max(0, room) / 100).toFixed(2)} can be paid early (half of this event’s sales)`, 'OVER_CAP', 409, { maxCents: Math.max(0, room) })
    return tx.earlyPayout.create({ data: { eventId, vendorId, amountCents } })
  })
}

/** ETA's decision. Approving checks the cap again against today's sales. */
export async function decideEarlyPayout(adminId: string, id: string, approve: boolean, now = new Date()) {
  const row = await prisma.earlyPayout.findUnique({ where: { id } })
  if (!row || row.status !== 'REQUESTED') throw new TicketError('Not waiting for a decision', 'BAD_STATE')
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`early:${row.eventId}`}))`
    if (approve) {
      const room = await earlyRoom(row.eventId, ['APPROVED'], row.id)
      if (row.amountCents > room) throw new TicketError('Sales have dropped: that’s now more than half of them', 'OVER_CAP', 409, { maxCents: Math.max(0, room) })
    }
    // WIPAY: an approved early payout goes out with the next payout run (Stage 7).
    return tx.earlyPayout.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'DECLINED', decidedById: adminId, decidedAt: now } })
  })
}
