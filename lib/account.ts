// lib/account.ts — closing an account, Download my data, and moving a
// guest's phone data into a new account (Spec 6).
//
// Closing (Profile → Privacy → Close account):
//   1. future bookings and tickets are cancelled under their own rules, and
//      their refunds land in the wallet;
//   2. the wallet is refunded to the card (held while paused for fraud);
//   3. every phone is signed out and the account is hidden (closedAt).
// Signing in within 30 days reopens it with its points and trips (the
// refunded wallet stays refunded). After 30 days wipeClosedAccounts() wipes
// name, email, phone, photo and location. Payment and booking records stay,
// without the name; reviews and stories stay as "Former ETA member".
import { prisma } from '@/lib/prisma'
import { settings } from '@/lib/settings'
import { parseTier, refundAmount } from '@/lib/cancellation'
import { refundWalletBalance, walletBalanceCents } from '@/lib/wallet'
import { signOutEverywhere } from '@/lib/sessions'
import { accountClosedEmail, dataExportEmail, send } from '@/lib/email'
import { formatJm } from '@/lib/jm-time'
import { siteUrl } from '@/lib/site-url'
import { cancelBooking, cancelRefundCents } from '@/lib/booking'
import { leaveAllTrips } from '@/lib/trip'

export class AccountError extends Error {
  constructor(message: string, readonly code = 'ACCOUNT') { super(message) }
}

// ---------- Closing ----------

export interface ClosePreview {
  walletCents: number
  walletHeld: boolean
  bookings: Array<{ id: string; title: string; date: Date; refundCents: number }>
  tickets: Array<{ id: string; title: string; startAt: Date; refundCents: number }>
  points: number
  blockedByBusiness: string[]
}

async function futureItems(userId: string, now = new Date()) {
  const [bookings, tickets] = await Promise.all([
    prisma.booking.findMany({
      where: { userId, status: { in: ['CONFIRMED', 'PENDING', 'REQUESTED'] }, date: { gt: now } },
      include: { bookable: { select: { name: true } }, experience: { select: { name: true, cancellationTier: true } }, accommodation: { select: { name: true, cancellationTier: true } }, vendor: { select: { name: true } } },
    }),
    prisma.ticket.findMany({ where: { userId, status: 'CONFIRMED', event: { startAt: { gt: now } } }, include: { event: { select: { title: true, startAt: true } } } }),
  ])
  return {
    bookings: bookings.map(b => ({
      id: b.id,
      title: b.bookable?.name ?? b.experience?.name ?? b.accommodation?.name ?? b.vendor?.name ?? 'Booking',
      date: b.date,
      // Bookings on the one system refund under their own rule (Spec 3); older stays by their tier.
      refundCents: b.bookableId ? cancelRefundCents(b, 'GUEST', now) : Math.round(refundAmount(parseTier(b.experience?.cancellationTier ?? b.accommodation?.cancellationTier), b.totalPrice, b.date, now) * 100),
      engine: Boolean(b.bookableId),
    })),
    tickets: tickets.map(t => ({ id: t.id, title: t.event.title, startAt: t.event.startAt, refundCents: Math.round(refundAmount('standard', t.totalPrice, t.event.startAt, now) * 100) })),
  }
}

export async function closePreview(userId: string): Promise<ClosePreview> {
  const [u, items, owned] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { points: true, pausedAt: true } }),
    futureItems(userId),
    ownedBusinessesBlockingClose(userId),
  ])
  return { walletCents: await walletBalanceCents(userId), walletHeld: Boolean(u?.pausedAt), ...items, points: u?.points ?? 0, blockedByBusiness: owned }
}

/** A sole owner must hand over or close the business in the business app first. */
async function ownedBusinessesBlockingClose(userId: string): Promise<string[]> {
  const owned = await prisma.businessMember.findMany({ where: { userId, role: 'OWNER', removedAt: null }, select: { vendorId: true, vendor: { select: { name: true } } } })
  const blocking: string[] = []
  for (const o of owned) {
    const others = await prisma.businessMember.count({ where: { vendorId: o.vendorId, role: 'OWNER', removedAt: null, userId: { not: userId } } })
    if (!others) blocking.push(o.vendor.name)
  }
  return blocking
}

