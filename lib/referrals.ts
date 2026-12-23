// lib/referrals.ts — Bring Your Crew (Spec 2). A friend who joins with your
// code and spends their first US$10 from the wallet gets 200 bonus points;
// you get 300. Both are pending for 3 days like all points (Spec 1).
//
// States: Joined → Qualified ($10 spent) → Rewarded (3 days later), or
// Expired (90 days, or the friend closed their account), Held (abuse signal
// or a paused account; an admin approves or rejects), Cancelled (refunds
// took the spend under $10 within the 3 days), Rejected (same person, device,
// card or phone). Every number is a setting (settings.referrals); the
// bonuses promised at sign-up are kept on the referral and honoured.
//
// Qualifying happens inside the payment's own transaction, under a lock on
// the referral row, so two payments crossing $10 at once pay once.
import crypto from 'crypto'
import type { Referral } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { TxClient } from '@/lib/wallet-pay'
import { earn, syncPoints } from '@/lib/points-ledger'
import { settings } from '@/lib/settings'
import { notifyUser } from '@/lib/notify'
import { absoluteUrl } from '@/lib/site-url'

export { REFERRAL_POINTS } from '@/lib/points'

type Db = TxClient | typeof prisma
const OPEN = ['JOINED', 'PENDING'] as const
const DAY = 86_400_000
const first = (name: string | null | undefined) => (name ?? 'A friend').split(' ')[0]

function makeCode(name: string): string {
  const base = name.split(' ')[0].toUpperCase().replace(/[^A-Z]/g, '').slice(0, 6) || 'ETA'
  // No 0/O/1/I so codes survive being read aloud or typed from a screenshot.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const suffix = Array.from(crypto.randomBytes(4), b => alphabet[b % alphabet.length]).join('')
  return `${base}-${suffix}`
}

export async function ensureReferralCode(userId: string): Promise<string | null> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, referralCode: true } })
  if (!user) return null
  if (user.referralCode) return user.referralCode
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const updated = await prisma.user.update({ where: { id: userId }, data: { referralCode: makeCode(user.name) }, select: { referralCode: true } })
      return updated.referralCode
    } catch {
      // unique collision — try another suffix
    }
  }
  return null
}

export async function findReferrer(code: unknown): Promise<{ id: string; name: string } | null> {
  if (typeof code !== 'string' || !code.trim()) return null
  return prisma.user.findFirst({ where: { referralCode: code.trim().toUpperCase(), deletedAt: null }, select: { id: true, name: true } })
}

/** The invite landing page: "Jordan invited you: get 200 bonus points". */
export async function inviteInfo(code: string) {
  const r = await findReferrer(code)
  if (!r) return null
  const s = await settings('referrals')
  return { code: code.trim().toUpperCase(), inviter: first(r.name), friendBonus: s.friendBonus, qualifySpendCents: s.qualifySpendCents, link: absoluteUrl(`/r/${code.trim().toUpperCase()}`) }
}

/** "jordan.h+2@x.com" and "jordanh@x.com" are the same person. */
function emailKey(email: string) {
  const [local, domain] = email.toLowerCase().split('@')
  return `${local.split('+')[0].replace(/\./g, '')}@${domain}`
}

/** Why a referral can't count (Spec 2 Abuse protection), or null. */
async function rejectReason(inviterId: string, friendId: string): Promise<string | null> {
  const [inv, fr] = await Promise.all([
    prisma.user.findUnique({ where: { id: inviterId }, select: { email: true, phone: true, whatsappNumber: true } }),
    prisma.user.findUnique({ where: { id: friendId }, select: { email: true, phone: true, whatsappNumber: true, createdAt: true } }),
  ])
  if (!inv || !fr) return 'Account not found'
  if (emailKey(inv.email) === emailKey(fr.email)) return 'Inviting yourself'
  // Phone numbers are unique per account, so this compares every number on each (phone and WhatsApp), digits only.
  const nums = (u: { phone: string | null; whatsappNumber: string | null }) => [u.phone, u.whatsappNumber].map(n => (n ?? '').replace(/\D/g, '')).filter(n => n.length >= 7)
  const invNums = nums(inv)
  if (nums(fr).some(n => invNums.includes(n))) return 'Same phone number'
  const friendDevices = (await prisma.session.findMany({ where: { userId: friendId, deviceId: { not: null } }, select: { deviceId: true } })).map(d => d.deviceId!)
  if (friendDevices.length) {
    if (await prisma.session.count({ where: { userId: inviterId, deviceId: { in: friendDevices } } })) return 'Same device'
    // A previous ETA account on the friend's device.
    if (await prisma.session.count({ where: { userId: { notIn: [friendId, inviterId] }, deviceId: { in: friendDevices }, createdAt: { lt: fr.createdAt } } })) return 'Had an ETA account on this device'
  }
  if (await sameCard(inviterId, friendId)) return 'Same card'
  return null
}

