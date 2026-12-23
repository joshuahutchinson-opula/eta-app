// lib/trip.ts — one trip, one crew (Spec 4). A Trip holds the dates (Jamaica
// days), the towns (TripLeg), the stay, the arrival and the people
// (TripMember with an account). Bookings (Spec 3) and tickets land in it by
// tripId. The old travel trips, group trips and crew groups were moved into
// it once by migration 20261223000100 (legacyKey).
//
// Who can do what is checked here, on the server:
//   organiser  change towns/dates/stay, remove someone, cancel, hand over
//   crew       ideas, votes, booking; suggests a change (TripChange)
// States: UPCOMING → ACTIVE (a tap) → ENDED (11:59 pm on the last day, or
// End trip early); CANCELLED by the organiser. Ended and Cancelled are final.
import crypto from 'node:crypto'
import type { Prisma, Trip, TripMember } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { addJmDays, addJmMonths, jmDay, jmDaysBetween, jmTime } from '@/lib/jm-time'
import { isCityCode, type CityCode } from '@/lib/regions'
import { cancelBooking, cancelRefundCents } from '@/lib/booking'
import { refundWalletBalance } from '@/lib/wallet'
import type { TxClient } from '@/lib/wallet-pay'
import { notifyUser } from '@/lib/notify'
import { shortName } from '@/lib/privacy'

export class TripError extends Error {
  constructor(message: string, public code = 'INVALID', public status = 400, public extra: Record<string, unknown> = {}) { super(message) }
}

export const LINK_OFF = 'This trip link doesn’t work any more'
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const newLinkCode = () => Array.from(crypto.randomBytes(8), b => ALPHABET[b % ALPHABET.length]).join('')
const newSlug = () => `trip-${crypto.randomBytes(6).toString('hex')}`

/** A member who is on the trip (has an account and hasn't left or been removed). */
export const ON_TRIP = { status: { notIn: ['left', 'removed'] } } satisfies Prisma.TripMemberWhereInput
const WITH_ACCOUNT = { userId: { not: null }, ...ON_TRIP } satisfies Prisma.TripMemberWhereInput
const LIVE_STATES = ['UPCOMING', 'ACTIVE'] as const
const OPEN_BOOKINGS = ['PENDING', 'REQUESTED', 'CONFIRMED'] as const

export type TripKind = 'VISIT' | 'GETAWAY' | 'CRUISE'
export interface LegInput { city: string; start: string; end: string }
export interface StayInput { stayName?: string | null; stayCity?: string | null; stayAccommodationId?: string | null; stayLat?: number | null; stayLng?: number | null; partnerPropertyId?: string | null }
export interface NewTrip extends StayInput {
  kind?: TripKind
  /** One town, or legs (town by town). */
  city?: string
  start?: string
  end?: string
  legs?: LegInput[]
  arrivalFlight?: string | null
  arrivalAirport?: string | null
  arrivalAt?: Date | null
  /** "Start your trip" tapped while creating it on the first day. */
  activate?: boolean
}

// ── Checks ───────────────────────────────────────────────────────────────

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** At least one town and valid dates; ≤ 30 days; starting ≤ 6 months ahead. */
export async function checkTrip(input: Pick<NewTrip, 'city' | 'start' | 'end' | 'legs'>, now = new Date()) {
  const s = await settings('trips')
  let legs = (input.legs ?? []).filter(l => l && l.city)
  if (!legs.length && input.city) legs = [{ city: input.city, start: input.start ?? '', end: input.end ?? '' }]
  if (!legs.length) throw new TripError('Pick at least one town', 'NO_TOWN')
  for (const l of legs) {
    if (!isCityCode(l.city)) throw new TripError('Pick a town', 'NO_TOWN')
    if (!DAY.test(l.start) || !DAY.test(l.end) || Number.isNaN(Date.parse(l.start)) || Number.isNaN(Date.parse(l.end))) throw new TripError('Pick the dates', 'BAD_DATES')
    if (l.end < l.start) throw new TripError('A town can’t end before it starts', 'BAD_DATES')
  }
  legs = legs.slice().sort((a, b) => a.start.localeCompare(b.start))
  const startDay = input.start && DAY.test(input.start) ? input.start : legs[0].start
  const endDay = input.end && DAY.test(input.end) ? input.end : legs.reduce((m, l) => (l.end > m ? l.end : m), legs[0].end)
  if (endDay < startDay) throw new TripError('The trip can’t end before it starts', 'BAD_DATES')
  for (const l of legs) if (l.start < startDay || l.end > endDay) throw new TripError('Each town’s dates must sit inside the trip', 'BAD_DATES')
  if (jmDaysBetween(startDay, endDay) + 1 > s.maxDays) throw new TripError(`Trips can be up to ${s.maxDays} days long`, 'TOO_LONG')
  const today = jmDay(now)
  if (startDay > addJmMonths(today, s.maxMonthsAhead)) throw new TripError(`Trips can start up to ${s.maxMonthsAhead} months ahead`, 'TOO_FAR')
  if (endDay < today) throw new TripError('Those dates are in the past', 'BAD_DATES')
  return { startDay, endDay, legs: legs.map((l, i) => ({ city: l.city as CityCode, startDay: l.start, endDay: l.end, order: i })) }
}

/** The person's other live trip with overlapping days, if any. */
export async function overlappingTrip(userId: string, startDay: string, endDay: string, exceptTripId?: string) {
  return prisma.trip.findFirst({
    where: {
      state: { in: [...LIVE_STATES] }, startDay: { lte: endDay }, endDay: { gte: startDay },
      members: { some: { userId, ...ON_TRIP } }, ...(exceptTripId ? { id: { not: exceptTripId } } : {}),
    },
  })
}

// ── Loading and permissions ──────────────────────────────────────────────

export const TRIP_FULL = {
  legs: { orderBy: { order: 'asc' as const } },
  members: { where: WITH_ACCOUNT, orderBy: { joinedAt: 'asc' as const }, include: { user: { select: { id: true, name: true, avatarUrl: true } } } },
  changes: { where: { status: 'pending' }, orderBy: { createdAt: 'desc' as const } },
} satisfies Prisma.TripInclude
export type FullTrip = Prisma.TripGetPayload<{ include: typeof TRIP_FULL }>