export async function closeAccount(userId: string): Promise<{ refundedCents: number; heldCents: number; cancelledBookings: number; cancelledTickets: number; wipeOn: Date }> {
  const blocking = await ownedBusinessesBlockingClose(userId)
  if (blocking.length) throw new AccountError(`Hand over or close ${blocking.join(', ')} in the business app first.`, 'BUSINESS_OWNER')
  const now = new Date()
  const items = await futureItems(userId, now)

  // 1. Cancel future bookings and tickets under their rules; refunds to the wallet.
  for (const b of items.bookings) if (b.engine) await cancelBooking(b.id, 'GUEST', { userId }, now)
  await prisma.$transaction(async tx => {
    for (const b of items.bookings.filter(x => !x.engine)) {
      const done = await tx.booking.updateMany({ where: { id: b.id, status: { in: ['CONFIRMED', 'PENDING'] } }, data: { status: 'CANCELLED', cancelledAt: now, refundAmount: b.refundCents / 100 } })
      if (done.count && b.refundCents > 0) {
        await tx.user.update({ where: { id: userId }, data: { walletBalance: { increment: b.refundCents / 100 } } })
        await tx.transaction.create({ data: { userId, bookingId: b.id, amount: b.refundCents / 100, type: 'REFUND', status: 'COMPLETED', rail: 'ETA Wallet', description: `Refund · ${b.title} (account closed)` } })
      }
    }
    for (const t of items.tickets) {
      const done = await tx.ticket.updateMany({ where: { id: t.id, status: 'CONFIRMED' }, data: { status: 'CANCELLED', cancelledAt: now, refundAmount: t.refundCents / 100 } })
      if (done.count && t.refundCents > 0) {
        await tx.user.update({ where: { id: userId }, data: { walletBalance: { increment: t.refundCents / 100 } } })
        await tx.transaction.create({ data: { userId, amount: t.refundCents / 100, type: 'REFUND', status: 'COMPLETED', rail: 'ETA Wallet', description: `Refund · ${t.title} (account closed)` } })
      }
    }
  })

  // Off every trip: the organiser role passes to the longest-standing member (Spec 4).
  await leaveAllTrips(userId, now)

  // 2. The wallet goes back to the card (waits if the account is paused).
  const refund = await refundWalletBalance(userId, 'account_closed')

  // 3. Hidden and signed out everywhere.
  await prisma.user.update({ where: { id: userId }, data: { closedAt: now } })
  await signOutEverywhere(userId, 'account_closed')
  const days = (await settings('accounts')).closedWipeDays
  const wipeOn = new Date(now.getTime() + days * 86_400_000)
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } })
  if (u) await send(accountClosedEmail(u.email, formatJm(wipeOn, { month: 'long', day: 'numeric', year: 'numeric' })))
  return { refundedCents: refund.refundedCents, heldCents: refund.heldCents, cancelledBookings: items.bookings.length, cancelledTickets: items.tickets.length, wipeOn }
}

/** Signing in within the 30 days reopens the account. Returns false if it's past that. */
export async function reopenIfClosed(user: { id: string; closedAt: Date | null; wipedAt: Date | null }): Promise<boolean> {
  if (!user.closedAt) return true
  if (user.wipedAt) return false
  await prisma.user.update({ where: { id: user.id }, data: { closedAt: null } })
  return true
}

/** Wipes personal details of accounts closed more than accounts.closedWipeDays ago (cron). */
export async function wipeClosedAccounts(now = new Date()): Promise<number> {
  const days = (await settings('accounts')).closedWipeDays
  const due = await prisma.user.findMany({ where: { closedAt: { lte: new Date(now.getTime() - days * 86_400_000) }, wipedAt: null }, select: { id: true } })
  for (const u of due) await wipePersonalDetails(u.id)
  return due.length
}

