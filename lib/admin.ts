// lib/admin.ts — the ETA team's side (Spec 7). Every admin action needs a
// written reason and is logged with who did it (AdminAction). Removing a
// business, and refunds over the second-admin limit, wait for a second admin.
// Admins can't edit money records directly or move money to themselves:
// every change is a new, reasoned entry made through runAdminAction().
import { NextResponse } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import type { AuthedUser } from '@/lib/auth-server'

export const REASON_HEADER = 'x-admin-reason'
const MIN_REASON = 5

export class AdminError extends Error {
  constructor(message: string, public code: string, public status = 409) { super(message) }
}

export function readReason(request: Request): string | null {
  const raw = request.headers.get(REASON_HEADER)
  if (!raw) return null
  let reason = raw
  try { reason = decodeURIComponent(raw) } catch { /* sent plain */ }
  reason = reason.trim()
  return reason.length >= MIN_REASON ? reason.slice(0, 500) : null
}

export const reasonRequired = () =>
  NextResponse.json({ error: 'Write a reason for this admin action', code: 'REASON_REQUIRED' }, { status: 400 })

/**
 * For an admin using admin powers on a route that changes something: needs a
 * reason (X-Admin-Reason) and logs the action. Returns the response to send
 * if refused, else null. Reads are not logged.
 */
export async function requireAdminReason(request: Request, admin: Pick<AuthedUser, 'id'>, target: { targetType?: string; targetId?: string } = {}): Promise<NextResponse | null> {
  const method = request.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD') return null
  const reason = readReason(request)
  if (!reason) return reasonRequired()
  const path = new URL(request.url).pathname
  await prisma.adminAction.create({ data: { adminId: admin.id, action: `${method} ${path}`, reason, targetType: target.targetType ?? null, targetId: target.targetId ?? null } })
  return null
}

// ── Admin tools ──────────────────────────────────────────────────────────

export const ADMIN_ACTIONS = [
  'approve_business', 'decline_business', 'pause_business', 'unpause_business', 'remove_business',
  'check_licence', 'approve_change', 'reject_change',
  'refund_payment', 'adjust_points', 'pause_account', 'unpause_account',
  'approve_event', 'reject_event', 'approve_early_payout', 'decline_early_payout',
  'build_payout_batch', 'mark_payout_paid', 'resolve_problem', 'chargeback', 'release_topup', 'reject_topup', 'give_credit', 'retry_card_refund',
  'approve_referral', 'reject_referral',
] as const
export type AdminActionName = (typeof ADMIN_ACTIONS)[number]

export interface AdminRequest {
  action: AdminActionName
  targetId: string
  reason: string
  data?: Record<string, unknown>
}

const TARGET: Record<AdminActionName, string> = {
  approve_business: 'Vendor', decline_business: 'Vendor', pause_business: 'Vendor', unpause_business: 'Vendor', remove_business: 'Vendor',
  check_licence: 'Vendor', approve_change: 'Vendor', reject_change: 'Vendor',
  refund_payment: 'Transaction', adjust_points: 'User', pause_account: 'User', unpause_account: 'User',
  approve_event: 'Event', reject_event: 'Event', approve_early_payout: 'EarlyPayout', decline_early_payout: 'EarlyPayout',
  build_payout_batch: 'Payout', mark_payout_paid: 'Payout', resolve_problem: 'PaymentProblem', chargeback: 'TopUp', release_topup: 'TopUp', reject_topup: 'TopUp',
  give_credit: 'User', retry_card_refund: 'CardRefund',
  approve_referral: 'Referral', reject_referral: 'Referral',
}

/** Does this action wait for a second admin? */
async function needsSecondAdmin(req: AdminRequest): Promise<boolean> {
  if (req.action === 'remove_business') return true
  if (req.action === 'refund_payment') {
    const { settings } = await import('@/lib/settings')
    const limit = (await settings('business')).secondAdminRefundOverUsdCents
    return refundCentsOf(req) > limit
  }
  return false
}

function refundCentsOf(req: AdminRequest): number {
  const n = Number(req.data?.amountCents)
  return Number.isFinite(n) ? Math.round(n) : 0
}

