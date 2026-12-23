// Spec 1 · Spending points — acceptance tests, named exactly as the checklist.
import { afterEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { cancelVoucher, confirmVoucher, expireVouchers, redeemReward, VoucherError } from '@/lib/vouchers'
import { donate } from '@/lib/causes'
import { flagAccount, pointsAddUp, syncPoints } from '@/lib/points-ledger'
import { clearAccount } from '@/lib/fraud'
import { POST as cancelRoute } from '@/app/api/rewards/redemptions/[code]/cancel/route'
import { call, makeUser, makeVendor, signIn, uid } from '../helpers'

const DAY = 86_400_000

/** Available points, the way a customer gets them (a matured earn line). */
async function givePoints(userId: string, points: number, o: { lifetime?: boolean } = {}) {
  await prisma.pointsLedger.create({ data: { userId, points, kind: o.lifetime ? 'earn' : 'adjust', reason: o.lifetime ? 'payment' : 'test', sourceId: `p-${uid()}`, availableAt: new Date(Date.now() - DAY) } })
  await syncPoints(prisma, userId)
}

async function makeReward(o: { cost?: number; dailyCap?: number; monthlyBudget?: number; minTier?: string; perPersonLimit?: string; validDays?: number; vendorIds?: string[] } = {}) {
  return prisma.reward.create({
    data: {
      id: `r-${uid()}`, name: 'Free coconut water', description: 'One coconut water', cost: o.cost ?? 100, icon: 'gift', validDays: o.validDays ?? 7,
      dailyCap: o.dailyCap ?? 20, monthlyBudget: o.monthlyBudget ?? 300, minTier: o.minTier ?? null, perPersonLimit: o.perPersonLimit ?? 'day',
      vendors: o.vendorIds ? { create: o.vendorIds.map(vendorId => ({ vendorId })) } : undefined,
    },
  })
}

const codeOf = (p: Promise<unknown>) => p.then(() => 'OK', (e: unknown) => (e instanceof VoucherError ? e.code ?? e.message : String(e)))

describe("Spec 1 · Spending points", () => {
  afterEach(async () => {
    expect((await pointsAddUp()).ok).toBe(true)
  })

  it("Redeem checks points, tier, per-person limit, daily cap, monthly budget and pause, and 10 simultaneous taps give at most what the limits allow.", async () => {
    const u = await makeUser()
    const r = await makeReward({ cost: 100 })
    // Points.
    await givePoints(u.id, 99)
    expect(await codeOf(redeemReward(u.id, r.id))).toBe('NOT_ENOUGH')
    await givePoints(u.id, 1)
    // Tier: Explorer only, and this customer's lifetime is 0.
    const explorerOnly = await makeReward({ cost: 50, minTier: 'EXPLORER' })
    expect(await codeOf(redeemReward(u.id, explorerOnly.id))).toBe('TIER_REQUIRED')
    // Pause.
    await flagAccount(prisma, u.id, 'chargeback', {})
    expect(await codeOf(redeemReward(u.id, r.id))).toBe('PAUSED')
    await clearAccount(u.id)
    // Per person: once a day.
    expect(await codeOf(redeemReward(u.id, r.id))).toBe('OK')
    await givePoints(u.id, 100)
    expect(await codeOf(redeemReward(u.id, r.id))).toBe('LIMIT_DAY')
    // Monthly budget.
    const budget = await makeReward({ cost: 10, monthlyBudget: 1 })
    const a = await makeUser(); await givePoints(a.id, 10)
    const b = await makeUser(); await givePoints(b.id, 10)
    expect(await codeOf(redeemReward(a.id, budget.id))).toBe('OK')
    expect(await codeOf(redeemReward(b.id, budget.id))).toBe('CAP_MONTH')
    // Daily cap of 3, 10 people tapping at once: exactly 3 vouchers, 3 sets of points taken.
    const capped = await makeReward({ cost: 10, dailyCap: 3 })
    const people = await Promise.all(Array.from({ length: 10 }, () => makeUser()))
    for (const p of people) await givePoints(p.id, 10)
    const results = await Promise.all(people.map(p => codeOf(redeemReward(p.id, capped.id))))
    expect(results.filter(x => x === 'OK')).toHaveLength(3)
    expect(results.filter(x => x === 'CAP_DAY')).toHaveLength(7)
    expect(await prisma.redemption.count({ where: { rewardId: capped.id } })).toBe(3)
    expect(await prisma.pointsLedger.count({ where: { userId: { in: people.map(p => p.id) }, kind: 'spend' } })).toBe(3)
    // One person tapping 10 times at once: one voucher.
    const solo = await makeUser(); await givePoints(solo.id, 1000)
    const mine = await Promise.all(Array.from({ length: 10 }, () => codeOf(redeemReward(solo.id, r.id))))
    expect(mine.filter(x => x === 'OK')).toHaveLength(1)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: solo.id } })).points).toBe(900)
  })

  it("A voucher works once, only at its vendor, only before it expires.", async () => {
    const staff = await makeUser()
    const v1 = await makeVendor()
    const v2 = await makeVendor()
    const r = await makeReward({ cost: 50, vendorIds: [v1.id], validDays: 2 })
    const u = await makeUser()
    await givePoints(u.id, 200)
    const { redemption } = await redeemReward(u.id, r.id)
    expect(await codeOf(confirmVoucher({ vendorId: v2.id, scanned: redemption.code, confirmedById: staff.id }))).toBe('WRONG_VENDOR')
    expect(await codeOf(confirmVoucher({ vendorId: v1.id, scanned: redemption.code, confirmedById: staff.id }))).toBe('OK')
    expect(await codeOf(confirmVoucher({ vendorId: v1.id, scanned: redemption.code, confirmedById: staff.id }))).toBe('USED')
    // Another one, scanned after it expired.
    const u2 = await makeUser()
    await givePoints(u2.id, 200)
    const second = (await redeemReward(u2.id, r.id)).redemption
    expect(await codeOf(confirmVoucher({ vendorId: v1.id, scanned: second.code, confirmedById: staff.id, now: new Date(Date.now() + 3 * DAY) }))).toBe('EXPIRED')
    expect((await prisma.redemption.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('ACTIVE')
  })

  it("Cancelling or expiry gives the points back exactly once.", async () => {
    const r = await makeReward({ cost: 80, validDays: 1 })
    const u = await makeUser()
    await givePoints(u.id, 100)
    const token = await signIn(u)
    const { redemption } = await redeemReward(u.id, r.id)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).points).toBe(20)
    // Cancelling: points straight back; tapping again (twice at once) gives nothing more.
    const first = await call(cancelRoute, { token, params: { code: redemption.code } })
    expect(first.status).toBe(200)
    expect(first.json.pointsBack).toBe(80)
    const again = await Promise.all([call(cancelRoute, { token, params: { code: redemption.code } }), cancelVoucher(u.id, redemption.code).catch(e => e)])
    expect(again[0].status).toBe(409)
    expect(again[1]).toBeInstanceOf(VoucherError)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).points).toBe(100)
    // A cancelled voucher no longer works at the counter.
    expect(await codeOf(confirmVoucher({ vendorId: (await makeVendor()).id, scanned: redemption.code, confirmedById: u.id }))).toBe('CANCELLED')
    // Expiry: the next day's job gives the points back once, with a notice.
    const u2 = await makeUser()
    await givePoints(u2.id, 100)
    const second = (await redeemReward(u2.id, r.id)).redemption
    const later = new Date(Date.now() + 2 * DAY)
    expect(await expireVouchers(later)).toBeGreaterThanOrEqual(1)
    await expireVouchers(later)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u2.id } })).points).toBe(100)
    expect(await prisma.pointsLedger.count({ where: { userId: u2.id, kind: 'return', sourceId: second.id } })).toBe(1)
    expect(await prisma.notificationLog.count({ where: { userId: u2.id, key: `voucher:${second.id}:expired` } })).toBe(1)
    expect((await prisma.redemption.findUniqueOrThrow({ where: { id: second.id } })).status).toBe('EXPIRED')
  })

  it("Give Back takes exactly the amount chosen (10 or more, never more than available).", async () => {
    const cause = await prisma.cause.create({ data: { city: 'NEGRIL', title: 'Rebuild Negril', body: 'After Hurricane Melissa', goalPoints: 100000, unitPoints: 500, unitLabel: 'roofing supplies' } })
    const u = await makeUser()
    await givePoints(u.id, 60)
    // Pending points can't be given either.
    await prisma.pointsLedger.create({ data: { userId: u.id, points: 500, kind: 'earn', reason: 'payment', sourceId: `p-${uid()}`, availableAt: new Date(Date.now() + DAY) } })
    await syncPoints(prisma, u.id)
    await expect(donate(u.id, cause.id, 9)).rejects.toThrow('Give at least 10 points')
    await expect(donate(u.id, cause.id, 61)).rejects.toThrow('enough points')
    const out = await donate(u.id, cause.id, 37)
    expect(out.points).toBe(23)
    expect(await prisma.pointsLedger.findFirstOrThrow({ where: { userId: u.id, kind: 'donate' } })).toMatchObject({ points: -37 })
    expect((await prisma.cause.findUniqueOrThrow({ where: { id: cause.id } })).raisedPoints).toBe(37)
    // Paused accounts can't give.
    await flagAccount(prisma, u.id, 'chargeback', {})
    await expect(donate(u.id, cause.id, 10)).rejects.toThrow('paused')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).points).toBe(23)
  })
})
