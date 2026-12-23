// Spec 1 · Refunds — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { buildPayoutBatch, markPayoutPaid, vendorBalance } from '@/lib/payouts'
import { refundPayment } from '@/lib/biz-pay'
import { payFromWallet } from '@/lib/wallet-pay'
import { ACC, accountCents, ledgerAddsUp } from '@/lib/ledger'
import { jmAt, jmParts } from '@/lib/jm-time'
import { giveCredit } from '@/lib/wallet-pay'
import { pointsAddUp, pointsFromLedger } from '@/lib/points-ledger'
import { redeemReward, VoucherError } from '@/lib/vouchers'
import { makeUser, makeVendor, setWallet, uid } from '../helpers'

const DAY = 86_400_000
function mondayAfter(days: number, from = Date.now()): Date {
  let at = new Date(from + days * DAY)
  while (jmParts(at).weekday !== 1) at = new Date(at.getTime() + DAY)
  const p = jmParts(at)
  return jmAt(`${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`, '12:00')
}
const sell = (userId: string, vendorId: string, cents: number, tipCents = 0) => prisma.$transaction(tx => payFromWallet(tx, { userId, cents, tipCents, vendorId, description: 'Sale' }))
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } })
/** Three days pass for this payment's points. */
const mature = (transactionId: string) => prisma.pointsLedger.updateMany({ where: { transactionId }, data: { availableAt: new Date(Date.now() - DAY) } })