export async function loadTrip(id: string): Promise<FullTrip | null> {
  return prisma.trip.findUnique({ where: { id }, include: TRIP_FULL })
}

export async function memberOf(tripId: string, userId: string): Promise<TripMember | null> {
  return prisma.tripMember.findFirst({ where: { tripId, userId, ...ON_TRIP } })
}

/** The trip, if the user is on it (else 404: the trip's existence isn't revealed). */
export async function tripForMember(userId: string, tripId: string): Promise<{ trip: FullTrip; me: TripMember; organiser: boolean }> {
  const trip = await loadTrip(tripId)
  const me = trip?.members.find(m => m.userId === userId)
  if (!trip || !me) throw new TripError('Not found', 'NOT_FOUND', 404)
  return { trip, me, organiser: me.isOwner }
}

async function requireOrganiser(userId: string, tripId: string) {
  const r = await tripForMember(userId, tripId)
  if (!r.organiser) throw new TripError('Only the organiser can do that', 'ORGANISER_ONLY', 403)
  return r
}

const isLive = (t: Pick<Trip, 'state'>) => t.state === 'UPCOMING' || t.state === 'ACTIVE'
function requireLive(t: Pick<Trip, 'state'>) {
  if (!isLive(t)) throw new TripError('This trip is over. Make a new one.', 'TRIP_OVER', 409)
}

// ── Creating ─────────────────────────────────────────────────────────────

const stayData = (s: StayInput) => ({
  ...(s.stayName !== undefined ? { stayName: s.stayName?.trim() || null } : {}),
  ...(s.stayCity !== undefined ? { stayCity: isCityCode(s.stayCity) ? (s.stayCity as CityCode) : null } : {}),
  ...(s.stayAccommodationId !== undefined ? { stayAccommodationId: s.stayAccommodationId } : {}),
  ...(s.stayLat !== undefined ? { stayLat: s.stayLat } : {}),
  ...(s.stayLng !== undefined ? { stayLng: s.stayLng } : {}),
  ...(s.partnerPropertyId !== undefined ? { partnerPropertyId: s.partnerPropertyId } : {}),
})

const TOWN: Record<string, string> = { NEGRIL: 'Negril', MONTEGO_BAY: 'Montego Bay', OCHO_RIOS: 'Ocho Rios', KINGSTON: 'Kingston', PORT_ANTONIO: 'Port Antonio', SOUTH_COAST: 'South Coast' }
const townName = (c: string) => TOWN[c] ?? c.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, x => x.toUpperCase())

/** Makes a trip with the person as organiser. Refused when they already have a trip on overlapping days. */
export async function createTrip(userId: string, input: NewTrip, now = new Date(), opts: { skipOverlap?: boolean } = {}): Promise<FullTrip> {
  const { startDay, endDay, legs } = await checkTrip(input, now)
  if (!opts.skipOverlap) {
    const clash = await overlappingTrip(userId, startDay, endDay)
    if (clash) throw new TripError('You already have a trip on those days', 'OVERLAP', 409, { tripId: clash.id })
  }
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } })
  const kind: TripKind = input.kind === 'GETAWAY' || input.kind === 'CRUISE' ? input.kind : 'VISIT'
  const today = jmDay(now)
  const activate = Boolean(input.activate) && startDay <= today
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const t = await prisma.trip.create({
        data: {
          slug: newSlug(), name: `${townName(legs[0].city)} trip`, city: legs[0].city, source: 'app', ownerId: userId,
          kind, state: activate ? 'ACTIVE' : 'UPCOMING', activatedAt: activate ? now : null,
          startDay, endDay, date: new Date(`${startDay}T17:00:00Z`), linkCode: newLinkCode(),
          ...stayData(input),
          // Arrival is for visits only (no arrival step for Getaways and cruise days).
          arrivalFlight: kind === 'VISIT' ? input.arrivalFlight?.trim() || null : null,
          arrivalAirport: kind === 'VISIT' ? input.arrivalAirport ?? null : null,
          arrivalAt: kind === 'VISIT' ? input.arrivalAt ?? null : null,
          legs: { create: legs },
          members: { create: [{ name: user.name, isOwner: true, status: 'joined', userId }] },
        },
        include: TRIP_FULL,
      })
      await syncUserTrip(userId)
      return t
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e
    }
  }
  throw new TripError('Something went wrong — try again', 'RETRY', 500)
}

// ── Joining by the trip link ─────────────────────────────────────────────

export async function linkPreview(code: string) {
  const t = await prisma.trip.findUnique({ where: { linkCode: code.trim().toUpperCase() }, include: TRIP_FULL })
  if (!t || !t.linkEnabled || !isLive(t)) return null
  const organiser = t.members.find(m => m.isOwner)
  return {
    code: t.linkCode, city: t.city, start: t.startDay, end: t.endDay, stayName: t.stayName, state: t.state,
    legs: t.legs.map(l => ({ city: l.city, start: l.startDay, end: l.endDay })),
    owner: { name: shortName(organiser?.user?.name ?? organiser?.name ?? '').split(' ')[0], avatarUrl: organiser?.user?.avatarUrl ?? null },
    people: t.members.length,
    going: t.members.map(m => shortName(m.user?.name ?? m.name).split(' ')[0]),
  }
}

/**
 * Joins a trip by its link (an account is needed: the route checks). With
 * another trip on overlapping days the person chooses: merge (their
 * bookings and tickets move here) or cancel (nothing happens).
 */
