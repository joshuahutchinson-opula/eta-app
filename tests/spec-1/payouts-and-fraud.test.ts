// Spec 1 · Payouts and fraud — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as adminAct } from '@/app/api/biz/admin/actions/route'
import { buildPayoutBatch, reconcileDay, vendorBalance } from '@/lib/payouts'
import { payFromWallet } from '@/lib/wallet-pay'
import { confirmTopUp, startTopUp } from '@/lib/wallet'
import { setTestReport, testConfirmation, wipay } from '@/lib/wipay'
import { jmAt, jmParts } from '@/lib/jm-time'
import { call, makeUser, makeVendor, reason, setWallet, signIn, uid } from '../helpers'

const DAY = 86_400_000
/** The first Monday (Jamaica) at least `days` from now, at noon. */
function mondayAfter(days: number): Date {
  let at = new Date(Date.now() + days * DAY)
  while (jmParts(at).weekday !== 1) at = new Date(at.getTime() + DAY)
  const p = jmParts(at)
  return jmAt(`${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`, '12:00')
}
const sell = (userId: string, vendorId: string, cents: number, tipCents = 0) => prisma.$transaction(tx => payFromWallet(tx, { userId, cents, tipCents, vendorId, description: 'Sale' }))
const withBank = (vendorId: string) => prisma.vendor.update({ where: { id: vendorId }, data: { bankAccountRef: `bank-${uid()}`, bankName: 'NCB', bankAccountLast4: '1234' } })

describe("Spec 1 · Payouts and fraud", () => {
  it("Sales stay held 7 days, then become available; the Monday batch includes every vendor with J$2,000 or more available.", async () => {
    const u = await makeUser()
    await setWallet(u.id, 500)
    const a = await makeVendor()
    const small = await makeVendor()
    const noBank = await makeVendor()
    await withBank(a.id)
    await withBank(small.id)
    await sell(u.id, a.id, 5000, 500)
    await sell(u.id, small.id, 1000) // $9.50 share: under J$2,000
    await sell(u.id, noBank.id, 5000)
    // Held for 7 days.
    expect(await vendorBalance(a.id)).toEqual({ totalCents: 5250, heldCents: 5250, availableCents: 0 })
    expect((await vendorBalance(a.id, new Date(Date.now() + 6 * DAY))).availableCents).toBe(0)
    expect((await vendorBalance(a.id, new Date(Date.now() + 7 * DAY + 60_000))).availableCents).toBe(5250)
    // Not on other days.
    const monday = mondayAfter(8)
    const tuesday = new Date(monday.getTime() + DAY)
    expect((await buildPayoutBatch(tuesday)).payouts).toHaveLength(0)
    // The Monday batch.
    const batch = await buildPayoutBatch(monday)
    const mine = batch.payouts.filter(p => [a.id, small.id, noBank.id].includes(p.vendorId))
    expect(mine).toEqual([{ vendorId: a.id, cents: 5250 }])
    // A vendor without bank details still has their balance, waiting.
    expect((await vendorBalance(noBank.id, monday)).availableCents).toBe(4750)
    // Running it again the same day adds nothing.
    expect((await buildPayoutBatch(monday)).payouts.filter(p => p.vendorId === a.id)).toHaveLength(0)
  })

  it("Marking a payout paid moves the balance to zero and produces the statement.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const u = await makeUser()
    await setWallet(u.id, 500)
    const v = await makeVendor()
    await withBank(v.id)
    const sale = await sell(u.id, v.id, 10000, 1000)
    await sell(u.id, v.id, 4000)
    // A $20 refund on the first sale.
    const { refundPayment } = await import('@/lib/biz-pay')
    await refundPayment({ transactionId: sale.id, amountCents: 2000, byUserId: admin.id, byAdmin: true })
    const monday = mondayAfter(8)
    await buildPayoutBatch(monday)
    const payout = await prisma.payout.findFirstOrThrow({ where: { vendorId: v.id } })
    // Shares $95 + $38, tip $10, less the refunded share ($17.27) and tip ($1.82); ETA returns its own $0.91 fee.
    expect(payout.cents).toBe(9500 + 3800 + 1000 - 1727 - 182)
    const done = await call(adminAct, { token: await signIn(admin), headers: reason('Sent from the NCB business account'), body: { action: 'mark_payout_paid', targetId: payout.id, reason: 'Sent from the NCB business account', data: { reference: 'NCB-778812' } } })
    expect(done.status).toBe(200)
    expect((await vendorBalance(v.id)).totalCents).toBe(0)
    const paid = await prisma.payout.findUniqueOrThrow({ where: { id: payout.id } })
    expect(paid.status).toBe('PAID')
    // Sales, tips, fees, refunds, the payout and its reference; they add up.
    expect(paid.statement).toMatchObject({ salesCents: 14000, tipsCents: 1000, feesCents: 700, refundsCents: 1909, payoutCents: 12391, reference: 'NCB-778812' })
    const st = paid.statement as { salesCents: number; tipsCents: number; feesCents: number; refundsCents: number; payoutCents: number }
    expect(st.salesCents + st.tipsCents - st.feesCents - st.refundsCents).toBe(st.payoutCents)
  })

  it.todo("Each fraud signal in the table pauses redeeming, and clearing it lifts the pause.")

  it("Daily reconciliation: ETA's records match WiPay's report to the cent, or an admin is alerted.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const day = '2026-03-04'
    const at = jmAt(day, '10:00')
    const u = await makeUser()
    let total = 0
    for (const cents of [10000, 2550, 50000]) {
      const t = await startTopUp(u.id, { amountCents: cents, requestKey: `r-${uid()}` }, at)
      const tu = await prisma.topUp.findUniqueOrThrow({ where: { id: t.topUpId } })
      await confirmTopUp(wipay().readConfirmation(testConfirmation({ topUpId: tu.id, wipayRef: `wp-${uid()}`, status: 'success', totalCents: tu.amountCents + tu.feeCents, threeDS: 'Y' }))!, at)
      total += cents
    }
    // WiPay's report agrees to the cent.
    setTestReport(day, { topUpCents: total, refundCents: 0 })
    const ok = await reconcileDay(day)
    expect(ok).toMatchObject({ ok: true, ourCents: total, wipayCents: total })
    // A cent off: not ok, and the admins are told.
    setTestReport(day, { topUpCents: total - 1, refundCents: 0 })
    const off = await reconcileDay(day)
    expect(off.ok).toBe(false)
    expect(await prisma.notificationLog.count({ where: { userId: admin.id, title: { contains: day } } })).toBe(1)
    setTestReport(day, null)
  })
})