/** Admins never act on their own money or points, or a business they belong to. */
async function assertNotSelf(adminId: string, req: AdminRequest) {
  const own = () => new AdminError('Admins can’t act on their own account or money', 'SELF_ACTION', 403)
  if (TARGET[req.action] === 'User' && req.targetId === adminId) throw own()
  if (req.action === 'refund_payment') {
    const t = await prisma.transaction.findUnique({ where: { id: req.targetId }, select: { userId: true, vendorId: true } })
    if (!t) throw new AdminError('Payment not found', 'NOT_FOUND', 404)
    if (t.userId === adminId) throw own()
    if (t.vendorId && (await prisma.businessMember.count({ where: { vendorId: t.vendorId, userId: adminId, removedAt: null } }))) throw own()
  }
  if (TARGET[req.action] === 'Vendor' && (await prisma.businessMember.count({ where: { vendorId: req.targetId, userId: adminId, removedAt: null } }))) throw own()
  if (TARGET[req.action] === 'Event' || TARGET[req.action] === 'EarlyPayout') {
    const vendorId = TARGET[req.action] === 'Event'
      ? (await prisma.event.findUnique({ where: { id: req.targetId }, select: { vendorId: true } }))?.vendorId
      : (await prisma.earlyPayout.findUnique({ where: { id: req.targetId }, select: { vendorId: true } }))?.vendorId
    if (vendorId && (await prisma.businessMember.count({ where: { vendorId, userId: adminId, removedAt: null } }))) throw own()
  }
}