async function sameCard(a: string, b: string) {
  const cards = (await prisma.topUp.findMany({ where: { userId: a, cardRef: { not: null } }, select: { cardRef: true } })).map(c => c.cardRef!)
  return cards.length > 0 && (await prisma.topUp.count({ where: { userId: b, cardRef: { in: cards } } })) > 0
}

export interface JoinResult { ok: boolean; reason?: string; status?: string }

async function join(userId: string, inviterId: string, now = new Date()): Promise<JoinResult> {
  const s = await settings('referrals')
  if (inviterId === userId) return { ok: false, reason: 'That’s your own code' }
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { createdAt: true, referredById: true, referralJoin: { select: { id: true } } } })
  if (!user) return { ok: false, reason: 'Account not found' }
  // One code per friend: the first applied wins and can't be changed.
  if (user.referredById || user.referralJoin) return { ok: false, reason: 'A code is already on your account' }
  if (now.getTime() - user.createdAt.getTime() > s.lateCodeWithinDays * DAY) return { ok: false, reason: `Codes have to be added within ${s.lateCodeWithinDays} days of signing up` }
  const spent = await prisma.transaction.count({ where: { userId, type: 'PAYMENT', status: 'COMPLETED' } })
  if (spent) return { ok: false, reason: 'Codes have to be added before your first purchase' }
  const why = await rejectReason(inviterId, userId)
  let ref: Referral
  try {
    ref = await prisma.$transaction(async tx => {
      await tx.user.update({ where: { id: userId }, data: { referredById: inviterId } })
      return tx.referral.create({
        data: {
          referrerId: inviterId, refereeId: userId, status: why ? 'REJECTED' : 'JOINED', reason: why, closedAt: why ? now : null,
          expiresAt: new Date(user.createdAt.getTime() + s.qualifyWithinDays * DAY),
          // The bonuses promised now are honoured even if the settings change later.
          friendPoints: s.friendBonus, inviterPoints: s.inviterBonus,
        },
      })
    })
  } catch (e) {
    if ((e as { code?: string }).code === 'P2002') return { ok: false, reason: 'A code is already on your account' }
    throw e
  }
  await notifyReferral(ref.id)
  return why ? { ok: true, status: 'REJECTED', reason: 'This invite doesn’t qualify' } : { ok: true, status: 'JOINED' }
}

/**
 * Links a Bring Your Crew code to an account: at sign-up (the remembered link
 * or a typed code), or added later in Profile within 7 days of signing up and
 * before any spending.
 */
export async function applyReferralCode(userId: string, code: string, now = new Date()): Promise<JoinResult> {
  const referrer = await findReferrer(code)
  if (!referrer) return { ok: false, reason: 'We can’t find that code' }
  return join(userId, referrer.id, now)
}

/** A new account made from someone's trip link counts as their invite (Spec 4 / Spec 2), under the same rules. */
export async function recordTripInvite(userId: string, inviterId: string): Promise<boolean> {
  return (await join(userId, inviterId)).ok
}

// ── Spending ─────────────────────────────────────────────────────────────

