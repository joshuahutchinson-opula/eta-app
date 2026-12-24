// lib/biz.ts — the Business App's rules (Spec 7): who may do what inside a
// business (the staff roles table, enforced here on the server), the business
// states (seen, paid and booked only while LIVE), joining and approval.
import { refundWallet } from '@/lib/wallet-pay'
import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import type { BusinessMember, BusinessRole, BusinessState, Vendor } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { requireUser, type AuthedUser } from '@/lib/auth-server'
import { requireAdminReason } from '@/lib/admin'
import { jmDay } from '@/lib/jm-time'

// ── Staff roles ──────────────────────────────────────────────────────────

export type BizPermission =
  | 'take_payments' // Show the QR and take payments, Make a bill
  | 'bookings'      // accept, decline, mark arrived, scan booking
  | 'door'          // Door mode
  | 'edit_listing'  // listing, menu, deals, events, Closed today
  | 'refund'        // refund a payment (managers up to their limit)
  | 'see_money'     // Money screen, payouts, statements
  | 'owner'         // bank details, staff, closing the business

const TABLE: Record<BusinessRole, BizPermission[]> = {
  OWNER: ['take_payments', 'bookings', 'door', 'edit_listing', 'refund', 'see_money', 'owner'],
  MANAGER: ['take_payments', 'bookings', 'door', 'edit_listing', 'refund'],
  STAFF: ['take_payments', 'bookings', 'door'],
  // Door staff a promoter adds for one night (Spec 5): Door mode only.
  DOOR: ['door'],
}

type Member = Pick<BusinessMember, 'role' | 'canSeeMoney' | 'refundLimitCents' | 'removedAt'>

export function can(member: Member | null | undefined, perm: BizPermission): boolean {
  if (!member || member.removedAt) return false
  if (perm === 'see_money' && member.role === 'MANAGER') return member.canSeeMoney
  return TABLE[member.role].includes(perm)
}

/** The most this member can refund in one go, in US cents (Infinity for owners). */
export function refundLimitCents(member: Member): number {
  if (member.role === 'OWNER') return Infinity
  if (member.role === 'MANAGER') return member.refundLimitCents ?? 0
  return 0
}

export function permissionsOf(member: Member): BizPermission[] {
  return (['take_payments', 'bookings', 'door', 'edit_listing', 'refund', 'see_money', 'owner'] as BizPermission[]).filter(p => can(member, p))
}

type VendorRow = Pick<Vendor, 'id' | 'name' | 'state' | 'closedOn' | 'businessTypes'>
export type BizAccess =
  | { ok: true; user: AuthedUser; member: BusinessMember | null; vendor: VendorRow; asAdmin: boolean }
  | { ok: false; response: NextResponse }

const forbidden = (msg = 'Your role in this business can’t do that') =>
  ({ ok: false as const, response: NextResponse.json({ error: msg, code: 'FORBIDDEN' }, { status: 403 }) })

// ETA admins can help with a listing, bookings and the door (each change
// needs a reason and is logged), never with money, refunds or staff.
const ADMIN_MAY: BizPermission[] = ['edit_listing', 'bookings', 'door']

/**
 * The gate for every Business App route: a signed-in member of this business
 * whose role allows `perm`. Checked on every request, so a removed staff
 * member loses access at once.
 */