/** Removes what's personal and anonymises the row; money and booking records stay. */
export async function wipePersonalDetails(userId: string): Promise<void> {
  await prisma.$transaction(async tx => {
    await tx.saved.deleteMany({ where: { userId } })
    await tx.savedList.deleteMany({ where: { userId } })
    await tx.eventInterest.deleteMany({ where: { userId } })
    await tx.storyView.deleteMany({ where: { userId } })
    await tx.instagramMention.deleteMany({ where: { userId } })
    await tx.tripRecap.deleteMany({ where: { userId } })
    await tx.gemConfirmation.deleteMany({ where: { userId } })
    await tx.safetyShare.deleteMany({ where: { userId } })
    await tx.notificationLog.deleteMany({ where: { userId } })
    await tx.alertSubscription.deleteMany({ where: { userId } })
    await tx.passwordResetToken.deleteMany({ where: { userId } })
    await tx.emailVerificationToken.deleteMany({ where: { userId } })
    await tx.session.deleteMany({ where: { userId } })
    await tx.passkey.deleteMany({ where: { userId } })
    await tx.phoneCheck.deleteMany({ where: { userId } })
    await tx.dataExport.deleteMany({ where: { userId } })
    await tx.closeFriend.deleteMany({ where: { OR: [{ ownerId: userId }, { friendId: userId }] } })
    await tx.booking.updateMany({ where: { userId }, data: { note: null } })
    await tx.tripMember.updateMany({ where: { userId }, data: { userId: null, name: 'Former member', sharingLocation: false, lat: null, lng: null, locationAt: null } })
    await tx.checkIn.updateMany({ where: { userId }, data: { lat: null, lng: null } }).catch(() => undefined)
    await tx.user.update({
      where: { id: userId },
      data: {
        email: `wiped+${userId}@deleted.invalid`,
        name: 'Former ETA member',
        password: null, phone: null, avatarUrl: null, bio: null, homeCountry: null, birthday: null,
        dateOfBirth: null, idPhotoUrl: null, idCheckRef: null,
        emergencyContactName: null, emergencyContactPhone: null,
        referralCode: null, leaderboardOptIn: false, instagramHandle: null,
        whatsappNumber: null, notifyWhatsapp: false,
        stayName: null, stayAccommodationId: null, stayLat: null, stayLng: null,
        exploreLastLat: null, exploreLastLng: null, exploreLastAt: null,
        wipedAt: new Date(), deletedAt: new Date(), tokenVersion: { increment: 1 },
      },
    })
  })
}

// ---------- Download my data ----------

/** Everything ETA holds about the person, as plain JSON. */
export async function exportAccount(userId: string) {
  const [user, bookings, tickets, transactions, pointsLedger, redemptions, donations, reviews, checkIns, saved, savedLists, stories, moments, trips, sessions, businesses, notifications] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId } }),
    prisma.booking.findMany({ where: { userId }, include: { experience: { select: { name: true } }, accommodation: { select: { name: true } }, vendor: { select: { name: true } } } }),
    prisma.ticket.findMany({ where: { userId }, include: { event: { select: { title: true, startAt: true, venueName: true } } } }),
    prisma.transaction.findMany({ where: { userId } }),
    prisma.pointsLedger.findMany({ where: { userId } }),
    prisma.redemption.findMany({ where: { userId } }),
    prisma.donation.findMany({ where: { userId } }),
    prisma.review.findMany({ where: { userId }, include: { vendor: { select: { name: true } }, experience: { select: { name: true } } } }),
    prisma.checkIn.findMany({ where: { userId }, include: { vendor: { select: { name: true } }, photoSpot: { select: { name: true } } } }),
    prisma.saved.findMany({ where: { userId } }),
    prisma.savedList.findMany({ where: { userId }, include: { items: true } }),
    prisma.story.findMany({ where: { userId } }),
    prisma.userMoment.findMany({ where: { userId } }),
    prisma.tripMember.findMany({ where: { userId }, include: { trip: { select: { name: true, kind: true, state: true, startDay: true, endDay: true, stayName: true, legs: { select: { city: true, startDay: true, endDay: true } } } } } }),
    prisma.session.findMany({ where: { userId }, select: { device: true, createdAt: true, lastUsedAt: true, revokedAt: true } }),
    prisma.businessMember.findMany({ where: { userId }, select: { role: true, createdAt: true, removedAt: true, vendor: { select: { name: true } } } }),
    prisma.notificationLog.findMany({ where: { OR: [{ userId }, { subscription: { userId } }] }, select: { title: true, body: true, createdAt: true, readAt: true } }),
  ])
  if (!user) return null
  const { password: _p, tokenVersion: _t, idCheckRef: _r, ...profile } = user
  return {
    exportedAt: new Date().toISOString(),
    account: profile,
    trips: trips.map(m => ({ trip: m.trip, organiser: m.isOwner, status: m.status, joinedAt: m.joinedAt })),
    bookings, tickets,
    payments: transactions,
    points: { ledger: pointsLedger, redemptions, donations },
    reviews, checkIns, saved, savedLists, stories, moments,
    signedInPhones: sessions, businesses, notifications,
  }
}

