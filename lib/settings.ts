// lib/settings.ts — every number the specs call a "setting", stored as JSON
// rows in the Setting table (one row per group) and read through typed
// getters. Code never hard-codes these: it calls e.g. `(await settings('wallet')).maxBalanceCents`.
//
// Money is whole cents. Durations are named with their unit (Hours, Days,
// Minutes). Times of day are "HH:MM" Jamaica time.
//
// Rows are seeded from DEFAULTS by seedSettings() (migrations' deploy step
// and the test setup run it). A stored row is merged over its defaults, so a
// new field added here works before anyone edits the row.
import { prisma } from '@/lib/prisma'

export const DEFAULTS = {
  fees: {
    etaFeeBps: 500, // 5%
    transportFeeBps: 0,
    tipFeeBps: 0, // tips go 100% to the vendor
    // WiPay's card fee on top-ups is paid by the customer for now, shown as one
    // small "Card processing" line on the confirm screen.
    topUpFeePaidBy: 'customer' as 'customer' | 'eta',
    topUpFeeLabel: 'Card processing',
    // WIPAY: confirm the Jamaica rate. ~3.75% on a $100 top-up per Spec 1.
    topUpFeeBps: 375,
    topUpFeeFixedCents: 0,
  },
  wallet: {
    currency: 'USD' as const,
    minTopUpCents: 1000,
    quickTopUpCents: [10000, 25000, 50000],
    maxBalanceCents: 200000,
    maxTopUpsPerDayCents: 200000,
    leftoverRefundAt: '23:59', // Jamaica time on the trip's last day
    require3ds: true,
    minPaymentCents: 100,
    maxPaymentCents: 100000,
    tipPercents: [0, 10, 15, 20],
    qrRotateSeconds: 30,
    qrValidSeconds: 60,
    // Refunds to a new card are held this long after an email or phone change (Spec 6).
    newCardRefundHoldHours: 24,
  },
  points: {
    perUsd: 2,
    pendingDays: 3,
    expireAfterInactiveMonths: 12,
    valueUsdCents: 2, // one point is worth 2 US cents
    maxPerPayment: 2000,
    maxPerDay: 5000,
    minRewardCost: 50,
    minGiveBack: 10,
    tiers: [
      { key: 'VISITOR', name: 'Visitor', lifetime: 0 },
      { key: 'EXPLORER', name: 'Explorer', lifetime: 500 },
      { key: 'INSIDER', name: 'Insider', lifetime: 2000 },
      { key: 'YAADIE', name: 'Yaadie', lifetime: 6000 },
    ],
    boostMultiplier: 2,
    quietHoursMaxPerDay: 4,
    rainyDayWithinHours: 3,
    birthdayMinTier: 'EXPLORER',
  },
  payouts: {
    holdDays: 7,
    payoutWeekday: 1, // Monday (0 = Sunday)
    minimumJmdCents: 200000, // J$2,000
  },
  referrals: {
    friendBonus: 200,
    inviterBonus: 300,
    qualifySpendCents: 1000,
    qualifyWithinDays: 90,
    maxPerInviterPerYear: 25,
    lateCodeWithinDays: 7,
    linkRememberedDays: 30,
    reviewIfMoreThanPerWeek: 5,
    expiryWarningDays: 7,
  },
  bookings: {
    vendorReplyHours: 2,
    vendorReplyMinBeforeStartHours: 1,
    // Split with crew (Spec 4): shares due within 2 hours, or 1 hour before the start if sooner.
    splitShareHours: 2,
    splitShareMinBeforeStartHours: 1,
    // Splitting at the table: after this, the person who started pays what's left.
    tableSplitMinutes: 20,
    vendorReplyReminderMinutes: 30,
    minAheadHours: 2,
    // How far ahead is set per vendor (Vendor.bookAheadDays); null = no limit.
    defaultCancellationRule: 'STANDARD' as 'FLEXIBLE' | 'STANDARD' | 'STRICT',
    depositAfterNoShows: 2,
    noShowWindowDays: 90,
    pauseAfterVendorCancellations: 5,
    vendorCancellationWindowDays: 30,
    topUpAfterAcceptHours: 1,
    lateNoShowAfterMinutes: 30,
    problemReportDays: 7,
    reminderBeforeHours: [24, 2],
    defaultPartyMax: 8,
    // After depositAfterNoShows no-shows: free tables need this deposit per
    // person, and pay-at-the-place experiences this share of the price.
    noShowDepositCentsPerPerson: 1000,
    noShowDepositBps: 2500,
  },
  trips: {
    crewMax: 20,
    splitShareDueHours: 2,
    splitShareMinBeforeStartHours: 1,
    tableSplitCoverMinutes: 20,
    stillHereAt: '18:00',
    maxDays: 30,
    maxMonthsAhead: 6,
  },
  tickets: {
    holdMinutes: 10,
    perAccountPerEvent: 1,
    bigChangeRefundDays: 7,
    liveQrShownHoursBefore: 24,
    defaultQrMode: 'FIXED' as 'FIXED' | 'LIVE',
    suggestLiveOverTickets: 500,
    earlyPromoterPayoutMaxBps: 5000, // 50%
    waitlistOfferMinutes: 15,
    transferUntilHoursBefore: 2,
    liveQrRotateSeconds: 30,
    liveQrValidSeconds: 60,
  },
  accounts: {
    sessionDays: 90,
    closedWipeDays: 30,
    idPromptSnoozeDays: 30,
    emailCodeMinutes: 10,
    emailCodeMaxTries: 5,
    emailCodeLockMinutes: 15,
    smsWhatsappFallbackSeconds: 30,
    maxSignedInPhones: 10,
    dataExportHours: 48,
  },
  business: {
    approvalDays: 7,
    vendorRefundDays: 30,
    secondAdminRefundOverUsdCents: 50000, // US$500
    bankChangePayoutHoldDays: 3,
    negativeBalanceContactDays: 30,
    removedPayoutAfterDays: 30,
    queueTargets: {
      APPLICATION: { days: 7 },
      CONTENT: { workingDays: 1 },
      BOOKING_PAYMENT: { sameDay: true },
      FRAUD: { sameDay: true },
      REFERRAL: { workingDays: 2 },
      REPORT: { workingDays: 1 },
    },
  },
}