export async function requireBusiness(request: Request, vendorId: string, perm: BizPermission): Promise<BizAccess> {
  const auth = await requireUser(request)
  if (!auth.ok) return auth
  const vendor = await prisma.vendor.findUnique({ where: { id: vendorId }, select: { id: true, name: true, state: true, closedOn: true, businessTypes: true } })
  if (!vendor) return { ok: false, response: NextResponse.json({ error: 'Not found' }, { status: 404 }) }
  const member = await prisma.businessMember.findUnique({ where: { vendorId_userId: { vendorId, userId: auth.user.id } } })
  if (member && !member.removedAt) {
    if (!can(member, perm)) return forbidden()
    if (vendor.state === 'REMOVED' && perm !== 'see_money' && perm !== 'owner') return forbidden('This business has been removed from ETA')
    return { ok: true, user: auth.user, member, vendor, asAdmin: false }
  }
  if (auth.user.role === 'ADMIN' && ADMIN_MAY.includes(perm)) {
    const gate = await requireAdminReason(request, auth.user, { targetType: 'Vendor', targetId: vendorId })
    if (gate) return { ok: false, response: gate }
    return { ok: true, user: auth.user, member: null, vendor, asAdmin: true }
  }
  return forbidden('Only this business’s team can do that')
}

// ── States ───────────────────────────────────────────────────────────────

export const isClosedToday = (v: { closedOn: string | null }, now = new Date()) => v.closedOn === jmDay(now)

/** Guests can see it (lists filter this in lib/prisma.ts; detail pages call this). */
export const isVisible = (v: { state: BusinessState }) => v.state === 'LIVE'

/** Why a guest can't pay this business right now, or null if they can. */
export function cantPayReason(v: { state: BusinessState; name: string }): string | null {
  if (v.state === 'LIVE') return null
  if (v.state === 'PAUSED') return `${v.name} isn’t taking ETA payments right now.`
  return `${v.name} isn’t set up to be paid on ETA.`
}

/** Why a guest can't book this business now (new bookings only), or null. */
export function cantBookReason(v: { state: BusinessState; name: string; closedOn: string | null }, now = new Date()): string | null {
  if (v.state !== 'LIVE') return `${v.name} isn’t taking bookings on ETA right now.`
  if (isClosedToday(v, now)) return `${v.name} is closed today.`
  return null
}

/**
 * Is this business's earned money held back from payouts right now? Paused
 * businesses are still paid unless under fraud review; a bank change holds
 * the next payout for a few days; a removed business is paid 30 days after
 * removal (less refunds and chargebacks).
 */
export function payoutHeld(v: { fraudReview: boolean; payoutHoldUntil: Date | null; state: BusinessState; removedAt: Date | null }, now = new Date()): boolean {
  if (v.fraudReview) return true
  if (v.payoutHoldUntil && v.payoutHoldUntil > now) return true
  if (v.state === 'REMOVED' && v.removedAt && now.getTime() - v.removedAt.getTime() < 30 * 86_400_000) return true
  return false
}

export class BizError extends Error {
  constructor(message: string, public code: string, public status = 409) { super(message) }
}

/** The answer a guest route gives when a business can't be paid or booked. */
export function notAvailable(message: string): NextResponse {
  return NextResponse.json({ error: message, code: 'BUSINESS_NOT_AVAILABLE' }, { status: 409 })
}

async function setState(vendorId: string, state: BusinessState, reason: string | null, extra: Record<string, unknown> = {}) {
  return prisma.vendor.update({ where: { id: vendorId }, data: { state, stateReason: reason, stateChangedAt: new Date(), ...extra } })
}

// ── Joining ETA ──────────────────────────────────────────────────────────

// Drivers (TRANSPORT) and tour operators (labelled "tour") need a checked licence.
const needsLicence = (v: { isTransport: boolean; category: string; labels: string[] }) => v.isTransport || v.category === 'TRANSPORT' || v.labels.includes('tour')

/** The name a draft application carries until the owner gives the real one. */
export const DRAFT_NAME_PREFIX = 'New business in '
export const draftName = (area: string) => `${DRAFT_NAME_PREFIX}${area}`.slice(0, 80)

/**
 * What's still missing before ETA can approve. A business applies after step 2
 * (what you do, where you are); its name, a photo, a phone number and opening
 * hours come before approval, then the owner's ID, bank details, the agreement
 * and (drivers, tours) a checked licence.
 */
