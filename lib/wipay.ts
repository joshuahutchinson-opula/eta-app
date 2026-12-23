// lib/wipay.ts — the WiPay adapter (Spec 1). Everything ETA needs from WiPay
// goes through this one interface: card checkout for a top-up, reading its
// confirmation (the customer's return and WiPay's callback), refunding to
// the card, and the daily report for reconciliation.
//
// Two adapters:
//   test  (default) WiPay's test mode stand-in. Confirmations are signed with
//         the server secret, so a forged one is refused exactly like a real
//         forged callback. Tests and local development use this.
//   live  WIPAY_MODE=live. WiPay Jamaica's hosted card checkout. Needs
//         WIPAY_ACCOUNT_NUMBER and WIPAY_API_KEY. Only reachable while
//         PAYMENTS_LIVE is on (every paying route checks that first).
import crypto from 'node:crypto'
import { absoluteUrl } from '@/lib/site-url'

export interface CheckoutRequest {
  topUpId: string
  /** What the card is charged: the top-up plus card processing. */
  totalCents: number
  customer: { name: string | null; email: string }
}

export interface Confirmation {
  topUpId: string
  wipayRef: string
  status: 'success' | 'failed'
  /** What WiPay says it charged. */
  totalCents: number
  /** 3D Secure result: only 'Y' (the bank authenticated the cardholder) is accepted. */
  threeDS: string | null
  reason?: string
}

export type CardRefundResult =
  | { ok: true; ref: string }
  | { ok: false; tooOld: boolean; error: string }

export interface DailyReport { topUpCents: number; refundCents: number }

export interface WipayAdapter {
  mode: 'test' | 'live'
  startCheckout(req: CheckoutRequest): Promise<{ url: string }>
  /** The confirmation in a return redirect or callback; null when it isn't genuine. */
  readConfirmation(params: Record<string, string>): Confirmation | null
  refundCard(input: { wipayRef: string; cents: number; topUpId: string; confirmedAt: Date }): Promise<CardRefundResult>
  dailyReport(day: string): Promise<DailyReport>
}

// ── Test mode ────────────────────────────────────────────────────────────

function testSecret(): string {
  return `${process.env.JWT_SECRET ?? 'dev-secret'}:wipay-test`
}

function sign(fields: string[]): string {
  return crypto.createHmac('sha256', testSecret()).update(fields.join('|')).digest('hex')
}

/** Test mode: the confirmation WiPay's test checkout would send back. */
export function testConfirmation(c: Confirmation): Record<string, string> {
  const fields = [c.topUpId, c.wipayRef, c.status, String(c.totalCents), c.threeDS ?? '', c.reason ?? '']
  return { order_id: c.topUpId, transaction_id: c.wipayRef, status: c.status, total: (c.totalCents / 100).toFixed(2), threeds: c.threeDS ?? '', message: c.reason ?? '', hash: sign(fields) }
}

/** Test mode: WiPay's report for a day, set by a test; otherwise built from ETA's own records. */
const testReports = new Map<string, DailyReport>()
export function setTestReport(day: string, report: DailyReport | null) {
  if (report) testReports.set(day, report)
  else testReports.delete(day)
}
/** Test mode: refunds WiPay won't take, by top-up id. */
const testRefundFailures = new Set<string>()
export function failTestRefunds(topUpId: string, fail = true) {
  if (fail) testRefundFailures.add(topUpId)
  else testRefundFailures.delete(topUpId)
}

/** WiPay's card-refund window. WIPAY: confirm how old a payment WiPay can still refund to the card. */
export const CARD_REFUND_WINDOW_DAYS = 120

const testAdapter: WipayAdapter = {
  mode: 'test',
  async startCheckout(req) {
    return { url: absoluteUrl(`/wallet/test-checkout?topUp=${encodeURIComponent(req.topUpId)}&total=${req.totalCents}`) }
  },
  readConfirmation(p) {
    const totalCents = Math.round(Number(p.total) * 100)
    const c: Confirmation = { topUpId: p.order_id ?? '', wipayRef: p.transaction_id ?? '', status: p.status === 'success' ? 'success' : 'failed', totalCents, threeDS: p.threeds || null, reason: p.message || undefined }
    if (!c.topUpId || !c.wipayRef || !Number.isFinite(totalCents)) return null
    const want = sign([c.topUpId, c.wipayRef, p.status ?? '', String(totalCents), p.threeds ?? '', p.message ?? ''])
    const got = p.hash ?? ''
    if (want.length !== got.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) return null
    return c
  },
  async refundCard(input) {
    if (Date.now() - input.confirmedAt.getTime() > CARD_REFUND_WINDOW_DAYS * 86_400_000) return { ok: false, tooOld: true, error: 'Older than the card refund window' }
    if (testRefundFailures.has(input.topUpId)) return { ok: false, tooOld: false, error: 'WiPay test mode: refund refused' }
    return { ok: true, ref: `test-rf-${crypto.randomBytes(5).toString('hex')}` }
  },
  async dailyReport(day) {
    const set = testReports.get(day)
    if (set) return set
    const { ourDailyTotals } = await import('@/lib/payouts')
    const ours = await ourDailyTotals(day)
    return { topUpCents: ours.topUpCents, refundCents: ours.refundCents }
  },
}