export async function joinTrip(userId: string, code: string, opts: { merge?: boolean; inviterId?: string | null } = {}, now = new Date()): Promise<FullTrip> {
  const t = await prisma.trip.findUnique({ where: { linkCode: code.trim().toUpperCase() }, include: TRIP_FULL })
  if (!t || !t.linkEnabled || !isLive(t)) throw new TripError(LINK_OFF, 'LINK_OFF', 410)
  if (t.members.some(m => m.userId === userId)) return t
  const s = await settings('trips')
  if (t.members.length >= s.crewMax) throw new TripError(`A trip can have up to ${s.crewMax} people`, 'CREW_FULL', 409)
  const clash = await overlappingTrip(userId, t.startDay!, t.endDay!, t.id)
  if (clash && !opts.merge) throw new TripError('You already have a trip on these days', 'OVERLAP', 409, { tripId: clash.id, choices: ['MERGE', 'CANCEL'] })

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } })
  await prisma.$transaction(async db => {
    const old = await db.tripMember.findUnique({ where: { tripId_userId: { tripId: t.id, userId } } })
    if (old) await db.tripMember.update({ where: { id: old.id }, data: { status: 'joined', isOwner: false, sharingLocation: false, joinedAt: now } })
    else await db.tripMember.create({ data: { tripId: t.id, userId, name: user.name, status: 'joined', joinedAt: now } })
    if (clash) {
      // Join and merge: their bookings and tickets come into this trip.
      await db.booking.updateMany({ where: { tripId: clash.id, userId }, data: { tripId: t.id } })
      await db.ticket.updateMany({ where: { tripId: clash.id, userId }, data: { tripId: t.id } })
      await leaveRow(db, clash.id, userId, 'left', now)
    }
  })
  // A new account made from a trip link counts as a Bring Your Crew invite (Spec 2).
  const inviter = opts.inviterId && t.members.some(m => m.userId === opts.inviterId) ? opts.inviterId : t.ownerId
  if (inviter && inviter !== userId) {
    const { recordTripInvite } = await import('@/lib/referrals')
    await recordTripInvite(userId, inviter).catch(() => false)
  }
  await notifyCrew(t.id, userId, 'joined', `${shortName(user.name).split(' ')[0]} joined the trip`, `${townName(t.city)}, ${t.startDay} to ${t.endDay}`)
  await syncUserTrip(userId)
  return (await loadTrip(t.id))!
}

/** The organiser turns the link off or on, or makes a new one (the old one stops working). */
export async function setLink(userId: string, tripId: string, change: { enabled?: boolean; renew?: boolean }) {
  await requireOrganiser(userId, tripId)
  return prisma.trip.update({
    where: { id: tripId },
    data: { ...(change.enabled !== undefined ? { linkEnabled: change.enabled } : {}), ...(change.renew ? { linkCode: newLinkCode(), linkEnabled: true } : {}) },
    select: { linkCode: true, linkEnabled: true },
  })
}

// ── Leaving, removing, handing over ──────────────────────────────────────

/** Marks the row; passes the organiser role on; ends the trip when nobody is left. */
async function leaveRow(db: TxClient, tripId: string, userId: string, status: 'left' | 'removed', now: Date) {
  const me = await db.tripMember.findFirst({ where: { tripId, userId, ...ON_TRIP } })
  if (!me) return
  await db.tripMember.update({ where: { id: me.id }, data: { status, isOwner: false, sharingLocation: false, lat: null, lng: null, locationAt: null } })
  const rest = await db.tripMember.findMany({ where: { tripId, ...ON_TRIP }, orderBy: { joinedAt: 'asc' } })
  if (!rest.length) {
    // The last person leaving ends the trip; each person's money went with them.
    await db.trip.updateMany({ where: { id: tripId, state: { in: [...LIVE_STATES] } }, data: { state: 'ENDED', endedAt: now } })
  } else if (me.isOwner && !rest.some(r => r.isOwner)) {
    await db.tripMember.update({ where: { id: rest[0].id }, data: { isOwner: true } })
    await db.trip.update({ where: { id: tripId }, data: { ownerId: rest[0].userId } })
  }
}

/** Their own bookings move to a trip of their own with the same dates (or a new end date). */
async function moveOwnBookings(trip: FullTrip, userId: string, now: Date, endDay?: string) {
  const own = await prisma.booking.count({ where: { tripId: trip.id, userId } })
  const tickets = await prisma.ticket.count({ where: { tripId: trip.id, userId } })
  if (!own && !tickets && !endDay) return null
  const mine = await createTrip(userId, {
    kind: trip.kind as TripKind, start: trip.startDay!, end: endDay ?? trip.endDay!,
    legs: trip.legs.map((l, i, all) => ({ city: l.city, start: l.startDay, end: i === all.length - 1 && endDay ? endDay : l.endDay })),
    stayName: trip.stayName, stayCity: trip.stayCity, stayAccommodationId: trip.stayAccommodationId, stayLat: trip.stayLat, stayLng: trip.stayLng,
  }, now, { skipOverlap: true }).catch(async e => {
    // Dates already partly past are fine for a trip someone is on.
    if (e instanceof TripError && e.code === 'BAD_DATES') return createTripRaw(userId, trip, endDay, now)
    throw e
  })
  if (trip.state === 'ACTIVE') await prisma.trip.update({ where: { id: mine.id }, data: { state: 'ACTIVE', activatedAt: trip.activatedAt ?? now } })
  await prisma.booking.updateMany({ where: { tripId: trip.id, userId }, data: { tripId: mine.id } })
  await prisma.ticket.updateMany({ where: { tripId: trip.id, userId }, data: { tripId: mine.id } })
  return mine.id
}

async function createTripRaw(userId: string, trip: FullTrip, endDay: string | undefined, now: Date) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { name: true } })
  return prisma.trip.create({
    data: {
      slug: newSlug(), name: trip.name, city: trip.city, ownerId: userId, kind: trip.kind, state: trip.state, activatedAt: trip.activatedAt,
      startDay: trip.startDay, endDay: endDay ?? trip.endDay, date: trip.date, linkCode: newLinkCode(),
      legs: { create: trip.legs.map(l => ({ city: l.city, startDay: l.startDay, endDay: l.endDay, order: l.order })) },
      members: { create: [{ name: user.name, isOwner: true, status: 'joined', userId, joinedAt: now }] },
    },
    include: TRIP_FULL,
  })
}

/** Anyone can leave at any time; their own bookings stay theirs. */
export async function leaveTrip(userId: string, tripId: string, now = new Date()) {
  const { trip } = await tripForMember(userId, tripId)
  const movedTo = isLive(trip) && trip.members.length > 1 ? await moveOwnBookings(trip, userId, now) : null
  await prisma.$transaction(db => leaveRow(db, tripId, userId, 'left', now))
  // Shares still due on crew bookings are cancelled; the booker chooses Cover the rest or Cancel (Spec 4).
  await (await import('@/lib/splits')).sharesOnLeaving(userId, tripId, now)
  await syncUserTrip(userId)
  return { movedTo }
}