export type SettingsKey = keyof typeof DEFAULTS
export type Settings<K extends SettingsKey> = (typeof DEFAULTS)[K]

const TTL_MS = 30_000
const cache = new Map<SettingsKey, { at: number; value: unknown }>()

function merge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== 'object' || Array.isArray(over) || Array.isArray(base) || typeof base !== 'object') {
    return (over === undefined ? base : over) as T
  }
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) }
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) out[k] = merge((base as Record<string, unknown>)[k], v)
  return out as T
}

/** One settings group, stored row merged over defaults; cached for 30 s. */
export async function settings<K extends SettingsKey>(key: K): Promise<Settings<K>> {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value as Settings<K>
  const row = await prisma.setting.findUnique({ where: { key: key as string } }).catch(() => null)
  const value = merge(DEFAULTS[key], row?.value)
  cache.set(key, { at: Date.now(), value })
  return value
}

/** Change a group (admin). Logged with who changed it. */
export async function updateSettings<K extends SettingsKey>(key: K, patch: Partial<Settings<K>>, updatedBy: string): Promise<Settings<K>> {
  const current = await settings(key)
  const value = merge(current, patch)
  await prisma.setting.upsert({
    where: { key },
    create: { key, value: value as object, updatedBy },
    update: { value: value as object, updatedBy },
  })
  cache.delete(key)
  return value
}

/** Writes any group that has no row yet. Never overwrites an edited row. */
export async function seedSettings(): Promise<void> {
  for (const key of Object.keys(DEFAULTS) as SettingsKey[]) {
    await prisma.setting.upsert({
      where: { key },
      create: { key, value: DEFAULTS[key] as object, updatedBy: 'seed' },
      update: {},
    })
  }
  cache.clear()
}

export function clearSettingsCache(): void {
  cache.clear()
}

/** Fee in basis points for a vendor category (transport is 0%). */
export async function feeBpsFor(category: string | null | undefined): Promise<number> {
  const f = await settings('fees')
  return category === 'TRANSPORT' || category === 'RIDE' ? f.transportFeeBps : f.etaFeeBps
}
