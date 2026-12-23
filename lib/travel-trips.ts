// lib/travel-trips.ts — the app's trip API (Home, the stage, the trip
// screens) over the one trip in lib/trip.ts (Spec 4). The shapes the app
// already reads (TripView / TripLite) are kept; the rules live in lib/trip.ts.
//   tripsFor       every trip the user is on, shaped for the app
//   createTrip     a new trip (dates, town or towns, optional stay)
//   updateTrip     organiser changes; a crew member's change is a suggestion
//   pastTripStats  places, sunsets, % explored and points for a past trip
import { prisma } from '@/lib/prisma'
import type { CityCode } from '@/lib/regions'
import type { TripLite } from '@/lib/stage'
import * as T from '@/lib/trip'
import { shortName } from '@/lib/privacy'

export { TripError, syncUserTrip, newLinkCode as newInviteCode } from '@/lib/trip'
type Row = T.FullTrip

export interface TripView extends TripLite {
  ownerId: string
  isOwner: boolean
  state: 'UPCOMING' | 'ACTIVE' | 'ENDED' | 'CANCELLED'
  linkEnabled: boolean
  pendingChange: { id: string; start: string; end: string; proposedBy: string; mine: boolean; approvedByMe: boolean } | null
  welcomeBackClaimed: boolean
  stillHereAsked: boolean
}

export function shape(t: Row, userId: string, extra: { returning?: boolean; visitedTown?: boolean } = {}): TripView {
  const change = t.changes[0] ?? null
  const organiser = t.members.find(m => m.isOwner)
  const name = (uid: string) => shortName(t.members.find(m => m.userId === uid)?.user?.name ?? '').split(' ')[0]
  return {
    id: t.id,
    kind: t.kind === 'GETAWAY' ? 'GETAWAY' : 'VISIT',
    status: t.state,
    state: t.state,
    city: (t.legs[0]?.city ?? t.city) as CityCode,
    start: t.startDay!,
    end: t.endDay!,
    legs: t.legs.map(l => ({ city: l.city as CityCode, start: l.startDay, end: l.endDay })),
    stayName: t.stayName,
    stayCity: (t.stayCity as CityCode | null) ?? null,
    stayLat: t.stayLat,
    stayLng: t.stayLng,
    stayAccommodationId: t.stayAccommodationId,
    partnerCode: null,
    arrivalAirport: t.arrivalAirport,
    arrivedAt: t.activatedAt?.toISOString() ?? null,
    createdAt: t.createdAt.toISOString(),
    members: t.members.length > 1 ? t.members.map(m => ({ id: m.userId!, name: shortName(m.user?.name ?? m.name).split(' ')[0], avatarUrl: m.user?.avatarUrl ?? null })) : [],
    inviteCode: t.linkEnabled ? t.linkCode : null,
    linkEnabled: t.linkEnabled,
    ownerId: organiser?.userId ?? t.ownerId ?? '',
    isOwner: organiser?.userId === userId,
    pendingChange: change ? { id: change.id, start: change.startDay ?? t.startDay!, end: change.endDay ?? t.endDay!, proposedBy: name(change.proposedById), mine: change.proposedById === userId, approvedByMe: false } : null,
    welcomeBackClaimed: Boolean(t.welcomeBackRedemptionId),
    stillHereAsked: Boolean(t.stillHereAskedAt),
    ...extra,
  }
}

/** Trips the user is on, newest first (cancelled ones dropped); flags returning travelers and towns they've been to. */
export async function tripsFor(userId: string): Promise<TripView[]> {
  const rows = await prisma.trip.findMany({
    where: { state: { not: 'CANCELLED' }, startDay: { not: null }, members: { some: { userId, ...T.ON_TRIP } } },
    include: T.TRIP_FULL,
    orderBy: { startDay: 'desc' },
  })
  const ended = rows.filter(r => r.state === 'ENDED')
  return rows.map(r => {
    const before = ended.filter(e => e.id !== r.id && e.endDay! < r.startDay!)
    return shape(r, userId, { returning: before.length > 0, visitedTown: before.some(e => e.city === r.city || e.legs.some(l => r.legs.some(x => x.city === l.city))) })
  })
}