/** Organiser only. The person's bookings go with them. */
export async function removeMember(organiserId: string, tripId: string, memberUserId: string, now = new Date()) {
  const { trip } = await requireOrganiser(organiserId, tripId)
  if (memberUserId === organiserId) throw new TripError('Hand over the organiser role first, or leave the trip', 'SELF')
  if (!trip.members.some(m => m.userId === memberUserId)) throw new TripError('Not on this trip', 'NOT_FOUND', 404)
  const movedTo = isLive(trip) ? await moveOwnBookings(trip, memberUserId, now) : null
  await prisma.$transaction(db => leaveRow(db, tripId, memberUserId, 'removed', now))
  await (await import('@/lib/splits')).sharesOnLeaving(memberUserId, tripId, now)
  await syncUserTrip(memberUserId)
  return { movedTo }
}

/** Organiser only: someone else on the trip becomes organiser. */
export async function handOver(organiserId: string, tripId: string, toUserId: string) {
  const { trip, me } = await requireOrganiser(organiserId, tripId)
  const to = trip.members.find(m => m.userId === toUserId)
  if (!to || to.id === me.id) throw new TripError('Pick someone on the trip', 'NOT_FOUND', 404)
  await prisma.$transaction([
    prisma.tripMember.update({ where: { id: me.id }, data: { isOwner: false } }),
    prisma.tripMember.update({ where: { id: to.id }, data: { isOwner: true } }),
    prisma.trip.update({ where: { id: tripId }, data: { ownerId: toUserId } }),
  ])
  return loadTrip(tripId)
}

/** Account deleted: the organiser role passes on and the trip carries on. */
export async function leaveAllTrips(userId: string, now = new Date()) {
  const rows = await prisma.tripMember.findMany({ where: { userId, ...ON_TRIP }, select: { tripId: true } })
  for (const r of rows) await prisma.$transaction(db => leaveRow(db, r.tripId, userId, 'left', now))
}

// ── Changing towns, dates or stay ────────────────────────────────────────

export interface TripChangeInput extends StayInput { start?: string; end?: string; legs?: LegInput[]; city?: string }

export interface ChangePreview {
  start: string
  end: string
  outside: Array<{ bookingId: string; userId: string; name: string; at: string; refundCents: number }>
  totalRefundCents: number
}

/** What a change would do: bookings outside the new dates, each with its refund under its own rule. */
export async function previewChange(trip: FullTrip, change: TripChangeInput, now = new Date()): Promise<ChangePreview> {
  const start = change.start ?? trip.startDay!
  const end = change.end ?? trip.endDay!
  const rows = await prisma.booking.findMany({
    where: { tripId: trip.id, status: { in: [...OPEN_BOOKINGS] } },
    include: { bookable: { select: { name: true } }, vendor: { select: { name: true } } },
  })
  const outside = rows.filter(b => jmDay(b.date) < start || jmDay(b.date) > end).map(b => ({
    bookingId: b.id, userId: b.userId, name: b.bookable?.name ?? b.vendor?.name ?? 'Booking', at: b.date.toISOString(), refundCents: cancelRefundCents(b, 'TRIP', now),
  }))
  return { start, end, outside, totalRefundCents: outside.reduce((s, o) => s + o.refundCents, 0) }
}

/**
 * The organiser changes the trip; a crew member's change becomes a
 * suggestion the organiser approves. Shortening that drops bookings needs
 * confirm: true after the preview. Two changes at once: the first wins
 * (the dates it was based on must still be the trip's).
 */
export async function changeTrip(userId: string, tripId: string, change: TripChangeInput, opts: { confirm?: boolean; basedOn?: { start: string; end: string } } = {}, now = new Date()) {
  const { trip, organiser } = await tripForMember(userId, tripId)
  requireLive(trip)
  const datesOrTowns = change.start !== undefined || change.end !== undefined || change.legs !== undefined || change.city !== undefined
  let checked: Awaited<ReturnType<typeof checkTrip>> | null = null
  if (datesOrTowns) {
    const legs = change.legs ?? (change.city ? [{ city: change.city, start: change.start ?? trip.startDay!, end: change.end ?? trip.endDay! }] : trip.legs.map(l => ({ city: l.city, start: l.startDay < (change.start ?? trip.startDay!) ? change.start ?? trip.startDay! : l.startDay, end: l.endDay > (change.end ?? trip.endDay!) ? change.end ?? trip.endDay! : l.endDay })).filter(l => l.start <= l.end))
    // An active trip's first day is in the past; only the future has to be valid.
    checked = await checkTrip({ start: change.start ?? trip.startDay!, end: change.end ?? trip.endDay!, legs }, trip.state === 'ACTIVE' ? new Date(`${trip.startDay}T17:00:00Z`) : now)
    for (const m of trip.members) {
      if (!m.userId) continue
      const clash = await overlappingTrip(m.userId, checked.startDay, checked.endDay, trip.id)
      if (clash) throw new TripError('Someone on the trip has another trip on those days', 'OVERLAP', 409)
    }
  }
  if (!organiser) {
    const c = await prisma.tripChange.create({
      data: {
        tripId, proposedById: userId, startDay: checked?.startDay ?? null, endDay: checked?.endDay ?? null,
        legs: checked ? (checked.legs.map(l => ({ city: l.city, start: l.startDay, end: l.endDay })) as Prisma.InputJsonValue) : undefined,
        stay: Object.keys(stayData(change)).length ? (stayData(change) as Prisma.InputJsonValue) : undefined,
      },
    })
    const organiserId = trip.members.find(m => m.isOwner)?.userId
    if (organiserId) await notifyUser(organiserId, 'trips', `trip:${tripId}:suggest:${c.id}`, { title: 'A change was suggested', body: `${checked ? `${checked.startDay} to ${checked.endDay}` : 'New stay'}: approve or decline`, url: `/trip/${tripId}` })
    return { suggested: true as const, changeId: c.id }
  }

  const preview = checked ? await previewChange(trip, { start: checked.startDay, end: checked.endDay }, now) : null
  if (preview && preview.outside.length && !opts.confirm) return { needsConfirm: true as const, preview }

  const base = opts.basedOn ?? { start: trip.startDay!, end: trip.endDay! }
  const applied = await prisma.trip.updateMany({
    where: { id: tripId, startDay: base.start, endDay: base.end, state: { in: [...LIVE_STATES] } },
    data: { ...stayData(change), ...(checked ? { startDay: checked.startDay, endDay: checked.endDay, city: checked.legs[0].city, date: new Date(`${checked.startDay}T17:00:00Z`) } : {}) },
  })
  if (!applied.count) {
    const fresh = await prisma.trip.findUniqueOrThrow({ where: { id: tripId } })
    throw new TripError('The dates were just changed. Check the new dates and try again.', 'CHANGED', 409, { start: fresh.startDay, end: fresh.endDay })
  }
  if (checked) {
    await prisma.$transaction([prisma.tripLeg.deleteMany({ where: { tripId } }), prisma.tripLeg.createMany({ data: checked.legs.map(l => ({ ...l, tripId })) })])
    for (const o of preview?.outside ?? []) await cancelBooking(o.bookingId, 'TRIP', {}, now)
    // A longer trip moves the wallet's refund date with it (it follows endDay; nothing else to do).
    if (checked.endDay > (trip.endDay ?? '')) await prisma.trip.update({ where: { id: tripId }, data: { stillHereAskedAt: null } })
  }
  await notifyCrew(tripId, userId, `change:${now.getTime()}`, 'The trip changed', checked ? `Now ${checked.startDay} to ${checked.endDay}` : 'New stay details')
  await Promise.all(trip.members.map(m => m.userId && syncUserTrip(m.userId)))
  return { applied: true as const, preview, trip: (await loadTrip(tripId))! }
}