/** Inside a wallet payment's transaction: counts the friend's spend and qualifies them at $10, once. */
export async function trackReferralSpend(tx: TxClient, userId: string, eligibleCents: number, now = new Date()) {
  if (eligibleCents <= 0) return
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Referral" WHERE "refereeId" = ${userId} AND status::text IN ('JOINED', 'PENDING') FOR UPDATE`
  if (!rows.length) return
  const ref = await tx.referral.findUniqueOrThrow({ where: { id: rows[0].id } })
  if (ref.expiresAt && ref.expiresAt <= now) return
  const s = await settings('referrals')
  const spent = ref.spentCents + eligibleCents
  await tx.referral.update({ where: { id: ref.id }, data: { spentCents: spent } })
  if (spent < s.qualifySpendCents) return
  // The abuse checks again at the moment of qualifying: a card, phone or device may have been added since joining.
  const why = await rejectReason(ref.referrerId, userId)
  if (why) {
    await tx.referral.update({ where: { id: ref.id }, data: { status: 'REJECTED', reason: why, closedAt: now } })
    return
  }
  const [friend, inviter, thisWeek] = await Promise.all([
    tx.user.findUnique({ where: { id: userId }, select: { pausedAt: true, redeemPausedAt: true } }),
    tx.user.findUnique({ where: { id: ref.referrerId }, select: { pausedAt: true, redeemPausedAt: true } }),
    tx.referral.count({ where: { referrerId: ref.referrerId, id: { not: ref.id }, status: { in: ['QUALIFIED', 'REWARDED', 'HELD'] }, qualifiedAt: { gte: new Date(now.getTime() - 7 * DAY) } } }),
  ])
  const held = friend?.pausedAt || friend?.redeemPausedAt || inviter?.pausedAt || inviter?.redeemPausedAt
    ? PAUSED_HOLD
    : thisWeek >= s.reviewIfMoreThanPerWeek ? `More than ${s.reviewIfMoreThanPerWeek} in a week`
    : (await sameVendorPattern(tx, ref.referrerId, userId)) ? 'Friends all spent just $10 at the same vendor' : null
  if (held) {
    await tx.referral.update({ where: { id: ref.id }, data: { status: 'HELD', reason: held, qualifiedAt: now } })
    return
  }
  await award(tx, ref, now)
}

const PAUSED_HOLD = 'A paused account: bonuses wait until it’s cleared'

/** The friends' vendors: the one vendor this friend has paid, if exactly one. */
async function onlyVendor(tx: Db, userId: string): Promise<string | null> {
  const v = await tx.transaction.findMany({ where: { userId, type: 'PAYMENT', status: 'COMPLETED' }, distinct: ['vendorId'], select: { vendorId: true } })
  return v.length === 1 ? v[0].vendorId : null
}

/**
 * "An inviter's friends all spend just $10 at the same vendor": this friend
 * and at least 2 earlier qualified friends of the same inviter each paid only
 * that one vendor.
 */
async function sameVendorPattern(tx: Db, inviterId: string, friendId: string): Promise<boolean> {
  const vendor = await onlyVendor(tx, friendId)
  if (!vendor) return false
  const others = await tx.referral.findMany({ where: { referrerId: inviterId, refereeId: { not: friendId }, status: { in: ['QUALIFIED', 'REWARDED', 'HELD'] } }, select: { refereeId: true }, take: 50 })
  let same = 0
  for (const o of others) if ((await onlyVendor(tx, o.refereeId)) === vendor) same++
  return same >= 2
}

/** An admin cleared an account: referrals held only because it was paused are paid. */
export async function releasePausedReferrals(userId: string, now = new Date()) {
  const held = await prisma.referral.findMany({ where: { status: 'HELD', reason: PAUSED_HOLD, OR: [{ referrerId: userId }, { refereeId: userId }] } })
  for (const ref of held) {
    const other = await prisma.user.findUnique({ where: { id: ref.referrerId === userId ? ref.refereeId : ref.referrerId }, select: { pausedAt: true, redeemPausedAt: true } })
    if (other?.pausedAt || other?.redeemPausedAt) continue
    await decideHeldReferral(ref.id, true, '', now)
  }
}