export async function tripFor(userId: string, id: string): Promise<Row> {
  return (await T.tripForMember(userId, id)).trip
}

export interface TripInput {
  kind?: 'VISIT' | 'GETAWAY' | 'CRUISE'
  city: string
  start: string
  end: string
  stayName?: string | null
  stayCity?: string | null
  stayAccommodationId?: string | null
  stayLat?: number | null
  stayLng?: number | null
  partnerPropertyId?: string | null
  arrivalAirport?: string | null
  arrivalFlight?: string | null
  legs?: Array<{ city: string; start: string; end: string }>
  status?: 'UPCOMING' | 'ACTIVE'
}

export async function createTrip(userId: string, input: TripInput): Promise<TripView> {
  const legs = input.legs?.length ? input.legs : [{ city: input.city, start: input.start, end: input.end }]
  const t = await T.createTrip(userId, { ...input, legs, activate: input.status === 'ACTIVE' })
  return shape(t, userId)
}

export type TripPatch = Partial<Omit<TripInput, 'status'>> & { status?: 'UPCOMING' | 'ACTIVE' | 'ENDED'; confirm?: boolean }

/**
 * Edits a trip. ACTIVE = "Start your trip" (a tap), ENDED = End trip early.
 * Towns, dates and stay: the organiser's change applies (shortening shows
 * the refunds first: confirm); a crew member's change waits for the organiser.
 */
export async function updateTrip(userId: string, id: string, patch: TripPatch): Promise<{ trip: TripView; pending: boolean; preview?: T.ChangePreview }> {
  const { trip } = await T.tripForMember(userId, id)
  if (patch.status === 'ACTIVE') await T.activateTrip(userId, id)
  if (patch.status === 'ENDED') await T.endTripEarly(userId, id)
  const stay: T.StayInput = {}
  for (const k of ['stayName', 'stayCity', 'stayAccommodationId', 'stayLat', 'stayLng', 'partnerPropertyId'] as const) if (patch[k] !== undefined) (stay as Record<string, unknown>)[k] = patch[k]
  const datesChanged = (patch.start && patch.start !== trip.startDay) || (patch.end && patch.end !== trip.endDay) || patch.legs || (patch.city && patch.city !== trip.city)
  let pending = false
  let preview: T.ChangePreview | undefined
  if (datesChanged || Object.keys(stay).length) {
    const legs = patch.legs ?? (patch.city || patch.start || patch.end ? (trip.legs.length > 1 && !patch.city ? undefined : [{ city: patch.city ?? trip.city, start: patch.start ?? trip.startDay!, end: patch.end ?? trip.endDay! }]) : undefined)
    const r = await T.changeTrip(userId, id, { ...stay, ...(datesChanged ? { start: patch.start ?? trip.startDay!, end: patch.end ?? trip.endDay!, ...(legs ? { legs } : {}) } : {}) }, { confirm: patch.confirm })
    if ('suggested' in r) pending = true
    if ('needsConfirm' in r) throw new T.TripError('Shortening the trip cancels these bookings. Confirm to go ahead.', 'CONFIRM', 409, { preview: r.preview })
    if ('applied' in r && r.preview) preview = r.preview
  }
  const other: Record<string, unknown> = {}
  if (patch.kind && (await T.memberOf(id, userId))?.isOwner) other.kind = patch.kind
  if (patch.arrivalAirport !== undefined && (await T.memberOf(id, userId))?.isOwner) other.arrivalAirport = patch.arrivalAirport
  if (patch.arrivalFlight !== undefined && (await T.memberOf(id, userId))?.isOwner) other.arrivalFlight = patch.arrivalFlight
  if (Object.keys(other).length) await prisma.trip.update({ where: { id }, data: other })
  const fresh = (await T.loadTrip(id))!
  return { trip: shape(fresh, userId), pending, ...(preview ? { preview } : {}) }
}

/** The organiser approves or declines a crew member's suggested change. */
export async function answerChange(userId: string, tripId: string, changeId: string, approve: boolean, confirm = false): Promise<TripView> {
  const r = await T.answerChange(userId, tripId, changeId, approve, { confirm })
  if ('needsConfirm' in r) throw new T.TripError('Approving this cancels some bookings. Confirm to go ahead.', 'CONFIRM', 409, { preview: r.preview })
  return shape((await T.loadTrip(tripId))!, userId)
}