/** The organiser approves (applies) or declines a crew member's suggestion. */
export async function answerChange(organiserId: string, tripId: string, changeId: string, approve: boolean, opts: { confirm?: boolean } = {}, now = new Date()) {
  await requireOrganiser(organiserId, tripId)
  const c = await prisma.tripChange.findFirst({ where: { id: changeId, tripId, status: 'pending' } })
  if (!c) throw new TripError('That change was already sorted', 'NOT_FOUND', 404)
  if (!approve) {
    await prisma.tripChange.update({ where: { id: c.id }, data: { status: 'declined', resolvedAt: now } })
    return { declined: true as const }
  }
  const legs = (c.legs as Array<LegInput> | null) ?? undefined
  const r = await changeTrip(organiserId, tripId, { ...(c.startDay ? { start: c.startDay } : {}), ...(c.endDay ? { end: c.endDay } : {}), ...(legs ? { legs } : {}), ...((c.stay as StayInput | null) ?? {}) }, opts, now)
  if ('applied' in r) await prisma.tripChange.update({ where: { id: c.id }, data: { status: 'approved', resolvedAt: now } })
  return r
}

// ── States ───────────────────────────────────────────────────────────────

/** "Landed? Start your trip": Upcoming becomes Active only by this tap, from the first day. */
export async function activateTrip(userId: string, tripId: string, now = new Date()) {
  const { trip } = await tripForMember(userId, tripId)
  if (trip.state === 'ACTIVE') return trip
  if (trip.state !== 'UPCOMING') throw new TripError('This trip is over. Make a new one.', 'TRIP_OVER', 409)
  if (jmDay(now) < trip.startDay!) throw new TripError('Your trip starts on its first day', 'TOO_EARLY', 409)
  await prisma.trip.updateMany({ where: { id: tripId, state: 'UPCOMING' }, data: { state: 'ACTIVE', activatedAt: now } })
  await Promise.all(trip.members.map(m => m.userId && syncUserTrip(m.userId)))
  return (await loadTrip(tripId))!
}

async function refundUnlessKept(userId: string, reason: 'trip_end' | 'trip_cancelled') {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { keepWalletBalance: true } })
  if (u?.keepWalletBalance) return { refundedCents: 0, kept: true }
  const r = await refundWalletBalance(userId, reason)
  return { refundedCents: r.refundedCents, kept: false }
}

/**
 * Ends the trip (11:59 pm on the last day, never started and past, or End
 * trip early by the organiser). Each person's wallet leftover is refunded
 * once (unless Keep my balance); location sharing stops.
 */
export async function endTrip(tripId: string, now = new Date()) {
  const claimed = await prisma.trip.updateMany({ where: { id: tripId, state: { in: [...LIVE_STATES] } }, data: { state: 'ENDED', endedAt: now } })
  if (!claimed.count) return { ended: false, refunds: [] as Array<{ userId: string; refundedCents: number; kept: boolean }> }
  const members = await prisma.tripMember.findMany({ where: { tripId, ...ON_TRIP } })
  await prisma.tripMember.updateMany({ where: { tripId }, data: { sharingLocation: false, lat: null, lng: null, locationAt: null } })
  const refunds = []
  for (const m of members) {
    if (!m.userId) continue
    // Not while they're on another live trip (the wallet belongs to the person).
    const other = await prisma.trip.count({ where: { id: { not: tripId }, state: { in: [...LIVE_STATES] }, members: { some: { userId: m.userId, ...ON_TRIP } }, startDay: { lte: jmDay(now) } } })
    refunds.push({ userId: m.userId, ...(other ? { refundedCents: 0, kept: true } : await refundUnlessKept(m.userId, 'trip_end')) })
    await notifyUser(m.userId, 'trips', `trip:${tripId}:ended`, { title: 'Your trip recap is ready', body: 'Places visited, points earned and money given back', url: `/trip/${tripId}/recap` })
    await syncUserTrip(m.userId)
  }
  return { ended: true, refunds }
}

/** End trip early: the organiser ends it for everyone; anyone else leaves and their own wallet goes back. */
export async function endTripEarly(userId: string, tripId: string, now = new Date()) {
  const { trip, organiser } = await tripForMember(userId, tripId)
  requireLive(trip)
  if (organiser || trip.members.length === 1) return endTrip(tripId, now)
  await leaveTrip(userId, tripId, now)
  return { ended: false, left: true, refunds: [{ userId, ...(await refundUnlessKept(userId, 'trip_end')) }] }
}

export interface CancelPreview {
  bookings: Array<{ bookingId: string; userId: string; name: string; at: string; refundCents: number }>
  /** Event tickets follow their event's refund rule (Spec 5): refunded, or kept. */
  tickets: Array<{ ticketId: string; userId: string; name: string; at: string; refundCents: number; rule: string }>
  byPerson: Record<string, number>
  totalRefundCents: number
}