export async function approvalMissing(vendorId: string): Promise<string[]> {
  const v = await prisma.vendor.findUniqueOrThrow({
    where: { id: vendorId },
    include: { members: { where: { role: 'OWNER', removedAt: null }, include: { user: { select: { idVerifiedAt: true } } } }, agreementAcceptances: { select: { id: true } } },
  })
  const missing: string[] = []
  if (v.name.startsWith(DRAFT_NAME_PREFIX)) missing.push('name')
  if (!v.images.length) missing.push('photos')
  if (!v.phone) missing.push('phone')
  if (!v.hours) missing.push('hours')
  if (!v.members.some(m => m.user.idVerifiedAt)) missing.push('owner_id')
  if (!v.bankAccountRef || !v.bankAccountName || !v.trn) missing.push('bank_details')
  if (!v.agreementAcceptances.length) missing.push('agreement')
  if (needsLicence(v) && !v.licenceCheckedAt) missing.push('licence')
  return missing
}

/** The set-up checklist that takes an approved business live (Joining step 6). */
export async function goLiveMissing(vendorId: string): Promise<string[]> {
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, include: { _count: { select: { menuItems: true } } } })
  const missing: string[] = []
  if (!v.images.length) missing.push('photos')
  if (!v.labels.length) missing.push('labels')
  if (!v._count.menuItems && !v.priceRange) missing.push('menu_or_prices')
  if (!v.hours) missing.push('hours')
  return missing
}

export async function approveBusiness(vendorId: string, reason: string) {
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { state: true } })
  if (v.state !== 'APPLIED' && v.state !== 'DECLINED') throw new BizError('Only an application can be approved', 'BAD_STATE')
  const missing = await approvalMissing(vendorId)
  if (missing.length) throw new BizError(`Can’t approve yet: missing ${missing.join(', ')}`, 'NOT_READY')
  await setState(vendorId, 'APPROVED', reason, { approvedAt: new Date() })
  // A listing that's already set up goes straight on.
  return tryGoLive(vendorId)
}

export async function declineBusiness(vendorId: string, reason: string) {
  return setState(vendorId, 'DECLINED', reason)
}

/** Approved + checklist done → LIVE. Returns the new state. */
export async function tryGoLive(vendorId: string): Promise<BusinessState> {
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { state: true } })
  if (v.state !== 'APPROVED') return v.state
  if ((await goLiveMissing(vendorId)).length) return 'APPROVED'
  await setState(vendorId, 'LIVE', null)
  return 'LIVE'
}

/**
 * Paused: hidden, no new bookings. Existing bookings stay and money already
 * earned is still paid out, unless `fraud` (then payouts hold too).
 */
export async function pauseBusiness(vendorId: string, reason: string, opts: { fraud?: boolean } = {}) {
  return setState(vendorId, 'PAUSED', reason, { fraudReview: Boolean(opts.fraud) })
}

export async function unpauseBusiness(vendorId: string) {
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { state: true } })
  if (v.state !== 'PAUSED') throw new BizError('This business isn’t paused', 'BAD_STATE')
  return setState(vendorId, 'LIVE', null, { fraudReview: false })
}

/**
 * Removed is final: future bookings and tickets are refunded in full to the
 * guests' wallets, and the business is hidden. What it's owed is paid out
 * after 30 days, less refunds and chargebacks (Stage 7 payouts).
 */
