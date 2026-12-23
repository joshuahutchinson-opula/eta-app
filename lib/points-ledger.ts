// lib/points-ledger.ts — the only way points move (Spec 1). Every earn,
// spend, take-back and adjustment is a PointsLedger row; User.points
// (spendable now) and User.lifetimePoints (tier) are caches, reset from the
// lines by syncPoints after every change.
//
//   spendable  = every line that's available now (pending earns excluded); can go below zero
//   pending    = earns still inside their 3 days
//   lifetime   = earns minus take-backs (spending never lowers it; refunds do)
//
// Points follow spending, not loading: only completed wallet payments earn
// (payFromWallet calls earnForPurchase): 2 points per US$1 of the amount
// paid from card money, tips and ETA credit excluded, fractions dropped.
// Visits, streaks, reviews, story tags, quests, photo spots, secret spots and
// challenges no longer earn points (they still give badges, stamps and
// progress): earn() quietly credits nothing for those reasons.
//
// (userId, reason, sourceId) is unique and inserts skip duplicates, so the
// same payment can never pay twice. Points are never cash: no withdrawal and
// no transfer between users.
import type { City } from '@prisma/client'
import type { TxClient } from '@/lib/wallet-pay'
import { prisma } from '@/lib/prisma'
import { EARN, type EarnReason, type SpendReason } from '@/lib/earn-config'
import { atLeast, getTierForPoints, tierIndex } from '@/lib/rewardTiers'
import { boostsForVendor, type BoostLine } from '@/lib/boosts'
import { jamaicaDayKey } from '@/lib/trip-dates'
import { jmDay, jmDayStart } from '@/lib/jm-time'
import { settings } from '@/lib/settings'

type Db = TxClient | typeof prisma

/** Reasons that still earn points: spending from the wallet, its boosts, and Bring Your Crew bonuses. */
const PAYS: ReadonlySet<string> = new Set(['payment', 'booking', 'ticket', 'boost_quiet_hour', 'boost_rainy_day', 'birthday', 'referral_friend', 'referral_inviter'])
/** Line kinds that count toward lifetime points (tier). */
const LIFETIME_KINDS = ['earn', 'refund', 'opening_lifetime']

export interface EarnInput {
  userId: string
  reason: EarnReason
  points: number
  sourceType?: string
  /** Unique per reason per user (a transaction id, a referral id…). */
  sourceId: string
  city?: City | string | null
  vendorId?: string | null
  availableAt?: Date | null
  transactionId?: string | null
  referralId?: string | null
}

/** Credits points once. Returns the points credited (0 when it already paid, or the reason no longer earns). */
export async function earn(db: Db, input: EarnInput): Promise<number> {
  const points = Math.floor(input.points)
  if (points <= 0 || !PAYS.has(input.reason)) return 0
  const made = await db.pointsLedger.createMany({
    data: [{
      userId: input.userId, points, kind: 'earn', reason: input.reason, sourceType: input.sourceType ?? null, sourceId: input.sourceId,
      city: (input.city as City) ?? null, vendorId: input.vendorId ?? null,
      availableAt: input.availableAt ?? null, transactionId: input.transactionId ?? null, referralId: input.referralId ?? null,
    }],
    skipDuplicates: true
  })
  if (!made.count) return 0
  await syncPoints(db, input.userId)
  return points
}

export interface PointsSummary { available: number; pending: number; lifetime: number; nextAvailableAt: string | null }

/** The balances from the ledger at `now`. */
export async function pointsFromLedger(db: Db, userId: string, now = new Date()): Promise<PointsSummary> {
  const [avail, pend, life, next] = await Promise.all([
    db.pointsLedger.aggregate({ where: { userId, kind: { not: 'opening_lifetime' }, OR: [{ availableAt: null }, { availableAt: { lte: now } }] }, _sum: { points: true } }),
    db.pointsLedger.aggregate({ where: { userId, kind: { not: 'opening_lifetime' }, availableAt: { gt: now } }, _sum: { points: true } }),
    db.pointsLedger.aggregate({ where: { userId, kind: { in: LIFETIME_KINDS } }, _sum: { points: true } }),
    db.pointsLedger.findFirst({ where: { userId, availableAt: { gt: now }, points: { gt: 0 } }, orderBy: { availableAt: 'asc' }, select: { availableAt: true } }),
  ])
  return { available: avail._sum.points ?? 0, pending: pend._sum.points ?? 0, lifetime: life._sum.points ?? 0, nextAvailableAt: next?.availableAt?.toISOString() ?? null }
}