export async function previewCancel(tripId: string, now = new Date()): Promise<CancelPreview> {
  const rows = await prisma.booking.findMany({ where: { tripId, status: { in: [...OPEN_BOOKINGS] } }, include: { bookable: { select: { name: true } }, vendor: { select: { name: true } } } })
  const bookings = rows.map(b => ({ bookingId: b.id, userId: b.userId, name: b.bookable?.name ?? b.vendor?.name ?? 'Booking', at: b.date.toISOString(), refundCents: cancelRefundCents(b, 'TRIP', now) }))
  const { refundable } = await import('@/lib/event-tickets')
  const ticketRows = await prisma.ticket.findMany({ where: { tripId, status: 'CONFIRMED', userId: { not: null } }, include: { event: { select: { title: true, startAt: true } } } })
  const tickets = []
  for (const t of ticketRows) {
    const r = await refundable(t, now)
    tickets.push({ ticketId: t.id, userId: t.userId!, name: t.event.title, at: t.event.startAt.toISOString(), refundCents: r.ok ? t.paidCents : 0, rule: r.reason })
  }
  const byPerson: Record<string, number> = {}
  for (const b of [...bookings, ...tickets]) byPerson[b.userId] = (byPerson[b.userId] ?? 0) + b.refundCents
  return { bookings, tickets, byPerson, totalRefundCents: [...bookings, ...tickets].reduce((s, b) => s + b.refundCents, 0) }
}

/**
 * Organiser only. Without confirm it returns the preview (every booking,
 * each person's refund, the total). With confirm, one tap cancels every
 * booking under its own rule and refunds every wallet — once, even if
 * tapped twice.
 */
export async function cancelTrip(userId: string, tripId: string, opts: { confirm?: boolean } = {}, now = new Date()) {
  const trip = await loadTrip(tripId)
  const me = trip?.members.find(m => m.userId === userId)
  if (!trip || !me) throw new TripError('Not found', 'NOT_FOUND', 404)
  if (trip.state === 'CANCELLED') return { cancelled: false, already: true as const }
  if (!me.isOwner) throw new TripError('Only the organiser can cancel the trip. You can leave it.', 'ORGANISER_ONLY', 403)
  requireLive(trip)
  const preview = await previewCancel(tripId, now)
  if (!opts.confirm) return { preview }
  const claimed = await prisma.trip.updateMany({ where: { id: tripId, state: { in: [...LIVE_STATES] } }, data: { state: 'CANCELLED', cancelledAt: now } })
  if (!claimed.count) return { cancelled: false, already: true as const }
  for (const b of preview.bookings) await cancelBooking(b.bookingId, 'TRIP', {}, now)
  // Tickets: refunded where their event's rule allows, otherwise kept.
  const { refundTicket } = await import('@/lib/event-tickets')
  for (const t of preview.tickets) if (t.refundCents > 0) await refundTicket(t.ticketId, 'trip cancelled', now)
  await prisma.tripMember.updateMany({ where: { tripId }, data: { sharingLocation: false, lat: null, lng: null, locationAt: null } })
  const refunds = []
  for (const m of trip.members) {
    if (!m.userId) continue
    refunds.push({ userId: m.userId, ...(await refundUnlessKept(m.userId, 'trip_cancelled')) })
    if (m.userId !== userId) await notifyUser(m.userId, 'trips', `trip:${tripId}:cancelled`, { title: 'The trip was cancelled', body: 'Your bookings were cancelled and refunds sent to your wallet', url: '/' })
    await syncUserTrip(m.userId)
  }
  return { cancelled: true, preview, refunds }
}

/** "I'm staying longer": alone, the trip just gets longer; on a crew, they move to their own trip. */
export async function stayLonger(userId: string, tripId: string, newEnd: string, now = new Date()) {
  const { trip, organiser } = await tripForMember(userId, tripId)
  requireLive(trip)
  if (!DAY.test(newEnd) || newEnd <= trip.endDay!) throw new TripError('Pick a later last day', 'BAD_DATES')
  if (trip.members.length === 1 && organiser) return changeTrip(userId, tripId, { end: newEnd, legs: trip.legs.map((l, i, a) => ({ city: l.city, start: l.startDay, end: i === a.length - 1 ? newEnd : l.endDay })) }, { confirm: true }, now)
  const movedTo = await moveOwnBookings(trip, userId, now, newEnd)
  await prisma.$transaction(db => leaveRow(db, tripId, userId, 'left', now))
  // Shares still due on crew bookings are cancelled; the booker chooses Cover the rest or Cancel (Spec 4).
  await (await import('@/lib/splits')).sharesOnLeaving(userId, tripId, now)
  await syncUserTrip(userId)
  return { movedTo }
}

// ── Location sharing ─────────────────────────────────────────────────────

function sharingAllowed(t: Pick<Trip, 'state' | 'startDay' | 'endDay'>, now: Date) {
  const d = jmDay(now)
  return t.state === 'ACTIVE' && d >= (t.startDay ?? '') && d <= (t.endDay ?? '')
}

/** Off by default, per person, during the trip's days only. */
export async function setSharing(userId: string, tripId: string, on: boolean, now = new Date()) {
  const { trip, me } = await tripForMember(userId, tripId)
  if (on && !sharingAllowed(trip, now)) throw new TripError('Location sharing works only during the trip', 'NOT_ACTIVE', 409)
  await prisma.tripMember.update({ where: { id: me.id }, data: on ? { sharingLocation: true } : { sharingLocation: false, lat: null, lng: null, locationAt: null } })
  return { sharing: on }
}

export async function updateLocation(userId: string, tripId: string, lat: number, lng: number, now = new Date()) {
  const { trip, me } = await tripForMember(userId, tripId)
  if (!me.sharingLocation || !sharingAllowed(trip, now)) return { saved: false }
  await prisma.tripMember.update({ where: { id: me.id }, data: { lat, lng, locationAt: now } })
  return { saved: true }
}

/** The crew's map: only people sharing, only for someone on the trip, only during it. */
export async function crewLocations(userId: string, tripId: string, now = new Date()) {
  const { trip } = await tripForMember(userId, tripId)
  if (!sharingAllowed(trip, now)) return []
  return trip.members
    .filter(m => m.sharingLocation && m.lat != null && m.lng != null && m.userId !== userId)
    .map(m => ({ userId: m.userId, name: shortName(m.user?.name ?? m.name).split(' ')[0], lat: m.lat!, lng: m.lng!, at: m.locationAt }))
}

// ── Ideas and votes ──────────────────────────────────────────────────────

