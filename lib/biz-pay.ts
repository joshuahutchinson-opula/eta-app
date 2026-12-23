// lib/biz-pay.ts — getting paid at the counter (Spec 1 "Paying a vendor",
// Spec 7 "Getting paid"): the live QR, Make a bill, the payment itself, the
// vendor's Today list and refunds. Each payment and refund records the staff
// member who handled it.
//
// The live QR changes every wallet.qrRotateSeconds and each code is signed by
// ETA, names the business (and the staff member showing it, and the bill if
// there is one) and expires after wallet.qrValidSeconds.
import jwt from 'jsonwebtoken'
import crypto from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { applyVendorPayment, assertNotPaidTwice } from '@/lib/booking'
import { settings } from '@/lib/settings'
import { shortName } from '@/lib/privacy'
import { BizError, cantPayReason } from '@/lib/biz'
import { payFromWallet, WalletError } from '@/lib/wallet-pay'

function secret(): string {
  const s = process.env.JWT_SECRET
  if (!s) throw new Error('JWT_SECRET is not set')
  return `${s}:pay-qr`
}

interface PayClaims { v: string; s: string; b?: string; n: string }

/** A fresh code for the vendor's screen. */
export async function issuePayCode(vendorId: string, staffId: string, billId?: string | null): Promise<{ code: string; expiresAt: string; refreshInSeconds: number; name: string }> {
  const w = await settings('wallet')
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: vendorId }, select: { name: true, state: true } })
  const why = cantPayReason(v)
  if (why) throw new BizError(why, 'NOT_PAYABLE')
  if (billId) {
    const bill = await prisma.bill.findUnique({ where: { id: billId }, select: { vendorId: true, status: true } })
    if (!bill || bill.vendorId !== vendorId || bill.status !== 'OPEN') throw new BizError('That bill is closed', 'BILL_CLOSED')
  }
  const claims: PayClaims = { v: vendorId, s: staffId, n: crypto.randomBytes(6).toString('base64url'), ...(billId ? { b: billId } : {}) }
  const code = jwt.sign(claims, secret(), { expiresIn: w.qrValidSeconds })
  return { code, expiresAt: new Date(Date.now() + w.qrValidSeconds * 1000).toISOString(), refreshInSeconds: w.qrRotateSeconds, name: v.name }
}

export class PayCodeError extends Error {
  constructor(message: string, public code: 'EXPIRED' | 'INVALID' | 'NOT_PAYABLE' | 'BILL_CLOSED') { super(message) }
}

export function readPayCode(code: string): PayClaims {
  try {
    const c = jwt.verify(code, secret()) as PayClaims
    if (!c || typeof c.v !== 'string' || typeof c.s !== 'string') throw new Error('bad')
    return c
  } catch (e) {
    if (e instanceof jwt.TokenExpiredError) throw new PayCodeError('This code has expired. Scan the QR again.', 'EXPIRED')
    throw new PayCodeError('That isn’t an ETA pay code', 'INVALID')
  }
}

export interface ScanResult {
  vendor: { id: string; name: string; neighborhood: string; image: string | null }
  bill: { id: string; amountCents: number; currency: string; items: unknown; note: string | null } | null
}

/** What the guest sees after scanning, before paying: the real business name and any bill. */
export async function scanPayCode(code: string): Promise<ScanResult> {
  const c = readPayCode(code)
  const v = await prisma.vendor.findUnique({ where: { id: c.v }, select: { id: true, name: true, neighborhood: true, images: true, state: true } })
  if (!v) throw new PayCodeError('That isn’t an ETA pay code', 'INVALID')
  const why = cantPayReason(v)
  if (why) throw new PayCodeError(why, 'NOT_PAYABLE')
  let bill: ScanResult['bill'] = null
  if (c.b) {
    const b = await prisma.bill.findUnique({ where: { id: c.b } })
    if (!b || b.vendorId !== v.id || b.status !== 'OPEN') throw new PayCodeError('This bill has already been paid or cancelled', 'BILL_CLOSED')
    bill = { id: b.id, amountCents: b.amountCents, currency: b.currency, items: b.items, note: b.note }
  }
  return { vendor: { id: v.id, name: v.name, neighborhood: v.neighborhood, image: v.images[0] ?? null }, bill }
}

/**
 * Pays the business from the guest's wallet. With a bill the amount is the
 * bill's (whatever the guest's screen sends is ignored); without one the
 * guest typed it. Amounts are US dollars here until Stage 7's ledger.
 */