/** Builds the export, keeps it, and emails a download link. */
export async function requestDataExport(userId: string): Promise<{ id: string }> {
  const data = await exportAccount(userId)
  if (!data) throw new AccountError('Account not found')
  const row = await prisma.dataExport.create({ data: { userId, data: JSON.parse(JSON.stringify(data)) } })
  await send(dataExportEmail(data.account.email, `${siteUrl()}/account/data/${row.id}`))
  await prisma.dataExport.update({ where: { id: row.id }, data: { emailedAt: new Date() } })
  return { id: row.id }
}

// ---------- Guest data and links, after sign-up or sign-in ----------

export interface GuestClaim {
  referralCode?: string | null
  partnerCode?: string | null
  tripCode?: string | null
  saved?: Array<{ kind: 'VENDOR' | 'EXPERIENCE' | 'EVENT'; refId: string }>
  trip?: { city: string; start: string; end: string; stayName?: string | null } | null
  invites?: string[]
}

/**
 * Moves what a guest did on the phone into their account: saved places, the
 * trip they planned and trip invites they opened, plus the Bring Your Crew,
 * trip and partner links used before sign-up. Each part is best-effort;
 * the result says what was linked.
 */
export async function claimGuestData(userId: string, c: GuestClaim) {
  const out = { saved: 0, trip: false, invites: 0, referral: false, partner: false, tripLink: false, conflicts: [] as string[] }
  for (const s of c.saved ?? []) {
    const r = await prisma.saved.upsert({ where: { userId_kind_refId: { userId, kind: s.kind, refId: s.refId } }, create: { userId, kind: s.kind, refId: s.refId }, update: {} }).catch(() => null)
    if (r) out.saved++
  }
  // A Bring Your Crew code first, so a trip link doesn't take its place.
  if (c.referralCode) {
    const { applyReferralCode } = await import('@/lib/referrals')
    out.referral = await applyReferralCode(userId, c.referralCode).then(r => r.ok).catch(() => false)
  }
  const { createTrip, joinTrip } = await import('@/lib/travel-trips')
  if (c.trip) {
    try { await createTrip(userId, { city: c.trip.city, start: c.trip.start, end: c.trip.end, stayName: c.trip.stayName ?? null }); out.trip = true }
    catch (e) { out.conflicts.push(`trip: ${(e as Error).message}`) }
  }
  for (const code of [...(c.invites ?? []), ...(c.tripCode ? [c.tripCode] : [])]) {
    try { await joinTrip(userId, code); out.invites++; if (code === c.tripCode) out.tripLink = true }
    catch (e) { out.conflicts.push(`invite ${code}: ${(e as Error).message}`) }
  }
  if (c.partnerCode) {
    const { joinPartner } = await import('@/lib/partners')
    out.partner = Boolean(await joinPartner(userId, c.partnerCode).catch(() => null))
  }
  return out
}