export async function removeBusiness(vendorId: string, reason: string): Promise<{ refundedBookings: number; refundedTickets: number }> {
  const now = new Date()
  const [bookings, tickets] = await Promise.all([
    prisma.booking.findMany({
      where: { status: { in: ['CONFIRMED', 'PENDING'] }, date: { gt: now }, vendorId },
      select: { id: true, userId: true, totalPrice: true, status: true, transactions: { where: { type: 'PAYMENT', status: 'COMPLETED' }, select: { amount: true } } },
    }),
    // Older tickets (before ticket types); newer ones go through cancelEvent below.
    prisma.ticket.findMany({ where: { status: 'CONFIRMED', typeId: null, userId: { not: null }, event: { vendorId, startAt: { gt: now } } }, select: { id: true, userId: true, totalPrice: true, transactionId: true, event: { select: { title: true } } } }),
  ])
  const name = (await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true } })).name
  await prisma.$transaction(async tx => {
    for (const b of bookings) {
      // In full: whatever the guest paid for it.
      const paid = b.transactions.reduce((s, t) => s + t.amount, 0)
      const done = await tx.booking.updateMany({ where: { id: b.id, status: { in: ['CONFIRMED', 'PENDING'] } }, data: { status: 'CANCELLED', cancelledAt: now, refundAmount: paid } })
      if (done.count && paid > 0) {
        await refundWallet(tx, { userId: b.userId, cents: Math.round(paid * 100), bookingId: b.id, vendorId, description: `Refund · ${name} (removed from ETA)` })
      }
    }
    for (const t of tickets) {
      const done = await tx.ticket.updateMany({ where: { id: t.id, status: 'CONFIRMED' }, data: { status: 'CANCELLED', cancelledAt: now, refundAmount: t.totalPrice } })
      if (done.count && t.totalPrice > 0) {
        await refundWallet(tx, { userId: t.userId!, cents: Math.round(t.totalPrice * 100), paymentId: t.transactionId, vendorId, description: `Refund · ${t.event.title} (cancelled)` })
      }
    }
    await tx.vendor.update({ where: { id: vendorId }, data: { state: 'REMOVED', stateReason: reason, stateChangedAt: now, removedAt: now, live: false, open: false } })
  })
  // Their future events are cancelled, every ticket refunded in full (Spec 5).
  const { cancelFutureEvents } = await import('@/lib/promoter')
  const events = await cancelFutureEvents(vendorId, now)
  return { refundedBookings: bookings.length, refundedTickets: tickets.length + events.refunded }
}

// ── Bank details ─────────────────────────────────────────────────────────

// The account number is kept encrypted (AES-256-GCM); screens show the last 4.
function bankKey(): Buffer {
  const secret = process.env.BANK_DETAILS_KEY || process.env.JWT_SECRET
  if (!secret) throw new Error('BANK_DETAILS_KEY is not set')
  return crypto.createHash('sha256').update(secret).digest()
}

export function sealAccountNumber(n: string): string {
  const iv = crypto.randomBytes(12)
  const c = crypto.createCipheriv('aes-256-gcm', bankKey(), iv)
  const body = Buffer.concat([c.update(n, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), body].map(b => b.toString('base64url')).join('.')
}

export function openAccountNumber(sealed: string): string {
  const [iv, tag, body] = sealed.split('.').map(s => Buffer.from(s, 'base64url'))
  const d = crypto.createDecipheriv('aes-256-gcm', bankKey(), iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(body), d.final()]).toString('utf8')
}

/** A short view of the business for the Business App. */
export function bizView(v: Vendor, member: BusinessMember | null) {
  return {
    id: v.id, name: v.name, state: v.state, stateReason: v.stateReason, businessTypes: v.businessTypes,
    category: v.category, city: v.city, neighborhood: v.neighborhood, lat: v.lat, lng: v.lng,
    description: v.description, images: v.images, videos: v.videos, phone: v.phone, hours: v.hours,
    priceRange: v.priceRange, labels: v.labels, bestTimes: v.bestTimes, visitMinutes: v.visitMinutes,
    adultOnly: v.adultOnly, closedToday: isClosedToday(v), acceptsReservations: v.acceptsReservations,
    dishOfDay: v.dishOfDay, pendingChanges: v.pendingChanges,
    bank: v.bankAccountLast4 ? { name: v.bankAccountName, bank: v.bankName, last4: v.bankAccountLast4 } : null,
    payoutHoldUntil: v.payoutHoldUntil,
    role: member?.role ?? null,
    permissions: member ? permissionsOf(member) : [],
  }
}