async function execute(adminId: string, req: AdminRequest): Promise<unknown> {
  const biz = await import('@/lib/biz')
  switch (req.action) {
    case 'approve_business': return { state: await biz.approveBusiness(req.targetId, req.reason) }
    case 'decline_business': await biz.declineBusiness(req.targetId, req.reason); return { state: 'DECLINED' }
    case 'pause_business': await biz.pauseBusiness(req.targetId, req.reason, { fraud: Boolean(req.data?.fraud) }); return { state: 'PAUSED' }
    case 'unpause_business': await biz.unpauseBusiness(req.targetId); return { state: 'LIVE' }
    case 'remove_business': return biz.removeBusiness(req.targetId, req.reason)
    case 'check_licence': await prisma.vendor.update({ where: { id: req.targetId }, data: { licenceCheckedAt: new Date() } }); return { ok: true }
    case 'approve_change': {
      const v = await prisma.vendor.findUniqueOrThrow({ where: { id: req.targetId }, select: { pendingChanges: true } })
      const c = (v.pendingChanges ?? {}) as { name?: string; lat?: number; lng?: number; neighborhood?: string }
      await prisma.vendor.update({ where: { id: req.targetId }, data: { ...c, pendingChanges: Prisma.DbNull } })
      return { applied: c }
    }
    case 'reject_change': await prisma.vendor.update({ where: { id: req.targetId }, data: { pendingChanges: Prisma.DbNull } }); return { ok: true }
    case 'refund_payment': {
      const { refundPayment } = await import('@/lib/biz-pay')
      return refundPayment({ transactionId: req.targetId, amountCents: refundCentsOf(req), byUserId: adminId, reason: req.reason, byAdmin: true })
    }
    case 'adjust_points': {
      const points = Math.trunc(Number(req.data?.points))
      if (!Number.isFinite(points) || points === 0) throw new AdminError('Give the points to add or take away', 'BAD_INPUT', 400)
      // A new, reasoned ledger line; never an edit of an old one.
      await prisma.$transaction(async tx => {
        await tx.pointsLedger.create({ data: { userId: req.targetId, points, kind: 'adjust', reason: `admin: ${req.reason}`.slice(0, 200), sourceType: 'admin_action' } })
        const { syncPoints } = await import('@/lib/points-ledger')
        await syncPoints(tx, req.targetId)
      })
      return { points }
    }
    case 'pause_account': await prisma.user.update({ where: { id: req.targetId }, data: { pausedAt: new Date(), pausedReason: req.reason } }); return { paused: true }
    case 'unpause_account': {
      // Clears both pauses: Spec 6 (account) and Spec 1 fraud review (redeeming), and closes its alerts.
      await prisma.user.update({ where: { id: req.targetId }, data: { pausedAt: null, pausedReason: null } })
      const { clearAccount } = await import('@/lib/fraud')
      await clearAccount(req.targetId)
      return { paused: false }
    }
    case 'approve_event': { const { approveEvent } = await import('@/lib/promoter'); return { status: (await approveEvent(req.targetId)).status } }
    case 'reject_event': {
      const r = await prisma.event.updateMany({ where: { id: req.targetId, status: 'IN_REVIEW' }, data: { status: 'DRAFT' } })
      if (!r.count) throw new AdminError('This event isn’t waiting for a check', 'BAD_STATE', 409)
      return { status: 'DRAFT' }
    }
    case 'approve_early_payout':
    case 'decline_early_payout': {
      const { decideEarlyPayout } = await import('@/lib/promoter')
      return { status: (await decideEarlyPayout(adminId, req.targetId, req.action === 'approve_early_payout')).status }
    }
    // ── Spec 1 money ──
    case 'build_payout_batch': {
      const { buildPayoutBatch } = await import('@/lib/payouts')
      return buildPayoutBatch(new Date(), { anyDay: true })
    }
    case 'mark_payout_paid': {
      const ref = String(req.data?.reference ?? '').trim()
      if (!ref) throw new AdminError('Add the bank transfer reference', 'REFERENCE_REQUIRED', 400)
      const { markPayoutPaid } = await import('@/lib/payouts')
      const p = await markPayoutPaid(req.targetId, ref, adminId)
      return { status: p.status, statement: p.statement }
    }
    case 'resolve_problem': {
      const { resolveProblem } = await import('@/lib/wallet')
      return { status: (await resolveProblem(req.targetId, req.reason))?.status ?? 'NOT_FOUND' }
    }
    case 'chargeback': {
      const { chargeback } = await import('@/lib/wallet')
      return chargeback(req.targetId)
    }
    case 'release_topup':
    case 'reject_topup': {
      // A top-up WiPay confirmed for a different amount (Spec 1): credit what WiPay confirmed, or refuse it.
      const t = await prisma.topUp.findUnique({ where: { id: req.targetId } })
      if (!t || t.status !== 'REVIEW') throw new AdminError('This top-up isn’t waiting for review', 'BAD_STATE', 409)
      if (req.action === 'reject_topup') {
        await prisma.topUp.updateMany({ where: { id: t.id, status: 'REVIEW' }, data: { status: 'DECLINED', declineReason: `Rejected by ETA: ${req.reason}` } })
        return { status: 'DECLINED' }
      }
      const { ACC, lockUser, post, syncWallet } = await import('@/lib/ledger')
      const { topUpFeeCents } = await import('@/lib/wallet')
      // What reaches the wallet: what WiPay confirmed, less the card processing for that amount.
      const confirmed = t.confirmedCents ?? 0
      let cents = confirmed
      while (cents > 0 && cents + (await topUpFeeCents(cents)) > confirmed) cents--
      await prisma.$transaction(async tx => {
        const ok = await tx.topUp.updateMany({ where: { id: t.id, status: 'REVIEW' }, data: { status: 'CONFIRMED', amountCents: cents, confirmedCents: cents, feeCents: confirmed - cents } })
        if (!ok.count) return
        await lockUser(tx, t.userId)
        await tx.transaction.create({ data: { userId: t.userId, amount: cents / 100, amountCents: cents, type: 'TOPUP', status: 'COMPLETED', rail: 'card', description: 'Top-up (checked by ETA)', topUpId: t.id } })
        await post(tx, [{ account: ACC.wallet(t.userId), cents, kind: 'topup', topUpId: t.id }, { account: ACC.wipay, cents: -cents, kind: 'topup', topUpId: t.id }])
        await syncWallet(tx, t.userId)
      })
      return { status: 'CONFIRMED', cents }
    }
    case 'give_credit': {
      const cents = Math.round(Number(req.data?.cents))
      if (!Number.isFinite(cents) || cents <= 0 || cents > 50000) throw new AdminError('Credit is between 1 cent and US$500', 'BAD_AMOUNT', 400)
      const { giveCredit } = await import('@/lib/wallet-pay')
      await prisma.$transaction(tx => giveCredit(tx, req.targetId, cents, `ETA credit: ${req.reason}`))
      return { cents }
    }
    case 'approve_referral':
    case 'reject_referral': {
      // Spec 2: held referrals are approved (both bonuses paid) or rejected, with the reason.
      const { decideHeldReferral } = await import('@/lib/referrals')
      const ref = await decideHeldReferral(req.targetId, req.action === 'approve_referral', req.reason)
      if (!ref) throw new AdminError('Referral not found', 'NOT_FOUND', 404)
      return { status: ref.status }
    }
    case 'retry_card_refund': {
      const r = await prisma.cardRefund.findUnique({ where: { id: req.targetId }, include: { topUp: true } })
      if (!r || r.status !== 'FAILED' || !r.topUp) throw new AdminError('This refund isn’t waiting to be sent', 'BAD_STATE', 409)
      const { wipay } = await import('@/lib/wipay')
      const out = await wipay().refundCard({ wipayRef: r.topUp.wipayRef ?? '', cents: r.cents, topUpId: r.topUp.id, confirmedAt: r.topUp.confirmedAt ?? r.topUp.createdAt })
      // Marked sent by hand (refunded from WiPay's dashboard) with data.reference, or sent now through the API.
      const manual = String(req.data?.reference ?? '').trim()
      if (out.ok || manual) await prisma.cardRefund.update({ where: { id: r.id }, data: { status: 'SENT', wipayRef: out.ok ? out.ref : manual, sentAt: new Date(), error: null } })
      else if (out.tooOld) await prisma.cardRefund.update({ where: { id: r.id }, data: { status: 'BANK_TRANSFER', error: out.error } })
      return { status: out.ok || manual ? 'SENT' : out.tooOld ? 'BANK_TRANSFER' : 'FAILED' }
    }
  }
}