/** Qualified: 200 to the friend and 300 to the inviter (unless capped or closed), both pending 3 days. */
async function award(tx: Db, ref: Referral, now: Date) {
  const s = await settings('referrals')
  const p = await settings('points')
  const availableAt = new Date(now.getTime() + p.pendingDays * DAY)
  const [inviter, paidThisYear] = await Promise.all([
    tx.user.findUnique({ where: { id: ref.referrerId }, select: { deletedAt: true, closedAt: true } }),
    tx.referral.count({ where: { referrerId: ref.referrerId, id: { not: ref.id }, pointsAwarded: { gt: 0 }, qualifiedAt: { gte: new Date(now.getTime() - 365 * DAY) } } }),
  ])
  const capped = paidThisYear >= s.maxPerInviterPerYear || Boolean(inviter?.deletedAt || inviter?.closedAt)
  const friendPts = ref.friendPoints || s.friendBonus
  const inviterPts = capped ? 0 : ref.inviterPoints || s.inviterBonus
  await earn(tx, { userId: ref.refereeId, reason: 'referral_friend', points: friendPts, sourceType: 'referral', sourceId: ref.id, referralId: ref.id, availableAt })
  if (inviterPts) await earn(tx, { userId: ref.referrerId, reason: 'referral_inviter', points: inviterPts, sourceType: 'referral', sourceId: ref.id, referralId: ref.id, availableAt })
  await tx.referral.update({ where: { id: ref.id }, data: { status: 'QUALIFIED', qualifiedAt: ref.qualifiedAt ?? now, availableAt, inviterCapped: capped, pointsAwarded: inviterPts, reason: capped ? (inviter?.deletedAt || inviter?.closedAt ? 'Inviter’s account is closed' : 'Inviter reached the yearly limit') : null } })
}

/**
 * Inside a refund's transaction: the friend's spend goes back down. If that
 * takes a Qualified referral under $10 within its 3 days, both bonuses are
 * cancelled; after the 3 days they stand.
 */
