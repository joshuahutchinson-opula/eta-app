// Spec 1 · Refunds — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { buildPayoutBatch, markPayoutPaid, vendorBalance } from '@/lib/payouts'
import { refundPayment } from '@/lib/biz-pay'
import { payFromWallet } from '@/lib/wallet-pay'
import { ACC, accountCents, ledgerAddsUp } from '@/lib/ledger'
import { jmAt, jmParts } from '@/lib/jm-time'
import { makeUser, makeVendor, setWallet, uid } from '../helpers'

const DAY = 86_400_000
function mondayAfter(days: number, from = Date.now()): Date {
  let at = new Date(from + days * DAY)
  while (jmParts(at).weekday !== 1) at = new Date(at.getTime() + DAY)
  const p = jmParts(at)
  return jmAt(`${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`, '12:00')
}
const sell = (userId: string, vendorId: string, cents: number) => prisma.$transaction(tx => payFromWallet(tx, { userId, cents, vendorId, description: 'Sale' }))

describe("Spec 1 · Refunds", () => {
  it.todo("Full and partial refunds return the right money to the right place and take back the right points.")
  it.todo("A refund after points are spent leaves a negative balance and blocks redeeming until positive.")
  it.todo("A refund that takes lifetime points below a threshold lowers the tier and tells the customer.")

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