/**
 * Runs an admin action, or files it for a second admin. Always logged.
 * Returns { id, status: 'DONE' | 'PENDING', result? }.
 */
export async function runAdminAction(adminId: string, req: AdminRequest): Promise<{ id: string; status: 'DONE' | 'PENDING'; result?: unknown }> {
  const reason = req.reason?.trim() ?? ''
  if (reason.length < MIN_REASON) throw new AdminError('Write a reason for this admin action', 'REASON_REQUIRED', 400)
  await assertNotSelf(adminId, req)
  const base = { adminId, action: req.action, targetType: TARGET[req.action], targetId: req.targetId, reason, data: (req.data ?? {}) as Prisma.InputJsonValue }
  if (await needsSecondAdmin(req)) {
    const row = await prisma.adminAction.create({ data: { ...base, status: 'PENDING' } })
    return { id: row.id, status: 'PENDING' }
  }
  const result = await execute(adminId, { ...req, reason })
  const row = await prisma.adminAction.create({ data: { ...base, status: 'DONE', data: { ...(req.data ?? {}), result: JSON.parse(JSON.stringify(result ?? null)) } as Prisma.InputJsonValue } })
  return { id: row.id, status: 'DONE', result }
}

/** A second admin approves (or rejects) a pending action. Never the one who asked. */
export async function decideAdminAction(secondAdminId: string, id: string, approve: boolean, reason: string): Promise<{ status: string; result?: unknown }> {
  if ((reason?.trim().length ?? 0) < MIN_REASON) throw new AdminError('Write a reason for this admin action', 'REASON_REQUIRED', 400)
  const row = await prisma.adminAction.findUnique({ where: { id } })
  if (!row || row.status !== 'PENDING') throw new AdminError('Nothing waiting with that id', 'NOT_FOUND', 404)
  if (row.adminId === secondAdminId) throw new AdminError('A second admin has to approve this', 'SECOND_ADMIN_REQUIRED', 403)
  const req: AdminRequest = { action: row.action as AdminActionName, targetId: row.targetId!, reason: row.reason, data: (row.data ?? {}) as Record<string, unknown> }
  await assertNotSelf(secondAdminId, req)
  // Claim it first so two approvals can't both run it.
  const claimed = await prisma.adminAction.updateMany({ where: { id, status: 'PENDING' }, data: { status: approve ? 'RUNNING' : 'REJECTED', secondAdminId, secondReason: reason.trim(), decidedAt: new Date() } })
  if (!claimed.count) throw new AdminError('Someone already decided this', 'ALREADY_DECIDED')
  if (!approve) return { status: 'REJECTED' }
  try {
    const result = await execute(row.adminId, req)
    await prisma.adminAction.update({ where: { id }, data: { status: 'DONE' } })
    return { status: 'DONE', result }
  } catch (e) {
    await prisma.adminAction.update({ where: { id }, data: { status: 'FAILED' } })
    throw e
  }
}

export function adminErrorResponse(e: unknown): NextResponse | null {
  if (e instanceof AdminError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status })
  if (e && typeof e === 'object' && 'code' in e && 'status' in e && e instanceof Error) {
    return NextResponse.json({ error: e.message, code: (e as { code: string }).code }, { status: (e as unknown as { status: number }).status })
  }
  return null
}