/**
 * Resets User.points and User.lifetimePoints to the ledger. If a refund took
 * lifetime points below a tier's threshold, the tier drops and the customer
 * is told why (the only way a tier ever drops).
 */
export async function syncPoints(db: Db, userId: string, now = new Date()): Promise<PointsSummary> {
  const s = await pointsFromLedger(db, userId, now)
  const before = await db.user.findUnique({ where: { id: userId }, select: { lifetimePoints: true, tierSeen: true } })
  await db.user.update({ where: { id: userId }, data: { points: s.available, lifetimePoints: s.lifetime } })
  if (before) {
    const was = getTierForPoints(before.lifetimePoints)
    const now2 = getTierForPoints(s.lifetime)
    if (tierIndex(now2.key) < tierIndex(was.key)) {
      if (tierIndex(before.tierSeen) > tierIndex(now2.key)) await db.user.update({ where: { id: userId }, data: { tierSeen: now2.key } })
      const { notifyUser } = await import('@/lib/notify')
      notifyUser(userId, 'bookings', `tier-down:${userId}:${now2.key}:${s.lifetime}`, {
        title: `Your status is now ${now2.key.charAt(0) + now2.key.slice(1).toLowerCase()}`,
        body: 'A refund took back the points that purchase earned, so your lifetime points are below the last tier.',
        url: '/rewards',
      }).catch(() => false)
    }
  }
  return s
}

export class SpendError extends Error {
  constructor(message: string, public code: 'NOT_ENOUGH' | 'PAUSED' | 'TOO_SMALL' = 'NOT_ENOUGH') { super(message) }
}

/**
 * Takes available points (pending can't be spent). Refused while the account
 * is paused for review, or while the balance is below zero after a refund.
 */
export async function spend(db: TxClient, input: { userId: string; reason: SpendReason; points: number; sourceType?: string; sourceId: string; city?: City | string | null; vendorId?: string | null; now?: Date }): Promise<number> {
  const points = Math.floor(input.points)
  if (points <= 0) return 0
  await db.$queryRaw`SELECT id FROM "User" WHERE id = ${input.userId} FOR UPDATE`
  const u = await db.user.findUnique({ where: { id: input.userId }, select: { redeemPausedAt: true } })
  if (u?.redeemPausedAt) throw new SpendError('Redeeming is paused while ETA checks your account', 'PAUSED')
  const { available } = await pointsFromLedger(db, input.userId, input.now ?? new Date())
  if (available < points) throw new SpendError('Not enough points')
  await db.pointsLedger.create({
    data: { userId: input.userId, points: -points, kind: input.reason === 'donate' ? 'donate' : 'spend', reason: input.reason, sourceType: input.sourceType ?? null, sourceId: input.sourceId, city: (input.city as City) ?? null, vendorId: input.vendorId ?? null }
  })
  await syncPoints(db, input.userId, input.now)
  return points
}

/** Gives spent points back once (a cancelled or expired voucher). */
export async function giveBack(db: TxClient, input: { userId: string; points: number; reason: string; sourceId: string }): Promise<number> {
  if (input.points <= 0) return 0
  const made = await db.pointsLedger.createMany({ data: [{ userId: input.userId, points: input.points, kind: 'return', reason: input.reason, sourceType: 'redemption', sourceId: input.sourceId }], skipDuplicates: true })
  if (made.count) await syncPoints(db, input.userId)
  return made.count ? input.points : 0
}

export interface BoostPlan { lines: BoostLine[]; birthday: boolean }

/**
 * What boost applies to a payment right now: the vendor's quiet hours, the
 * rainy-day boost at indoor spots, or the birthday (Explorer and up). Call
 * before the transaction: it may check the weather.
 */
export async function planBoosts(userId: string, vendor: { id: string; city: string; indoor: boolean } | null, at = Date.now()): Promise<BoostPlan> {
  const [lines, user] = await Promise.all([
    vendor ? boostsForVendor(vendor, at).catch(() => []) : Promise.resolve([]),
    prisma.user.findUnique({ where: { id: userId }, select: { birthday: true, lifetimePoints: true } })
  ])
  const today = jamaicaDayKey(at).slice(5)
  const birthday = Boolean(user?.birthday && user.birthday === today && atLeast(user.lifetimePoints, 'EXPLORER'))
  return { lines, birthday }
}