export async function payWithCode(input: { userId: string; code: string; amount?: number; tip?: number }) {
  const c = readPayCode(input.code)
  const scan = await scanPayCode(input.code)
  const w = await settings('wallet')
  const tip = Math.round((input.tip ?? 0) * 100) / 100
  const amount = scan.bill ? scan.bill.amountCents / 100 : Math.round((input.amount ?? 0) * 100) / 100
  const cents = Math.round(amount * 100)
  if (cents < w.minPaymentCents || cents > w.maxPaymentCents) {
    throw new WalletError(`Payments are between US$${w.minPaymentCents / 100} and US$${w.maxPaymentCents / 100}`)
  }
  // Paying twice is blocked: today's booking here is already paid in full (Spec 3).
  await assertNotPaidTwice(input.userId, scan.vendor.id)
  const tx = await prisma.$transaction(async db => {
    if (scan.bill) {
      // Claim the bill so it can't be paid twice.
      const claimed = await db.bill.updateMany({ where: { id: scan.bill.id, status: 'OPEN' }, data: { status: 'PAID', paidById: input.userId, paidAt: new Date() } })
      if (!claimed.count) throw new PayCodeError('This bill has already been paid', 'BILL_CLOSED')
    }
    const row = await payFromWallet(db, { userId: input.userId, amount: Math.round((amount + tip) * 100) / 100, tip, description: scan.vendor.name, vendorId: scan.vendor.id, staffId: c.s, billId: scan.bill?.id ?? null })
    if (scan.bill) await db.bill.update({ where: { id: scan.bill.id }, data: { transactionId: row.id } })
    // Paying this vendor that day completes the guest's booking here and counts toward its balance.
    const bookingId = await applyVendorPayment(db, input.userId, scan.vendor.id, cents)
    if (bookingId) await db.transaction.update({ where: { id: row.id }, data: { bookingId } })
    return row
  })
  return { tx, vendor: scan.vendor, amount, tip }
}

// ── Make a bill ──────────────────────────────────────────────────────────

export interface BillItem { menuItemId?: string; name: string; priceCents: number; qty: number }

export async function makeBill(vendorId: string, staffId: string, input: { amountCents?: number; items?: Array<{ menuItemId: string; qty: number }>; note?: string }) {
  let amountCents = input.amountCents ?? 0
  let items: BillItem[] | null = null
  if (input.items?.length) {
    const menu = await prisma.menuItem.findMany({ where: { vendorId, id: { in: input.items.map(i => i.menuItemId) } }, select: { id: true, name: true, price: true } })
    items = input.items.map(i => {
      const m = menu.find(x => x.id === i.menuItemId)
      if (!m) throw new BizError('An item isn’t on this menu', 'BAD_ITEM', 400)
      return { menuItemId: m.id, name: m.name, priceCents: Math.round(Number(m.price) * 100), qty: i.qty }
    })
    amountCents = items.reduce((s, i) => s + i.priceCents * i.qty, 0)
  }
  const w = await settings('wallet')
  if (amountCents < w.minPaymentCents || amountCents > w.maxPaymentCents) throw new BizError(`A bill is between US$${w.minPaymentCents / 100} and US$${w.maxPaymentCents / 100}`, 'BAD_AMOUNT', 400)
  return prisma.bill.create({ data: { vendorId, createdById: staffId, amountCents, items: items ?? undefined, note: input.note ?? null } })
}

// ── Today's payments ─────────────────────────────────────────────────────

export async function paymentsSince(vendorId: string, since: Date) {
  const rows = await prisma.transaction.findMany({
    where: { vendorId, type: { in: ['PAYMENT', 'REFUND'] }, createdAt: { gte: since } },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { user: { select: { name: true } } },
  })
  const staffIds = Array.from(new Set(rows.map(r => r.staffId).filter((x): x is string => Boolean(x))))
  const staff = staffIds.length ? await prisma.user.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : []
  return rows.map(r => ({
    id: r.id,
    type: r.type,
    amountCents: Math.round(r.amount * 100),
    tipCents: Math.round(r.tip * 100),
    guest: shortName(r.user.name),
    at: r.createdAt.toISOString(),
    staff: shortName(staff.find(s => s.id === r.staffId)?.name ?? null),
    billId: r.billId,
    refundOfId: r.refundOfId,
  }))
}

// ── Refunds ──────────────────────────────────────────────────────────────

/**
 * Refunds all or part of a payment to the guest's wallet. Vendors can do it
 * for business.vendorRefundDays; managers up to their limit (checked by the
 * caller). Stage 7 moves this onto the ledger (waiting money first, then the
 * next payout; ETA's fee returned on a full refund).
 */
export async function refundPayment(input: { transactionId: string; amountCents: number; byUserId: string; reason?: string; byAdmin?: boolean; vendorId?: string }) {
  const t = await prisma.transaction.findUnique({ where: { id: input.transactionId } })
  if (!t || t.type !== 'PAYMENT' || t.status !== 'COMPLETED') throw new BizError('Payment not found', 'NOT_FOUND', 404)
  if (input.vendorId && t.vendorId !== input.vendorId) throw new BizError('Payment not found', 'NOT_FOUND', 404)
  if (!input.byAdmin) {
    const days = (await settings('business')).vendorRefundDays
    if (Date.now() - t.createdAt.getTime() > days * 86_400_000) throw new BizError(`Payments can be refunded for ${days} days`, 'TOO_LATE')
  }
  const already = await prisma.transaction.aggregate({ where: { refundOfId: t.id, type: 'REFUND' }, _sum: { amount: true } })
  const left = Math.round((t.amount - (already._sum.amount ?? 0)) * 100)
  const cents = Math.round(input.amountCents)
  if (cents <= 0 || cents > left) throw new BizError(left > 0 ? `You can refund up to US$${(left / 100).toFixed(2)}` : 'This payment is already fully refunded', 'BAD_AMOUNT', 400)
  return prisma.$transaction(async db => {
    await db.user.update({ where: { id: t.userId }, data: { walletBalance: { increment: cents / 100 } } })
    return db.transaction.create({
      data: { userId: t.userId, vendorId: t.vendorId, amount: cents / 100, type: 'REFUND', status: 'COMPLETED', rail: 'ETA Wallet', description: `Refund · ${t.description ?? ''}`.trim(), staffId: input.byUserId, refundOfId: t.id },
    })
  })
}
