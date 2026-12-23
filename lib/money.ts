// lib/money.ts — money is whole cents (integers), never floats. Every amount
// carries its currency, USD or JMD; the wallet is kept in USD and JMD prices
// convert at the day's rate (FxRate, lib/exchange-rate.ts). Rates are whole
// numbers too: rateMicro = JMD per USD × 1,000,000. Safe on server and client.

export type Currency = 'USD' | 'JMD'

export interface Money { cents: number; currency: Currency }

/** Used only when no rate has ever been stored (≈ J$157 per US$1). */
export const FALLBACK_USD_TO_JMD = 157
export const FALLBACK_RATE_MICRO = FALLBACK_USD_TO_JMD * 1_000_000

export class MoneyError extends Error {}

/** Throws unless n is a safe whole number of cents. */
export function assertCents(n: number, what = 'amount'): number {
  if (!Number.isSafeInteger(n)) throw new MoneyError(`${what} must be whole cents, got ${n}`)
  return n
}

export const money = (cents: number, currency: Currency): Money => ({ cents: assertCents(cents), currency })

/** "12.34" or 12.34 typed by a person → 1234. Rejects more than 2 decimals. */
export function parseCents(input: string | number): number {
  const s = String(input).trim().replace(/[,$\s]|J\$/g, '')
  const m = s.match(/^(-)?(\d+)(?:\.(\d{1,2}))?$/)
  if (!m) throw new MoneyError(`Not an amount: ${input}`)
  const cents = Number(m[2]) * 100 + Number((m[3] ?? '').padEnd(2, '0'))
  return assertCents(m[1] ? -cents : cents)
}

/** Round half away from zero of a / b, all integers (BigInt-safe). */
const B0 = BigInt(0)
const B2 = BigInt(2)
const B1E4 = BigInt(10_000)
const B1E6 = BigInt(1_000_000)

export function divRound(a: bigint, b: bigint): bigint {
  const neg = (a < B0) !== (b < B0)
  const A = a < B0 ? -a : a
  const B = b < B0 ? -b : b
  const q = (A * B2 + B) / (B2 * B)
  return neg ? -q : q
}

/** cents × basis points / 10,000, rounded half up. 5% = 500 bps. */
export function bps(cents: number, basisPoints: number): number {
  return Number(divRound(BigInt(assertCents(cents)) * BigInt(basisPoints), B1E4))
}

/** Convert between USD and JMD at rateMicro (JMD per USD × 1e6). */
export function convert(cents: number, from: Currency, to: Currency, rateMicro: number): number {
  assertCents(cents)
  if (from === to) return cents
  if (from === 'USD') return Number(divRound(BigInt(cents) * BigInt(rateMicro), B1E6))
  return Number(divRound(BigInt(cents) * B1E6, BigInt(rateMicro)))
}

export const toUsdCents = (m: Money, rateMicro: number) => convert(m.cents, m.currency, 'USD', rateMicro)
export const toJmdCents = (m: Money, rateMicro: number) => convert(m.cents, m.currency, 'JMD', rateMicro)

/**
 * Split a total into parts by weights so the parts add up exactly to the
 * total (largest remainder; ties go to the earliest part). Used for split
 * shares, table splits and package splits.
 */
export function allocate(total: number, weights: number[]): number[] {
  assertCents(total, 'total')
  if (weights.length === 0) return []
  const W = weights.reduce((a, b) => a + b, 0)
  if (W <= 0) throw new MoneyError('weights must add up to more than zero')
  const raw = weights.map(w => (BigInt(total) * BigInt(Math.round(w * 1e6))))
  const Wb = BigInt(Math.round(W * 1e6))
  const base = raw.map(r => Number(r / Wb))
  let left = total - base.reduce((a, b) => a + b, 0)
  const order = raw.map((r, i) => ({ i, rem: Number(r % Wb) })).sort((a, b) => b.rem - a.rem || a.i - b.i)
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) base[order[k].i]++
  return base
}

/** Even split of a total between n people, adding up exactly. */
export const splitEvenly = (total: number, n: number) => allocate(total, Array(n).fill(1))

/** "$45", "$45.50" or "J$4,500" from cents. */
export function formatCents(cents: number, currency: Currency): string {
  const neg = cents < 0
  const abs = Math.abs(cents)
  const whole = Math.floor(abs / 100)
  const frac = abs % 100
  if (currency === 'JMD') {
    const j = Math.round(abs / 100)
    return `${neg ? '−' : ''}J$${j.toLocaleString('en-US')}`
  }
  return `${neg ? '−' : ''}$${whole.toLocaleString('en-US')}${frac ? '.' + String(frac).padStart(2, '0') : ''}`
}

/** Show a USD amount in the person's currency, at the day's rate. */
export function formatIn(m: Money, show: Currency, rateMicro: number): string {
  return formatCents(convert(m.cents, m.currency, show, rateMicro), show)
}

/**
 * Display only: formats a dollar figure the older screens still hold as a
 * number. New code passes cents to formatCents/formatIn.
 */
export function formatMoney(usd: number, currency: Currency, rate = FALLBACK_USD_TO_JMD): string {
  const cents = Math.round(usd * 100)
  return currency === 'JMD'
    ? formatCents(convert(cents, 'USD', 'JMD', Math.round(rate * 1_000_000)), 'JMD')
    : formatCents(cents, 'USD')
}