export async function addIdea(userId: string, tripId: string, idea: { vendorId?: string | null; experienceId?: string | null; eventId?: string | null; day?: string | null; time?: string | null; note?: string | null }) {
  const { trip, me } = await tripForMember(userId, tripId)
  requireLive(trip)
  if (!idea.vendorId && !idea.experienceId && !idea.eventId) throw new TripError('Pick a place, experience or event', 'NO_IDEA')
  if (idea.day && (idea.day < trip.startDay! || idea.day > trip.endDay!)) throw new TripError('Pick a day on the trip', 'BAD_DATES')
  const order = (await prisma.tripStop.count({ where: { tripId } })) + 1
  return prisma.tripStop.create({ data: { tripId, order, vendorId: idea.vendorId ?? null, experienceId: idea.experienceId ?? null, eventId: idea.eventId ?? null, day: idea.day ?? null, time: idea.time ?? null, note: idea.note?.trim() || null, addedBy: me.id } })
}

/** Thumbs up (again to take it back). */
export async function likeIdea(userId: string, stopId: string) {
  const stop = await prisma.tripStop.findUnique({ where: { id: stopId } })
  if (!stop) throw new TripError('Not found', 'NOT_FOUND', 404)
  const { me } = await tripForMember(userId, stop.tripId)
  const had = await prisma.tripVote.findUnique({ where: { stopId_memberId: { stopId, memberId: me.id } } })
  if (had) await prisma.tripVote.delete({ where: { id: had.id } })
  else await prisma.tripVote.create({ data: { stopId, memberId: me.id, value: 1 } })
  return { liked: !had }
}

// ── The plan ─────────────────────────────────────────────────────────────

export interface PlanItem {
  type: 'booking' | 'ticket' | 'idea' | 'travel' | 'package'
  id: string
  day: string
  time: string | null
  title: string
  /** Who's on it (first names). */
  people: string[]
  mine: boolean
  /** Only on the person's own items (others' show without a price). */
  priceCents?: number
  code?: string | null
  qr?: string | null
  status?: string
  likes?: number
  likedBy?: string
  /** A smart package: its stops in order (bookings, and walk-ins paid there). */
  stops?: PlanItem[]
}

const first = (n: string | null | undefined) => shortName(n ?? '').split(' ')[0]

