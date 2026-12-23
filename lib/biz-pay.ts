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
import { payFromWallet, refundWallet, WalletError } from '@/lib/wallet-pay'
import { lockUser, paymentParts } from '@/lib/ledger'
import { planBoosts } from '@/lib/points-ledger'
import { convert, formatCents } from '@/lib/money'
import { getUsdToJmd } from '@/lib/exchange-rate'
import { notifyUser } from '@/lib/notify'
import { afterWalletRefund } from '@/lib/wallet'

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

export interface PayVendorInput {
  userId: string
  vendorId: string
  staffId: string | null
  billId?: string | null
  /** What the customer typed, in the currency they see. Ignored with a bill. */
  amountCents?: number
  tipCents?: number
  currency?: 'USD' | 'JMD'
  /** One payment per key: a double tap or a retry returns the first payment. */
  requestKey?: string | null
}

/**
 * Pays the business from the guest's wallet (Spec 1 "Paying a vendor"). With
 * a bill the amount is the bill's; otherwise the guest typed it, in US or
 * Jamaican dollars (converted at the day's rate, both recorded). The wallet
 * is checked and charged in one step; the same request key never pays twice.
 */
export async function payVendor(input: PayVendorInput) {
  const w = await settings('wallet')
  const currency = input.currency ?? 'USD'
  const rate = currency === 'JMD' ? await getUsdToJmd() : null
  const toUsd = (c: number) => (rate ? convert(c, 'JMD', 'USD', rate.rateMicro) : c)
  if (input.requestKey) {
    const done = await prisma.transaction.findUnique({ where: { userId_requestKey: { userId: input.userId, requestKey: input.requestKey } } })
    if (done) return { tx: done, repeated: true }
  }
  let cents: number
  if (input.billId) {
    const bill = await prisma.bill.findUnique({ where: { id: input.billId } })
    if (!bill || bill.vendorId !== input.vendorId || bill.status !== 'OPEN') throw new PayCodeError('This bill has already been paid or cancelled', 'BILL_CLOSED')
    cents = bill.amountCents
  } else {
    cents = toUsd(Math.round(input.amountCents ?? 0))
  }
  const tipCents = toUsd(Math.max(0, Math.round(input.tipCents ?? 0)))
  if (cents < w.minPaymentCents || cents > w.maxPaymentCents) {
    throw new WalletError(`Payments are between US$${w.minPaymentCents / 100} and US$${w.maxPaymentCents / 100}`)
  }
  const v = await prisma.vendor.findUniqueOrThrow({ where: { id: input.vendorId }, select: { id: true, name: true, state: true } })
  const why = cantPayReason(v)
  if (why) throw new PayCodeError(why, 'NOT_PAYABLE')
  // Paying twice is blocked: today's booking here is already paid in full (Spec 3).
  await assertNotPaidTwice(input.userId, v.id)
  // The boost that applies (quiet hours, rainy day or birthday); worked out before the transaction.
  const place = await prisma.vendor.findUniqueOrThrow({ where: { id: v.id }, select: { id: true, city: true, indoor: true } })
  const boosts = await planBoosts(input.userId, place)
  try {
    const tx = await prisma.$transaction(async db => {
      if (input.billId) {
        // Claim the bill so it can't be paid twice.
        const claimed = await db.bill.updateMany({ where: { id: input.billId, status: 'OPEN' }, data: { status: 'PAID', paidById: input.userId, paidAt: new Date() } })
        if (!claimed.count) throw new PayCodeError('This bill has already been paid', 'BILL_CLOSED')
      }
      const row = await payFromWallet(db, { userId: input.userId, cents, tipCents, description: v.name, vendorId: v.id, staffId: input.staffId, billId: input.billId ?? null, requestKey: input.requestKey ?? null, currency, rateMicro: rate?.rateMicro ?? null, boosts })
      if (input.billId) await db.bill.update({ where: { id: input.billId }, data: { transactionId: row.id } })
      // Paying this vendor that day completes the guest's booking here and counts toward its balance.
      const bookingId = await applyVendorPayment(db, input.userId, v.id, cents)
      if (bookingId) await db.transaction.update({ where: { id: row.id }, data: { bookingId } })
      return row
    })
    notifyVendorPaid(tx.id).catch(err => console.error('Vendor paid notice failed:', err))
    return { tx, repeated: false }
  } catch (e) {
    // Two taps racing: the second hits the unique request key; hand back the first.
    if ((e as { code?: string }).code === 'P2002' && input.requestKey) {
      const done = await prisma.transaction.findUnique({ where: { userId_requestKey: { userId: input.userId, requestKey: input.requestKey } } })
      if (done) return { tx: done, repeated: true }
    }
    throw e
  }
}