/** The organiser cancels the trip (confirm after the preview); anyone else leaves it. */
export async function deleteTrip(userId: string, id: string, confirm = false) {
  const { organiser } = await T.tripForMember(userId, id)
  if (!organiser) return { left: true, ...(await T.leaveTrip(userId, id)) }
  const r = await T.cancelTrip(userId, id, { confirm })
  if ('preview' in r && !('cancelled' in r)) {
    if (r.preview.bookings.length) throw new T.TripError('Cancelling the trip cancels these bookings. Confirm to go ahead.', 'CONFIRM', 409, { preview: r.preview })
    return T.cancelTrip(userId, id, { confirm: true })
  }
  return r
}

/** Joining a friend's trip by its link. */
export async function joinTrip(userId: string, code: string, opts: { merge?: boolean; inviterId?: string | null } = {}): Promise<TripView> {
  return shape(await T.joinTrip(userId, code, opts), userId)
}

export const invitePreview = T.linkPreview

/** Places, sunsets, % of the town explored, points and three photos for a past trip. */
export async function pastTripStats(userId: string, trip: { city: string; startDay: string | null; endDay: string | null }) {
  const from = new Date(`${trip.startDay}T05:00:00Z`)
  const to = new Date(new Date(`${trip.endDay}T05:00:00Z`).getTime() + 86400000)
  const [checkIns, stories, townVendors, points] = await Promise.all([
    prisma.checkIn.findMany({ where: { userId, createdAt: { gte: from, lt: to } }, select: { createdAt: true, vendorId: true, photoSpotId: true, points: true, vendor: { select: { images: true, city: true } }, photoSpot: { select: { officialPhoto: true } } }, orderBy: { createdAt: 'asc' } }),
    prisma.story.findMany({ where: { userId, createdAt: { gte: from, lt: to } }, select: { imageUrl: true }, orderBy: { createdAt: 'asc' }, take: 6 }),
    prisma.vendor.count({ where: { city: trip.city as never, visibleInMarketplace: true, isTransport: false } }),
    prisma.discovery.aggregate({ where: { userId, createdAt: { gte: from, lt: to } }, _sum: { points: true } }),
  ])
  const places = new Set(checkIns.map(c => c.vendorId ?? c.photoSpotId).filter(Boolean)).size
  const inTown = new Set(checkIns.filter(c => c.vendor?.city === trip.city).map(c => c.vendorId)).size
  const nights = Math.max(1, Math.round((to.getTime() - from.getTime()) / 86400000) - 1)
  const photos = [...stories.map(s => s.imageUrl), ...checkIns.map(c => c.vendor?.images[0] ?? c.photoSpot?.officialPhoto ?? null)].filter((u): u is string => Boolean(u))
  return {
    places,
    sunsets: nights,
    explored: townVendors ? Math.min(100, Math.round((inTown / townVendors) * 100)) : 0,
    points: checkIns.reduce((s, c) => s + c.points, 0) + (points._sum.points ?? 0),
    photos: Array.from(new Set(photos)).slice(0, 3),
  }
}

/** % of each town's places the user has checked in at (Plan My Next Trip's "Been here · 34% explored"). */
export async function exploredByTown(userId: string): Promise<Record<string, number>> {
  const [mine, totals] = await Promise.all([
    prisma.checkIn.findMany({ where: { userId, vendorId: { not: null } }, select: { vendorId: true, vendor: { select: { city: true } } }, distinct: ['vendorId'] }),
    prisma.vendor.groupBy({ by: ['city'], where: { visibleInMarketplace: true, isTransport: false }, _count: { _all: true } }),
  ])
  const visited: Record<string, number> = {}
  for (const c of mine) if (c.vendor) visited[c.vendor.city] = (visited[c.vendor.city] ?? 0) + 1
  const out: Record<string, number> = {}
  for (const row of totals) if (visited[row.city]) out[row.city] = Math.min(100, Math.max(1, Math.round((visited[row.city] / row._count._all) * 100)))
  return out
}
