// Spec 1 · Points — acceptance tests, named exactly as the checklist.
import { afterEach, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { giveCredit, payFromWallet } from '@/lib/wallet-pay'
import { pointsAddUp, pointsFromLedger, spend, SpendError, type BoostPlan } from '@/lib/points-ledger'
import { makeUser, makeVendor, setWallet } from '../helpers'

const DAY = 86_400_000
const pay = (userId: string, vendorId: string, cents: number, o: { tipCents?: number; boosts?: BoostPlan } = {}) =>
  prisma.$transaction(tx => payFromWallet(tx, { userId, cents, tipCents: o.tipCents ?? 0, vendorId, description: 'Sale', boosts: o.boosts }))
const boost = (kinds: Array<'boost_quiet_hour' | 'boost_rainy_day' | 'birthday'>): BoostPlan => ({
  lines: kinds.filter(k => k !== 'birthday').map(k => ({ reason: k as 'boost_quiet_hour' | 'boost_rainy_day', multiplier: 2, boostId: `b-${k}` })),
  birthday: kinds.includes('birthday'),
})

describe("Spec 1 · Points", () => {
  afterEach(async () => {
    expect((await pointsAddUp()).ok).toBe(true)
  })

  it("$30.75 + $5 tip earns 61 pending points; nothing for the tip, cash or promo credit.", async () => {
    const u = await makeUser({ wallet: 100 })
    const v = await makeVendor()
    const t = await pay(u.id, v.id, 3075, { tipCents: 500 })
    const s = await pointsFromLedger(prisma, u.id)
    expect(s).toMatchObject({ available: 0, pending: 61, lifetime: 61 })
    const lines = await prisma.pointsLedger.findMany({ where: { userId: u.id } })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ points: 61, kind: 'earn', reason: 'payment', transactionId: t.id })
    // Promo credit is spent first and earns nothing: $20 with $10 of credit earns 20, not 40.
    await prisma.$transaction(tx => giveCredit(tx, u.id, 1000, 'Sorry about the wait'))
    await pay(u.id, v.id, 2000)
    expect((await pointsFromLedger(prisma, u.id)).pending).toBe(61 + 20)
    // A top-up earns nothing; cash paid at the counter never reaches ETA, so nothing either.
    await setWallet(u.id, 500)
    expect((await pointsFromLedger(prisma, u.id)).pending).toBe(81)
  })

  it("Pending points become available after 3 days and can't be spent before.", async () => {
    const u = await makeUser({ wallet: 100 })
    const v = await makeVendor()
    await pay(u.id, v.id, 5000)
    const now = Date.now()
    const at = (ms: number) => new Date(now + ms)
    expect((await pointsFromLedger(prisma, u.id, at(0))).available).toBe(0)
    expect((await pointsFromLedger(prisma, u.id, at(3 * DAY - 60_000))).available).toBe(0)
    expect((await pointsFromLedger(prisma, u.id, at(3 * DAY + 60_000)))).toMatchObject({ available: 100, pending: 0 })
    // Spending pending points is refused.
    await expect(prisma.$transaction(tx => spend(tx, { userId: u.id, reason: 'redeem', points: 50, sourceId: 'early', now: at(DAY) }))).rejects.toBeInstanceOf(SpendError)
    // Three days on (the earn's clock moved back 3 days), they're spendable.
    await prisma.pointsLedger.updateMany({ where: { userId: u.id }, data: { availableAt: new Date(now - 60_000) } })
    await prisma.$transaction(tx => spend(tx, { userId: u.id, reason: 'redeem', points: 50, sourceId: 'later' }))
    expect((await pointsFromLedger(prisma, u.id)).available).toBe(50)
    // Lifetime counted the earn straight away; spending doesn't lower it.
    expect((await pointsFromLedger(prisma, u.id)).lifetime).toBe(100)
  })

  it("Quiet hours, rainy day and birthday each give 2×; two at once still give 2×.", async () => {
    const u = await makeUser({ wallet: 200 })
    const v = await makeVendor()
    const earned = async (plan: BoostPlan) => {
      const t = await pay(u.id, v.id, 1000, { boosts: plan })
      return (await prisma.pointsLedger.aggregate({ where: { transactionId: t.id }, _sum: { points: true } }))._sum.points
    }
    expect(await earned(boost([]))).toBe(20)
    expect(await earned(boost(['boost_quiet_hour']))).toBe(40)
    expect(await earned(boost(['boost_rainy_day']))).toBe(40)
    expect(await earned(boost(['birthday']))).toBe(40)
    expect(await earned(boost(['boost_quiet_hour', 'birthday']))).toBe(40)
    expect(await earned(boost(['boost_quiet_hour', 'boost_rainy_day', 'birthday']))).toBe(40)
  })

  it("Per-payment (2,000) and daily (5,000) limits hold and flag the account.", async () => {
    const u = await makeUser({ wallet: 8000 })
    const v = await makeVendor()
    const pts = async (cents: number) => {
      const t = await pay(u.id, v.id, cents)
      return (await prisma.pointsLedger.aggregate({ where: { transactionId: t.id }, _sum: { points: true } }))._sum.points ?? 0
    }
    expect(await pts(100000)).toBe(2000) // $1,000 → 2,000: at the limit, not flagged
    expect(await prisma.fraudAlert.count({ where: { userId: u.id } })).toBe(0)
    expect(await pts(150000)).toBe(2000) // $1,500 → 3,000 wanted, 2,000 added
    expect(await prisma.fraudAlert.count({ where: { userId: u.id, kind: 'points_limit' } })).toBe(1)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).redeemPausedAt).not.toBeNull()
    expect(await pts(150000)).toBe(1000) // the day's 5,000 reached
    expect(await pts(10000)).toBe(0)
    expect((await pointsFromLedger(prisma, u.id)).pending).toBe(5000)
  })

  it("Points balance always equals the sum of the ledger, for every account, after every test.", async () => {
    // Checked after every test in this file (afterEach) and here across a mix of earns, spends and refunds.
    const u = await makeUser({ wallet: 300 })
    const v = await makeVendor()
    const t = await pay(u.id, v.id, 10000)
    await prisma.pointsLedger.updateMany({ where: { transactionId: t.id }, data: { availableAt: new Date(Date.now() - DAY) } })
    await prisma.$transaction(tx => spend(tx, { userId: u.id, reason: 'redeem', points: 150, sourceId: 'mix' }))
    const { refundPayment } = await import('@/lib/biz-pay')
    const admin = await makeUser({ role: 'ADMIN' })
    await refundPayment({ transactionId: t.id, amountCents: 5000, byUserId: admin.id, byAdmin: true })
    const users = await prisma.user.findMany({ select: { id: true, points: true, lifetimePoints: true } })
    for (const x of users) {
      const sum = await prisma.pointsLedger.aggregate({ where: { userId: x.id, kind: { not: 'opening_lifetime' }, OR: [{ availableAt: null }, { availableAt: { lte: new Date() } }] }, _sum: { points: true } })
      expect(x.points).toBe(sum._sum.points ?? 0)
    }
    const me = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(me.points).toBe(200 - 150 - 100)
    expect(me.lifetimePoints).toBe(100)
  })
})