/** Scan & Pay with the vendor's live code: the code names the vendor (and staff member, and any bill). */
export async function payWithCode(input: { userId: string; code: string; amount?: number; tip?: number; amountCents?: number; tipCents?: number; currency?: 'USD' | 'JMD'; requestKey?: string | null }) {
  const c = readPayCode(input.code)
  const scan = await scanPayCode(input.code)
  const r = await payVendor({
    userId: input.userId, vendorId: scan.vendor.id, staffId: c.s, billId: scan.bill?.id ?? null,
    amountCents: input.amountCents ?? Math.round((input.amount ?? 0) * 100),
    tipCents: input.tipCents ?? Math.round((input.tip ?? 0) * 100),
    currency: input.currency, requestKey: input.requestKey,
  })
  return { ...r, vendor: scan.vendor, amount: (r.tx.amountCents ?? Math.round(r.tx.amount * 100)) / 100, tip: r.tx.tip }
}

/** "Paid $45.00 by Jordan H.": a notification to everyone at the business. */
export async function notifyVendorPaid(transactionId: string) {
  const t = await prisma.transaction.findUnique({ where: { id: transactionId }, include: { user: { select: { name: true } } } })
  if (!t?.vendorId) return
  const members = await prisma.businessMember.findMany({ where: { vendorId: t.vendorId, removedAt: null }, select: { userId: true } })
  const title = `Paid ${formatCents(Math.round(t.amount * 100), 'USD')} by ${shortName(t.user.name) ?? 'a guest'}`
  await Promise.all(members.map(m => notifyUser(m.userId, 'bookings', `paid:${t.id}:${m.userId}`, { title, body: 'ETA Wallet payment', url: `/biz/${t.vendorId}` }, { whatsapp: false })))
}

// ── Make a bill ──────────────────────────────────────────────────────────

export interface BillItem { menuItemId?: string; name: string; priceCents: number; qty: number }

export async function makeBill(vendorId: string, staffId: string, input: { amountCents?: number; items?: Array<{ menuItemId: string; qty: number }>; note?: string; taxCents?: number; serviceCents?: number }) {
  const taxCents = input.items?.length ? Math.max(0, Math.round(input.taxCents ?? 0)) : 0
  const serviceCents = input.items?.length ? Math.max(0, Math.round(input.serviceCents ?? 0)) : 0
  let amountCents = input.amountCents ?? 0
  let items: BillItem[] | null = null
  if (input.items?.length) {
    const menu = await prisma.menuItem.findMany({ where: { vendorId, id: { in: input.items.map(i => i.menuItemId) } }, select: { id: true, name: true, price: true } })
    items = input.items.map(i => {
      const m = menu.find(x => x.id === i.menuItemId)
      if (!m) throw new BizError('An item isn’t on this menu', 'BAD_ITEM', 400)
      return { menuItemId: m.id, name: m.name, priceCents: Math.round(Number(m.price) * 100), qty: i.qty }
    })
    amountCents = items.reduce((s, i) => s + i.priceCents * i.qty, 0) + taxCents + serviceCents
  }
  const w = await settings('wallet')
  if (amountCents < w.minPaymentCents || amountCents > w.maxPaymentCents) throw new BizError(`A bill is between US$${w.minPaymentCents / 100} and US$${w.maxPaymentCents / 100}`, 'BAD_AMOUNT', 400)
  return prisma.bill.create({ data: { vendorId, createdById: staffId, amountCents, items: items ?? undefined, taxCents, serviceCents, note: input.note ?? null } })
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
 * Refunds all or part of a payment to the guest's wallet (Spec 1 Refunds).
 * Vendors can do it for business.vendorRefundDays; managers up to their
 * limit (checked by the caller); ETA admins any time. The vendor share, tip
 * and ETA's fee come back in proportion. If the guest's trip is over, the
 * money goes straight on to their card.
 */
export async function refundPayment(input: { transactionId: string; amountCents: number; byUserId: string; reason?: string; byAdmin?: boolean; vendorId?: string }) {
  const t = await prisma.transaction.findUnique({ where: { id: input.transactionId } })
  if (!t || t.type !== 'PAYMENT' || t.status !== 'COMPLETED') throw new BizError('Payment not found', 'NOT_FOUND', 404)
  if (input.vendorId && t.vendorId !== input.vendorId) throw new BizError('Payment not found', 'NOT_FOUND', 404)
  if (!input.byAdmin) {
    const days = (await settings('business')).vendorRefundDays
    if (Date.now() - t.createdAt.getTime() > days * 86_400_000) throw new BizError(`Payments can be refunded for ${days} days`, 'TOO_LATE')
  }
  const cents = Math.round(input.amountCents)
  const row = await prisma.$transaction(async db => {
    await lockUser(db, t.userId)
    const parts = await paymentParts(db, t.id)
    const left = parts.cardCents + parts.creditCents
    if (cents <= 0 || cents > left) throw new BizError(left > 0 ? `You can refund up to US$${(left / 100).toFixed(2)}` : 'This payment is already fully refunded', 'BAD_AMOUNT', 400)
    const r = await refundWallet(db, { userId: t.userId, cents, paymentId: t.id, vendorId: t.vendorId, staffId: input.byUserId, description: `Refund · ${t.description ?? ''}`.trim() })
    return r!
  })
  await afterWalletRefund(t.userId, t.id, cents).catch(err => console.error('After-refund step failed:', err))
  return row
}