describe("Spec 1 · Refunds", () => {
  it("Full and partial refunds return the right money to the right place and take back the right points.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const u = await makeUser({ wallet: 200 })
    const v = await makeVendor()
    // $100 + $10 tip: 200 points, pending.
    const sale = await sell(u.id, v.id, 10000, 1000)
    expect((await pointsFromLedger(prisma, u.id)).pending).toBe(200)
    // Half the payment back ($55 of $110): half the points cancelled while still pending.
    await refundPayment({ transactionId: sale.id, amountCents: 5500, byUserId: admin.id, byAdmin: true })
    expect((await user(u.id)).walletBalance).toBeCloseTo(145, 10)
    expect(await pointsFromLedger(prisma, u.id)).toMatchObject({ pending: 100, lifetime: 100, available: 0 })
    // The rest, tip included: every cent back, every point gone.
    await refundPayment({ transactionId: sale.id, amountCents: 5500, byUserId: admin.id, byAdmin: true })
    expect((await user(u.id)).walletBalance).toBeCloseTo(200, 10)
    expect(await pointsFromLedger(prisma, u.id)).toMatchObject({ pending: 0, lifetime: 0, available: 0 })
    expect(await accountCents(prisma, ACC.vendor(v.id))).toBe(0)
    // Paid partly with ETA credit: the credit goes back to credit, the card part to the wallet.
    const c = await makeUser({ wallet: 50 })
    await prisma.$transaction(tx => giveCredit(tx, c.id, 1000, 'Sorry about the wait'))
    const before = (await user(c.id)).walletBalance
    const mixed = await sell(c.id, v.id, 3000)
    expect((await pointsFromLedger(prisma, c.id)).pending).toBe(40)
    await refundPayment({ transactionId: mixed.id, amountCents: 3000, byUserId: admin.id, byAdmin: true })
    const after = await user(c.id)
    expect(after.walletBalance).toBeCloseTo(before, 10)
    expect((await accountCents(prisma, ACC.wallet(c.id)))).toBe(5000)
    expect(after.creditCents).toBe(1000)
    expect((await pointsFromLedger(prisma, c.id)).pending).toBe(0)
    expect((await ledgerAddsUp()).ok).toBe(true)
    expect((await pointsAddUp()).ok).toBe(true)
  })

  it("A refund after points are spent leaves a negative balance and blocks redeeming until positive.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const u = await makeUser({ wallet: 300 })
    const v = await makeVendor()
    const sale = await sell(u.id, v.id, 10000)
    await mature(sale.id)
    const reward = await prisma.reward.create({ data: { id: `r-${uid()}`, name: 'Rum punch', description: 'One', cost: 150, icon: 'gift', validDays: 7, perPersonLimit: 'day', dailyCap: 50 } })
    await redeemReward(u.id, reward.id)
    expect((await user(u.id)).points).toBe(50)
    await refundPayment({ transactionId: sale.id, amountCents: 10000, byUserId: admin.id, byAdmin: true })
    expect((await user(u.id)).points).toBe(-150)
    const small = await prisma.reward.create({ data: { id: `r-${uid()}`, name: 'Sticker', description: 'One', cost: 50, icon: 'gift', validDays: 7, dailyCap: 50 } })
    await expect(redeemReward(u.id, small.id)).rejects.toMatchObject({ code: 'NOT_ENOUGH' })
    // New points fill the gap first: $100 earns 200, the balance is 50, redeeming works again.
    const next = await sell(u.id, v.id, 10000)
    await mature(next.id)
    const { syncPoints } = await import('@/lib/points-ledger')
    await syncPoints(prisma, u.id)
    expect((await user(u.id)).points).toBe(50)
    const ok = await redeemReward(u.id, small.id)
    expect(ok.points).toBe(0)
    expect((await pointsAddUp()).ok).toBe(true)
    void VoucherError
  })

  it("A refund that takes lifetime points below a threshold lowers the tier and tells the customer.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const u = await makeUser({ wallet: 400 })
    const v = await makeVendor()
    // $300 → 600 lifetime points: Explorer (500), straight away even though they're pending.
    const sale = await sell(u.id, v.id, 30000)
    const { getTierForPoints } = await import('@/lib/rewardTiers')
    expect(getTierForPoints((await user(u.id)).lifetimePoints).key).toBe('EXPLORER')
    await prisma.user.update({ where: { id: u.id }, data: { tierSeen: 'EXPLORER' } })
    // A $100 refund: 400 lifetime points, back to Visitor, and the customer is told why.
    await refundPayment({ transactionId: sale.id, amountCents: 10000, byUserId: admin.id, byAdmin: true })
    const after = await user(u.id)
    expect(after.lifetimePoints).toBe(400)
    expect(getTierForPoints(after.lifetimePoints).key).toBe('VISITOR')
    expect(after.tierSeen).toBe('VISITOR')
    const note = await prisma.notificationLog.findFirstOrThrow({ where: { userId: u.id, key: { startsWith: 'tier-down:' } } })
    expect(note.title).toBe('Your status is now Visitor')
    expect(note.body).toContain('refund')
    // Spending never lowers it.
    await mature(sale.id)
    const { syncPoints } = await import('@/lib/points-ledger')
    await syncPoints(prisma, u.id)
    const reward = await prisma.reward.create({ data: { id: `r-${uid()}`, name: 'Jerk plate', description: 'One', cost: 300, icon: 'gift', validDays: 7, dailyCap: 50 } })
    await redeemReward(u.id, reward.id)
    expect((await user(u.id)).lifetimePoints).toBe(400)
    expect(await prisma.notificationLog.count({ where: { userId: u.id, key: { startsWith: 'tier-down:' } } })).toBe(1)
  })

  it("The vendor's balance drops by the refunded share; a paid-out vendor's next payout is smaller.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const u = await makeUser()
    await setWallet(u.id, 1000)
    const v = await makeVendor()
    await prisma.vendor.update({ where: { id: v.id }, data: { bankAccountRef: `bank-${uid()}` } })
    const sale = await sell(u.id, v.id, 10000)
    expect((await vendorBalance(v.id)).totalCents).toBe(9500)
    const feesBefore = await accountCents(prisma, ACC.fees)
    // A $40 partial refund: the vendor gives back their $38 share, ETA its $2 fee.
    await refundPayment({ transactionId: sale.id, amountCents: 4000, byUserId: admin.id, byAdmin: true })
    expect((await vendorBalance(v.id)).totalCents).toBe(5700)
    expect(await accountCents(prisma, ACC.fees)).toBe(feesBefore - 200)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(940, 10)
    // Paid out.
    const first = mondayAfter(8)
    await buildPayoutBatch(first)
    const p1 = await prisma.payout.findFirstOrThrow({ where: { vendorId: v.id } })
    expect(p1.cents).toBe(5700)
    await markPayoutPaid(p1.id, 'NCB-1', admin.id)
    expect((await vendorBalance(v.id)).totalCents).toBe(0)
    // The rest refunded after the payout: the balance goes below zero...
    await refundPayment({ transactionId: sale.id, amountCents: 6000, byUserId: admin.id, byAdmin: true })
    expect((await vendorBalance(v.id)).totalCents).toBe(-5700)
    // ...and the next sales fill it first, so the next payout is smaller.
    await sell(u.id, v.id, 20000)
    const second = mondayAfter(8, first.getTime() + DAY)
    await buildPayoutBatch(second)
    const p2 = await prisma.payout.findFirstOrThrow({ where: { vendorId: v.id, status: 'PENDING' } })
    expect(p2.cents).toBe(19000 - 5700)
    // ETA earns nothing on the refunded sale; every line still adds up.
    expect((await ledgerAddsUp()).ok).toBe(true)
  })
})