export async function referralRefund(tx: TxClient, userId: string, eligibleCents: number, now = new Date()) {
  if (eligibleCents <= 0) return
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT id FROM "Referral" WHERE "refereeId" = ${userId} FOR UPDATE`
  if (!rows.length) return
  const ref = await tx.referral.findUniqueOrThrow({ where: { id: rows[0].id } })
  const s = await settings('referrals')
  const open = (OPEN as readonly string[]).includes(ref.status)
  const inWindow = ref.status === 'QUALIFIED' && ref.availableAt && ref.availableAt > now
  if (!open && !inWindow && ref.status !== 'HELD') return
  const spent = Math.max(0, ref.spentCents - eligibleCents)
  await tx.referral.update({ where: { id: ref.id }, data: { spentCents: spent } })
  if (!inWindow || spent >= s.qualifySpendCents) return
  const lines = await tx.pointsLedger.findMany({ where: { referralId: ref.id, kind: 'earn' } })
  for (const l of lines) {
    await tx.pointsLedger.createMany({ data: [{ userId: l.userId, points: -l.points, kind: 'refund', reason: 'referral_cancel', sourceType: 'referral', sourceId: ref.id, referralId: ref.id, availableAt: l.availableAt }], skipDuplicates: true })
    await syncPoints(tx, l.userId, now)
  }
  await tx.referral.update({ where: { id: ref.id }, data: { status: 'CANCELLED', reason: 'Refunds took the spend under the qualifying amount', closedAt: now, pointsAwarded: 0 } })
}

// ── Admin ────────────────────────────────────────────────────────────────

/** An admin approves (pays both) or rejects a held referral. */
export async function decideHeldReferral(referralId: string, approve: boolean, why: string, now = new Date()) {
  const ref = await prisma.referral.findUnique({ where: { id: referralId } })
  if (!ref || ref.status !== 'HELD') return ref
  if (approve) await prisma.$transaction(tx => award(tx, ref, now))
  else await prisma.referral.update({ where: { id: ref.id }, data: { status: 'REJECTED', reason: why, closedAt: now } })
  await notifyReferral(ref.id)
  return prisma.referral.findUnique({ where: { id: ref.id } })
}

// ── Notices and jobs ─────────────────────────────────────────────────────

/** Sends the notices for the referral's current state; each is sent once (Spec 2 Notifications). */
export async function notifyReferral(referralId: string, now = new Date()) {
  const ref = await prisma.referral.findUnique({ where: { id: referralId }, include: { referrer: { select: { id: true, name: true } }, referee: { select: { id: true, name: true } } } })
  if (!ref) return
  const friend = first(ref.referee.name)
  const inviterId = ref.referrer.id
  const friendId = ref.referee.id
  const k = (what: string, who: 'i' | 'f') => `ref:${ref.id}:${what}:${who}`
  const send = (userId: string, key: string, title: string, body: string, url: string) => notifyUser(userId, 'crew', key, { title, body, url }).catch(() => false)
  const s = await settings('referrals')
  switch (ref.status) {
    case 'JOINED':
    case 'PENDING':
      await send(inviterId, k('joined', 'i'), `${friend} joined with your code`, `When they spend $${s.qualifySpendCents / 100}, you get ${ref.inviterPoints || s.inviterBonus} points.`, '/profile/crew')
      await send(friendId, k('joined', 'f'), `Welcome! Spend $${s.qualifySpendCents / 100} to unlock ${ref.friendPoints || s.friendBonus} bonus points`, 'Pay with your ETA Wallet anywhere in ETA.', '/rewards')
      if (ref.expiresAt && ref.expiresAt.getTime() - now.getTime() <= 7 * DAY && ref.expiresAt > now) {
        await send(friendId, k('expiring', 'f'), `Your ${ref.friendPoints || s.friendBonus} bonus points expire in 7 days`, `Spend $${((s.qualifySpendCents - ref.spentCents) / 100).toFixed(2)} more to unlock them.`, '/rewards')
      }
      break
    case 'QUALIFIED':
      await send(inviterId, k('qualified', 'i'), ref.inviterCapped ? `${friend} qualified` : `${friend} qualified: ${ref.pointsAwarded} points are on the way`, ref.inviterCapped ? 'You’ve reached the yearly limit for Bring Your Crew bonuses; your friend still gets theirs.' : 'They’ll be ready to spend in 3 days.', '/profile/crew')
      await send(friendId, k('qualified', 'f'), `${ref.friendPoints} bonus points unlocked`, 'They’ll be ready to spend in 3 days.', '/rewards')
      break
    case 'REWARDED':
      if (ref.pointsAwarded) await send(inviterId, k('ready', 'i'), `${ref.pointsAwarded} points are ready to spend`, `From inviting ${friend}.`, '/rewards')
      await send(friendId, k('ready', 'f'), `${ref.friendPoints} points are ready to spend`, 'Your Bring Your Crew bonus.', '/rewards')
      break
    case 'EXPIRED':
      await send(inviterId, k('expired', 'i'), `${friend}’s invite expired`, 'They didn’t spend in time, so no bonuses this time.', '/profile/crew')
      break
    case 'REJECTED':
      await send(inviterId, k('rejected', 'i'), `${friend}’s invite expired`, 'This invite doesn’t qualify for Bring Your Crew bonuses.', '/profile/crew')
      await send(friendId, k('rejected', 'f'), 'This invite doesn’t qualify', 'Bring Your Crew bonuses are for people new to ETA.', '/rewards')
      break
  }
}

/** After a payment: the friend's referral notices, if anything changed. */
export async function notifyReferralFor(userId: string) {
  const ref = await prisma.referral.findUnique({ where: { refereeId: userId }, select: { id: true } })
  if (ref) await notifyReferral(ref.id)
}

/** Cron: pending bonuses become Rewarded; 7-day expiry warnings; expiries (90 days, or the friend closed their account). */
export async function runReferralJobs(now = new Date()) {
  // Qualified by a booking, ticket or package payment (Scan & Pay sends these at once): the notices, once.
  const fresh = await prisma.referral.findMany({ where: { status: 'QUALIFIED', qualifiedAt: { gte: new Date(now.getTime() - DAY) } }, select: { id: true } })
  for (const r of fresh) await notifyReferral(r.id, now)
  const ready = await prisma.referral.findMany({ where: { status: 'QUALIFIED', availableAt: { lte: now } }, select: { id: true } })
  for (const r of ready) {
    const done = await prisma.referral.updateMany({ where: { id: r.id, status: 'QUALIFIED' }, data: { status: 'REWARDED', rewardedAt: now } })
    if (done.count) await notifyReferral(r.id, now)
  }
  const expiring = await prisma.referral.findMany({ where: { status: { in: [...OPEN] }, expiresAt: { gt: now, lte: new Date(now.getTime() + 7 * DAY) } }, select: { id: true } })
  for (const r of expiring) await notifyReferral(r.id, now)
  const gone = await prisma.referral.findMany({ where: { status: { in: [...OPEN] }, OR: [{ expiresAt: { lte: now } }, { referee: { deletedAt: { not: null } } }, { referee: { closedAt: { not: null } } }] }, select: { id: true } })
  for (const r of gone) {
    const done = await prisma.referral.updateMany({ where: { id: r.id, status: { in: [...OPEN] } }, data: { status: 'EXPIRED', closedAt: now } })
    if (done.count) await notifyReferral(r.id, now)
  }
  return { rewarded: ready.length, expired: gone.length }
}

// ── What each person sees ────────────────────────────────────────────────

const STATE_LABEL: Record<string, string> = { PENDING: 'Joined', JOINED: 'Joined', QUALIFIED: 'Qualified', REWARDED: 'Rewarded', EXPIRED: 'Expired', HELD: 'Held for review', CANCELLED: 'Cancelled', REJECTED: 'Doesn’t qualify' }

/** Profile → Bring Your Crew: code, link, what each side gets, every invite with its state and progress. */
export async function getReferralSummary(userId: string, now = new Date()) {
  const code = await ensureReferralCode(userId)
  const s = await settings('referrals')
  const referrals = await prisma.referral.findMany({ where: { referrerId: userId }, orderBy: { createdAt: 'desc' }, include: { referee: { select: { name: true } } } })
  const paidThisYear = referrals.filter(r => r.pointsAwarded > 0 && r.qualifiedAt && r.qualifiedAt.getTime() > now.getTime() - 365 * DAY).length
  return {
    code,
    link: code ? absoluteUrl(`/r/${code}`) : null,
    shareText: code ? `Get ${s.friendBonus} bonus points on ETA, the Jamaica app. Join with my link: ${absoluteUrl(`/r/${code}`)}` : null,
    friendBonus: s.friendBonus,
    inviterBonus: s.inviterBonus,
    pointsPerReferral: s.inviterBonus,
    qualifySpendCents: s.qualifySpendCents,
    invited: referrals.length,
    rewarded: referrals.filter(r => r.status === 'REWARDED').length,
    pointsEarned: referrals.filter(r => r.status === 'QUALIFIED' || r.status === 'REWARDED').reduce((sum, r) => sum + r.pointsAwarded, 0),
    invitesLeftThisYear: Math.max(0, s.maxPerInviterPerYear - paidThisYear),
    friends: referrals.map(r => referralLine(r, r.referee.name, s.qualifySpendCents, now)),
  }
}

function referralLine(r: Referral, name: string, qualifyCents: number, now: Date) {
  const open = (OPEN as readonly string[]).includes(r.status)
  const daysLeft = open && r.expiresAt ? Math.max(0, Math.ceil((r.expiresAt.getTime() - now.getTime()) / DAY)) : null
  const spent = Math.min(r.spentCents, qualifyCents)
  const progress = open ? `$${(spent / 100).toFixed(spent % 100 ? 2 : 0)} of $${qualifyCents / 100}${daysLeft !== null ? ` · ${daysLeft} days left` : ''}` : STATE_LABEL[r.status]
  return { id: r.id, name: first(name), status: r.status === 'PENDING' ? 'JOINED' : r.status, state: STATE_LABEL[r.status], spentCents: r.spentCents, qualifyCents, daysLeft, progress, joinedAt: r.createdAt.toISOString() }
}

/** The friend's progress card on the Rewards hub, until they qualify ("$6 of $10 to unlock 200 bonus points · 18 days left"). */
export async function friendProgress(userId: string, now = new Date()) {
  const r = await prisma.referral.findUnique({ where: { refereeId: userId } })
  if (!r) return null
  const s = await settings('referrals')
  const line = referralLine(r, '', s.qualifySpendCents, now)
  const open = (OPEN as readonly string[]).includes(r.status)
  return {
    status: line.status, state: line.state, spentCents: r.spentCents, qualifyCents: s.qualifySpendCents, daysLeft: line.daysLeft, bonus: r.friendPoints || s.friendBonus,
    text: open ? `$${(Math.min(r.spentCents, s.qualifySpendCents) / 100).toFixed(r.spentCents % 100 ? 2 : 0)} of $${s.qualifySpendCents / 100} to unlock ${r.friendPoints || s.friendBonus} bonus points${line.daysLeft !== null ? ` · ${line.daysLeft} days left` : ''}` : line.state,
  }
}
