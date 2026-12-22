// lib/exchange-rate.ts — the day's USD→JMD rate, one FxRate row per Jamaica
// day. Fetched at most once a day from a free rates API (no key needed); if
// the fetch fails, the latest stored rate is used, and failing that
// FALLBACK_USD_TO_JMD (157). Override the source with EXCHANGE_RATE_URL
// (must return { rates: { JMD } }). Payments record the rateMicro they used.
import { prisma } from '@/lib/prisma'
import { FALLBACK_RATE_MICRO } from '@/lib/money'
import { jmDay } from '@/lib/jm-time'

const SOURCE = process.env.EXCHANGE_RATE_URL || 'https://open.er-api.com/v6/latest/USD'

export interface RateInfo {
  /** JMD per USD, for display. */
  rate: number
  /** JMD per USD × 1,000,000: use this for money. */
  rateMicro: number
  day: string | null
  fetchedAt: string | null
  source: string
}

let memo: RateInfo | null = null
let inflight: Promise<RateInfo> | null = null

async function fetchRate(): Promise<number | null> {
  if (process.env.NODE_ENV === 'test') return null
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const res = await fetch(SOURCE, { signal: controller.signal, cache: 'no-store' })
    if (!res.ok) return null
    const data = await res.json()
    const rate = Number(data?.rates?.JMD)
    // Sanity range: JMD has traded around 150–165 per USD; reject nonsense.
    return Number.isFinite(rate) && rate > 50 && rate < 500 ? rate : null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

const info = (r: { rateMicro: number; day: string; fetchedAt: Date; source: string }): RateInfo => ({
  rate: r.rateMicro / 1_000_000, rateMicro: r.rateMicro, day: r.day, fetchedAt: r.fetchedAt.toISOString(), source: r.source,
})

async function load(day: string): Promise<RateInfo> {
  const today = await prisma.fxRate.findUnique({ where: { base_quote_day: { base: 'USD', quote: 'JMD', day } } }).catch(() => null)
  if (today) return info(today)
  const fresh = await fetchRate()
  if (fresh !== null) {
    const rateMicro = Math.round(fresh * 1_000_000)
    const row = await prisma.fxRate.upsert({
      where: { base_quote_day: { base: 'USD', quote: 'JMD', day } },
      create: { base: 'USD', quote: 'JMD', day, rateMicro, source: SOURCE },
      update: {},
    }).catch(() => null)
    if (row) return info(row)
  }
  const latest = await prisma.fxRate.findFirst({ where: { base: 'USD', quote: 'JMD' }, orderBy: { day: 'desc' } }).catch(() => null)
  if (latest) return info(latest)
  return { rate: FALLBACK_RATE_MICRO / 1_000_000, rateMicro: FALLBACK_RATE_MICRO, day: null, fetchedAt: null, source: 'fallback' }
}

/** The day's rate (cached in memory for the day). */
export async function getUsdToJmd(): Promise<RateInfo> {
  const day = jmDay()
  if (memo && memo.day === day) return memo
  if (!inflight) inflight = load(day).then(r => { memo = r; return r }).finally(() => { inflight = null })
  return inflight
}

/** Set a day's rate by hand (admin, tests). */
export async function setRate(day: string, rateMicro: number, source = 'manual'): Promise<void> {
  await prisma.fxRate.upsert({
    where: { base_quote_day: { base: 'USD', quote: 'JMD', day } },
    create: { base: 'USD', quote: 'JMD', day, rateMicro, source },
    update: { rateMicro, source, fetchedAt: new Date() },
  })
  memo = null
}