/** Flags an account for review: redeeming and giving pause until an admin clears it (Spec 1 Fraud). */
export async function flagAccount(db: Db, userId: string, kind: string, detail: Record<string, unknown>) {
  const open = await db.fraudAlert.findFirst({ where: { userId, kind, resolvedAt: null }, select: { id: true } })
  if (!open) await db.fraudAlert.create({ data: { userId, kind, detail: detail as never } })
  await db.user.updateMany({ where: { id: userId, redeemPausedAt: null }, data: { redeemPausedAt: new Date(), redeemPausedReason: kind } })
}

export interface PurchaseEarn {
  userId: string
  transactionId: string
  /** The amount paid from card money, tip and credit excluded (US cents). */
  eligibleCents: number
  reason: 'payment' | 'booking' | 'ticket'
  vendorId?: string | null
  city?: City | string | null
  boosts?: BoostPlan | null
  now?: Date
}

/**
 * Points for a completed wallet payment (Spec 1 Earning points): 2 per US$1,
 * pending for 3 days. The highest boost applies (2×); they don't stack. At
 * most 2,000 from one payment and 5,000 a day; anything above isn't added and
 * the account is flagged.
 */
export async function earnForPurchase(db: TxClient, p: PurchaseEarn): Promise<number> {
  const s = await settings('points')
  const now = p.now ?? new Date()
  const base = Math.floor((Math.max(0, p.eligibleCents) * s.perUsd) / 100)
  if (base <= 0) return 0
  const boost = p.boosts ? (p.boosts.lines.find(l => l.reason === 'boost_quiet_hour') ?? p.boosts.lines.find(l => l.reason === 'boost_rainy_day') ?? null) : null
  const boostReason: EarnReason | null = boost ? boost.reason : p.boosts?.birthday ? 'birthday' : null
  const wanted = boostReason ? base * s.boostMultiplier : base
  const today = await db.pointsLedger.aggregate({ where: { userId: p.userId, kind: 'earn', reason: { in: ['payment', 'booking', 'ticket', 'boost_quiet_hour', 'boost_rainy_day', 'birthday'] }, createdAt: { gte: jmDayStart(jmDay(now)) } }, _sum: { points: true } })
  const allowed = Math.max(0, Math.min(wanted, s.maxPerPayment, s.maxPerDay - (today._sum.points ?? 0)))
  if (allowed < wanted) await flagAccount(db, p.userId, 'points_limit', { transactionId: p.transactionId, wanted, added: allowed, maxPerPayment: s.maxPerPayment, maxPerDay: s.maxPerDay })
  if (allowed <= 0) return 0
  const availableAt = new Date(now.getTime() + s.pendingDays * 86_400_000)
  const common = { userId: p.userId, sourceType: 'transaction', sourceId: p.transactionId, transactionId: p.transactionId, vendorId: p.vendorId ?? null, city: p.city ?? null, availableAt }
  const baseLine = Math.min(base, allowed)
  let n = await earn(db, { ...common, reason: p.reason, points: baseLine })
  if (boostReason && allowed > baseLine) n += await earn(db, { ...common, reason: boostReason, points: allowed - baseLine })
  return n
}

/**
 * A refund takes back the points that payment earned, in proportion (refund
 * half, lose half). Still pending: simply cancelled. Already available: the
 * balance can go below zero. Lifetime points drop by the same amount.
 */
export async function takeBackForRefund(db: TxClient, input: { paymentId: string; refundId: string; now?: Date }) {
  const now = input.now ?? new Date()
  const pay = await db.transaction.findUnique({ where: { id: input.paymentId }, select: { userId: true, amount: true } })
  if (!pay) return 0
  const earned = await db.pointsLedger.findMany({ where: { transactionId: input.paymentId, kind: 'earn' } })
  const total = earned.reduce((s, l) => s + l.points, 0)
  if (total <= 0) return 0
  const [refunded, taken] = await Promise.all([
    db.transaction.aggregate({ where: { refundOfId: input.paymentId, type: 'REFUND' }, _sum: { amount: true } }),
    db.pointsLedger.aggregate({ where: { transactionId: input.paymentId, kind: 'refund' }, _sum: { points: true } }),
  ])
  const paidCents = Math.round(pay.amount * 100)
  const refundedCents = Math.min(paidCents, Math.round((refunded._sum.amount ?? 0) * 100))
  const target = paidCents > 0 ? Math.floor((total * refundedCents) / paidCents) : total
  const take = target - -(taken._sum.points ?? 0)
  if (take <= 0) return 0
  const pending = earned.find(l => l.availableAt && l.availableAt > now)
  await db.pointsLedger.createMany({
    data: [{ userId: pay.userId, points: -take, kind: 'refund', reason: 'refund', sourceType: 'transaction', sourceId: input.refundId, transactionId: input.paymentId, availableAt: pending?.availableAt ?? null }],
    skipDuplicates: true,
  })
  await syncPoints(db, pay.userId, now)
  return take
}