// ── Live: WiPay Jamaica hosted checkout ──────────────────────────────────

function liveConfig() {
  const account = process.env.WIPAY_ACCOUNT_NUMBER
  const apiKey = process.env.WIPAY_API_KEY
  if (!account || !apiKey) throw new Error('WIPAY_ACCOUNT_NUMBER and WIPAY_API_KEY must be set for WIPAY_MODE=live')
  // WIPAY: confirm the Jamaica endpoint and whether a separate sandbox host is used.
  const base = process.env.WIPAY_BASE_URL || 'https://jm.wipayfinancial.com'
  return { account, apiKey, base, environment: process.env.WIPAY_ENVIRONMENT === 'sandbox' ? 'sandbox' : 'live' }
}

const liveAdapter: WipayAdapter = {
  mode: 'live',
  async startCheckout(req) {
    const cfg = liveConfig()
    // WIPAY: field names follow WiPay's hosted-checkout "payments/request" plugin; confirm them,
    // and that 3D Secure is enforced on every card payment for this account.
    const body = new URLSearchParams({
      account_number: cfg.account,
      avs: '0',
      country_code: 'JM',
      currency: 'USD',
      environment: cfg.environment,
      // The customer pays card processing on top (Spec 1 Decision 3): ETA adds it to the total itself.
      fee_structure: 'merchant_absorb',
      method: 'credit_card',
      order_id: req.topUpId,
      origin: 'ETA',
      response_url: absoluteUrl('/api/wallet/topups/return'),
      total: (req.totalCents / 100).toFixed(2),
    })
    const res = await fetch(`${cfg.base}/plugins/payments/request`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body })
    if (!res.ok) throw new Error(`WiPay checkout failed (${res.status})`)
    const data = await res.json() as { url?: string }
    if (!data.url) throw new Error('WiPay checkout returned no URL')
    return { url: data.url }
  },
  readConfirmation(p) {
    const cfg = liveConfig()
    // WIPAY: confirm the response hash. Documented as md5(transaction_id + total + api_key).
    const want = crypto.createHash('md5').update(`${p.transaction_id ?? ''}${p.total ?? ''}${cfg.apiKey}`).digest('hex')
    const got = (p.hash ?? '').toLowerCase()
    if (!p.transaction_id || !p.order_id || want.length !== got.length || !crypto.timingSafeEqual(Buffer.from(want), Buffer.from(got))) return null
    const totalCents = Math.round(Number(p.total) * 100)
    if (!Number.isFinite(totalCents)) return null
    // WIPAY: confirm the field that carries the 3D Secure result (assumed "threeds", 'Y' when authenticated).
    return { topUpId: p.order_id, wipayRef: p.transaction_id, status: p.status === 'success' ? 'success' : 'failed', totalCents, threeDS: p.threeds || null, reason: p.message || undefined }
  },
  async refundCard(input) {
    if (Date.now() - input.confirmedAt.getTime() > CARD_REFUND_WINDOW_DAYS * 86_400_000) return { ok: false, tooOld: true, error: 'Older than the card refund window' }
    // WIPAY: WiPay's card refund API (endpoint, auth, partial refunds, response). Until it's confirmed,
    // each refund is recorded as FAILED and shows in the admin's "failed to send" list to be refunded
    // from WiPay's merchant dashboard.
    return { ok: false, tooOld: false, error: 'WiPay card refund API not set up yet' }
  },
  async dailyReport(day) {
    // WIPAY: WiPay's settlement/transaction report for a day (API or CSV export). Until it's confirmed
    // the reconciliation can't match and alerts the admin every day.
    void day
    throw new Error('WiPay daily report not set up yet')
  },
}

export function wipay(): WipayAdapter {
  return process.env.WIPAY_MODE === 'live' ? liveAdapter : testAdapter
}