function likedLine(names: string[]) {
  if (!names.length) return ''
  if (names.length <= 2) return `${names.join(' and ')} want${names.length === 1 ? 's' : ''} this`
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} other${names.length - 2 === 1 ? '' : 's'} want this`
}

/** The trip day by day: bookings, tickets and rides in time order, ideas by likes, and travel. */
export async function plan(userId: string, tripId: string, now = new Date()) {
  const { trip } = await tripForMember(userId, tripId)
  const memberIds = trip.members.map(m => m.userId!).filter(Boolean)
  const nameOf = new Map(trip.members.map(m => [m.userId, first(m.user?.name ?? m.name)]))
  const [bookings, guestOf, tickets, stops, packages] = await Promise.all([
    prisma.booking.findMany({ where: { tripId, status: { in: ['PENDING', 'REQUESTED', 'CONFIRMED', 'COMPLETED'] } }, include: { bookable: { select: { name: true } }, vendor: { select: { name: true } }, guests: { select: { userId: true } } } }),
    prisma.booking.findMany({ where: { tripId: { not: tripId }, guests: { some: { userId } }, status: { in: ['PENDING', 'REQUESTED', 'CONFIRMED', 'COMPLETED'] }, date: { gte: new Date(`${trip.startDay}T05:00:00Z`), lt: new Date(`${addJmDays(trip.endDay!, 1)}T05:00:00Z`) } }, include: { bookable: { select: { name: true } }, vendor: { select: { name: true } }, guests: { select: { userId: true } } } }),
    prisma.ticket.findMany({ where: { status: { not: 'CANCELLED' }, OR: [{ tripId }, { userId: { in: memberIds }, tripId: null, event: { startAt: { gte: new Date(`${trip.startDay}T05:00:00Z`), lt: new Date(`${addJmDays(trip.endDay!, 1)}T05:00:00Z`) } } }] }, include: { event: { select: { title: true, startAt: true } } } }),
    prisma.tripStop.findMany({ where: { tripId }, include: { votes: { include: { member: { select: { userId: true, name: true } } } }, vendor: { select: { name: true } }, experience: { select: { name: true } } } }),
    prisma.tripPackage.findMany({ where: { tripId } }),
  ])
  const items: PlanItem[] = []
  const inPackage = new Map<string, PlanItem[]>()
  for (const b of [...bookings, ...guestOf]) {
    const people = [b.userId, ...b.guests.map(g => g.userId)]
    const mine = people.includes(userId)
    const name = b.bookable?.name ?? b.vendor?.name ?? 'Booking'
    const item: PlanItem = {
      type: 'booking', id: b.id, day: jmDay(b.date), time: b.time ?? jmTime(b.date), status: b.status,
      title: mine ? name : `${nameOf.get(b.userId) ?? 'Someone'}: ${name}`,
      people: people.map(p => nameOf.get(p) ?? '').filter(Boolean), mine,
      ...(mine ? { priceCents: b.priceCents, code: b.code, qr: b.code ? `ETA-BK:${b.code}` : null } : {}),
    }
    if (b.packageId && packages.some(p => p.id === b.packageId)) inPackage.set(b.packageId, [...(inPackage.get(b.packageId) ?? []), item])
    else items.push(item)
  }
  // A smart package is one group on the plan: its bookings and walk-in stops in order.
  const { packageStops } = await import('@/lib/packages')
  for (const p of packages) {
    const mine = p.userId === userId
    const booked = inPackage.get(p.id) ?? []
    const stopsInOrder: PlanItem[] = packageStops(p).map(s => booked.find(b => b.id === s.bookingId)
      ?? { type: 'booking' as const, id: `${p.id}:${s.id}`, day: p.day, time: s.time, title: mine ? `${s.name} · walk in, pay there` : s.name, people: [], mine, status: 'WALK_IN' })
    items.push({
      type: 'package', id: p.id, day: p.day, time: stopsInOrder[0]?.time ?? null,
      title: mine ? p.title : `${nameOf.get(p.userId) ?? 'Someone'}: ${p.title}`,
      people: Array.from(new Set(booked.flatMap(b => b.people))), mine, stops: stopsInOrder,
      ...(mine ? { priceCents: booked.reduce((n, b) => n + (b.priceCents ?? 0), 0) } : {}),
    })
  }
  for (const t of tickets) {
    if (!t.event) continue
    const mine = t.userId === userId
    items.push({ type: 'ticket', id: t.id, day: jmDay(t.event.startAt), time: jmTime(t.event.startAt), title: mine ? t.event.title : `${nameOf.get(t.userId) ?? 'Someone'}: ${t.event.title}`, people: [nameOf.get(t.userId) ?? ''].filter(Boolean), mine, ...(mine ? { code: t.code } : {}) })
  }
  const ideas = stops.map(s => {
    const likers = s.votes.filter(v => v.value > 0).map(v => first(v.member.name))
    return { type: 'idea' as const, id: s.id, day: s.day ?? '', time: s.time, title: s.vendor?.name ?? s.experience?.name ?? s.note ?? 'Idea', people: [], mine: false, likes: likers.length, likedBy: likedLine(likers) }
  }).sort((a, b) => b.likes - a.likes)
  // Travel: arrival, moving between towns, departure.
  const travel: PlanItem[] = []
  if (trip.arrivalFlight || trip.arrivalAirport) travel.push({ type: 'travel', id: `${trip.id}:arrive`, day: trip.startDay!, time: trip.arrivalAt ? jmTime(trip.arrivalAt) : null, title: `Arrive${trip.arrivalFlight ? ` · ${trip.arrivalFlight}` : ''}${trip.arrivalAirport ? ` into ${trip.arrivalAirport}` : ''}`, people: [], mine: true })
  trip.legs.slice(1).forEach(l => travel.push({ type: 'travel', id: `${trip.id}:leg:${l.id}`, day: l.startDay, time: null, title: `Move to ${townName(l.city)}`, people: [], mine: true }))
  travel.push({ type: 'travel', id: `${trip.id}:depart`, day: trip.endDay!, time: null, title: 'Last day', people: [], mine: true })

  const days: Array<{ day: string; booked: PlanItem[]; ideas: PlanItem[]; travel: PlanItem[] }> = []
  for (let d = trip.startDay!; d <= trip.endDay!; d = addJmDays(d, 1)) {
    days.push({
      day: d,
      booked: items.filter(i => i.day === d).sort((a, b) => (a.time ?? '').localeCompare(b.time ?? '')),
      ideas: ideas.filter(i => i.day === d),
      travel: travel.filter(i => i.day === d),
    })
  }
  // Someone who joins an active trip sees the plan from today on.
  const from = trip.state === 'ACTIVE' ? jmDay(now) : trip.startDay!
  return { tripId, state: trip.state, days: days.filter(d => d.day >= from), unscheduledIdeas: ideas.filter(i => !i.day) }
}

// ── Timed work ───────────────────────────────────────────────────────────

/** Every few minutes: end trips after 11:59 pm on the last day, and ask "Still here?" at 6 pm. */
export async function runTripJobs(now = new Date()) {
  const s = await settings('trips')
  const today = jmDay(now)
  const out = { ended: 0, asked: 0 }
  // Active trips end at 11:59 pm Jamaica time on the last day; a trip never started ends the day after its last day.
  const lastMinute = jmTime(now) >= '23:59'
  const due = await prisma.trip.findMany({
    where: { OR: [{ state: 'ACTIVE', endDay: lastMinute ? { lte: today } : { lt: today } }, { state: 'UPCOMING', endDay: { lt: today } }] },
    select: { id: true },
  })
  for (const t of due) {
    if ((await endTrip(t.id, now)).ended) out.ended++
  }
  if (jmTime(now) >= s.stillHereAt) {
    const due = await prisma.trip.findMany({ where: { state: 'ACTIVE', endDay: today, stillHereAskedAt: null }, include: { members: { where: ON_TRIP } } })
    for (const t of due) {
      const c = await prisma.trip.updateMany({ where: { id: t.id, stillHereAskedAt: null }, data: { stillHereAskedAt: now } })
      if (!c.count) continue
      for (const m of t.members) if (m.userId) await notifyUser(m.userId, 'trips', `trip:${t.id}:still-here:${today}`, { title: 'Still here?', body: 'Extend your trip so your wallet isn’t refunded tonight', url: `/trip/${t.id}?extend=1` })
      out.asked++
    }
  }
  return out
}

// ── Helpers ──────────────────────────────────────────────────────────────

async function notifyCrew(tripId: string, exceptUserId: string, key: string, title: string, body: string) {
  const members = await prisma.tripMember.findMany({ where: { tripId, ...ON_TRIP, userId: { not: exceptUserId } }, select: { userId: true } })
  for (const m of members) if (m.userId) await notifyUser(m.userId, 'crew', `trip:${tripId}:${key}`, { title, body, url: `/trip/${tripId}` })
}

/**
 * Copies the current trip (active, else the nearest upcoming, else the last
 * ended) onto the User row, which reminders, the recap and nudges read.
 */
export async function syncUserTrip(userId: string): Promise<void> {
  const trips = await prisma.trip.findMany({ where: { state: { not: 'CANCELLED' }, startDay: { not: null }, members: { some: { userId, ...ON_TRIP } } }, orderBy: { startDay: 'asc' } })
  const today = jmDay()
  const pick = trips.find(t => t.state === 'ACTIVE') ?? trips.find(t => t.state === 'UPCOMING' && t.endDay! >= today) ?? trips.filter(t => t.state === 'ENDED').pop() ?? null
  await prisma.user.update({
    where: { id: userId },
    data: pick
      ? { tripStart: new Date(`${pick.startDay}T05:00:00Z`), tripEnd: new Date(`${pick.endDay}T05:00:00Z`), stayName: pick.stayName, stayCity: pick.stayCity ?? pick.city, stayAccommodationId: pick.stayAccommodationId, stayLat: pick.stayLat, stayLng: pick.stayLng }
      : { tripStart: null, tripEnd: null },
  }).catch(() => {})
}

/** The person's trips that are live (for Home and booking). */
export async function liveTripsFor(userId: string) {
  return prisma.trip.findMany({ where: { state: { in: [...LIVE_STATES] }, members: { some: { userId, ...ON_TRIP } } }, include: TRIP_FULL, orderBy: { startDay: 'asc' } })
}

export { townName }