/** Current balances after a change. */
export async function balances(userId: string) {
  const s = await syncPoints(prisma, userId)
  return { totalPoints: s.available, lifetimePoints: s.lifetime, pendingPoints: s.pending }
}

export interface EarnedLine { reason: string; points: number }

/** Visits and other non-spending earns: kept for their callers; nothing is credited (Spec 1). */
export async function earnBoosted(db: Db, input: EarnInput, plan: BoostPlan): Promise<EarnedLine[]> {
  void plan
  const n = await earn(db, input)
  return n ? [{ reason: input.reason, points: n }] : []
}

export const sumLines = (lines: EarnedLine[]) => lines.reduce((n, l) => n + l.points, 0)

/** Users whose pending points became available recently: refresh their cached balance (cron). */
export async function syncMaturedPoints(now = new Date(), withinMs = 2 * 3600_000): Promise<number> {
  const rows = await prisma.pointsLedger.findMany({ where: { availableAt: { gt: new Date(now.getTime() - withinMs), lte: now } }, distinct: ['userId'], select: { userId: true }, take: 1000 })
  for (const r of rows) await syncPoints(prisma, r.userId, now)
  return rows.length
}

/**
 * Points never expire while the customer earns or spends at least once every
 * 12 months (Spec 1 Decisions). After 12 months with no earn, spend or gift,
 * the available balance expires in one 'expire' line, with a notice (cron).
 * Lifetime points (tier) are kept.
 */
export async function expireInactivePoints(now = new Date()): Promise<number> {
  const s = await settings('points')
  const cutoff = new Date(now)
  cutoff.setMonth(cutoff.getMonth() - s.expireAfterInactiveMonths)
  const holders = await prisma.user.findMany({ where: { points: { gt: 0 } }, select: { id: true }, take: 2000 })
  let n = 0
  for (const h of holders) {
    const active = await prisma.pointsLedger.count({ where: { userId: h.id, kind: { in: ['earn', 'spend', 'donate'] }, createdAt: { gt: cutoff } } })
    if (active) continue
    const expired = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${h.id} FOR UPDATE`
      const { available } = await pointsFromLedger(tx, h.id, now)
      if (available <= 0) return 0
      const made = await tx.pointsLedger.createMany({ data: [{ userId: h.id, points: -available, kind: 'expire', reason: 'inactive', sourceType: 'expiry', sourceId: `expire:${jmDay(now)}` }], skipDuplicates: true })
      if (!made.count) return 0
      await syncPoints(tx, h.id, now)
      return available
    })
    if (expired) {
      n++
      const { notifyUser } = await import('@/lib/notify')
      await notifyUser(h.id, 'deals', `points-expired:${h.id}:${jmDay(now)}`, { title: `${expired} points expired`, body: `Points expire after ${s.expireAfterInactiveMonths} months without earning or spending. Your status is kept.`, url: '/rewards' }).catch(() => false)
    }
  }
  return n
}

/** Every user's cached points equal their ledger (for checks and tests). */
export async function pointsAddUp(now = new Date()): Promise<{ ok: boolean; off: string[] }> {
  // Pending points that matured since the last change: the cron refreshes these.
  await syncMaturedPoints(now, 400 * 86_400_000)
  const users = await prisma.user.findMany({ select: { id: true, points: true, lifetimePoints: true } })
  const off: string[] = []
  for (const u of users) {
    const s = await pointsFromLedger(prisma, u.id, now)
    if (s.available !== u.points || s.lifetime !== u.lifetimePoints) off.push(u.id)
  }
  return { ok: off.length === 0, off }
}

/** Exported for the How To Earn screen and tests. */
export { EARN }
