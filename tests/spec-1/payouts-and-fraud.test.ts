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
const flagAccountForTest = async (userId: string) => (await import('@/lib/points-ledger')).flagAccount(prisma, userId, 'chargeback', {})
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

  it("Each fraud signal in the table pauses redeeming, and clearing it lifts the pause.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const adminToken = await signIn(admin)
    const { paymentSignals } = await import('@/lib/fraud')
    const { chargeback } = await import('@/lib/wallet')
    const { spend, SpendError, syncPoints } = await import('@/lib/points-ledger')
    const paused = async (userId: string) => (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).redeemPausedAt !== null
    const canRedeem = async (userId: string) => {
      await prisma.pointsLedger.create({ data: { userId, points: 50, kind: 'adjust', reason: 'test', sourceId: `p-${uid()}` } })
      await syncPoints(prisma, userId)
      return prisma.$transaction(tx => spend(tx, { userId, reason: 'redeem', points: 10, sourceId: `s-${uid()}` })).then(() => true, e => { if (e instanceof SpendError && e.code === 'PAUSED') return false; throw e })
    }
    const clear = async (userId: string) => {
      const r = await call(adminAct, { token: adminToken, headers: reason('Checked the cards with the customer'), body: { action: 'unpause_account', targetId: userId, reason: 'Checked the cards with the customer' } })
      expect(r.status).toBe(200)
    }
    const signals: Record<string, string> = {}

    // 1. More than 5 payments in an hour on a new account.
    const burst = await makeUser({ wallet: 100 })
    const v = await makeVendor()
    for (let i = 0; i < 6; i++) await sell(burst.id, v.id, 150 + i)
    signals.burst = (await paymentSignals(burst.id, v.id)).join()
    // ...or $1,500 in a day.
    const big = await makeUser({ wallet: 2000 })
    await sell(big.id, (await makeVendor()).id, 150000)
    signals.big = (await paymentSignals(big.id, null)).join()
    // An account older than 14 days isn't flagged for the same.
    const old = await makeUser({ wallet: 2000 })
    await prisma.user.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 30 * DAY) } })
    await sell(old.id, v.id, 150000)
    expect(await paymentSignals(old.id, null)).toEqual([])

    // 2. The same customer paying the same vendor round amounts again and again.
    const round = await makeUser({ wallet: 200 })
    const rv = await makeVendor()
    for (let i = 0; i < 4; i++) await sell(round.id, rv.id, 2000)
    signals.round = (await paymentSignals(round.id, rv.id)).join()
    const alert = await prisma.fraudAlert.findFirstOrThrow({ where: { userId: round.id, kind: 'round_amounts' } })
    expect(alert.detail).toMatchObject({ vendorId: rv.id })

    // 3. A top-up card declined three times in a row: top-ups pause for 24 hours.
    const declined = await makeUser()
    for (let i = 0; i < 3; i++) {
      const t = await startTopUp(declined.id, { amountCents: 5000, requestKey: `d-${uid()}` })
      const tu = await prisma.topUp.findUniqueOrThrow({ where: { id: t.topUpId } })
      await confirmTopUp(wipay().readConfirmation(testConfirmation({ topUpId: tu.id, wipayRef: `wp-${uid()}`, status: 'failed', totalCents: tu.amountCents + tu.feeCents, threeDS: 'Y' }))!)
    }
    const d = await prisma.user.findUniqueOrThrow({ where: { id: declined.id } })
    expect(d.topUpsPausedUntil!.getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000)

    // 4. A chargeback.
    const cb = await makeUser({ wallet: 100 })
    const top = await prisma.topUp.findFirstOrThrow({ where: { userId: cb.id } })
    await chargeback(top.id)

    // 5. More points than the daily limit.
    const many = await makeUser({ wallet: 3000 })
    await sell(many.id, (await makeVendor()).id, 150000)

    expect(signals).toEqual({ burst: 'new_account_burst', big: 'new_account_burst', round: 'round_amounts' })
    for (const [u, kind] of [[burst, 'new_account_burst'], [big, 'new_account_burst'], [round, 'round_amounts'], [declined, 'card_declines'], [cb, 'chargeback'], [many, 'points_limit']] as const) {
      expect(await prisma.fraudAlert.count({ where: { userId: u.id, kind, resolvedAt: null } })).toBe(1)
      expect(await paused(u.id)).toBe(true)
      // A paused account can still pay (and earn), but can't redeem or give.
      expect(await canRedeem(u.id)).toBe(false)
      await clear(u.id)
      expect(await paused(u.id)).toBe(false)
      expect(await prisma.fraudAlert.count({ where: { userId: u.id, resolvedAt: null } })).toBe(0)
      expect(await canRedeem(u.id)).toBe(true)
    }
    // Paying while paused works.
    await flagAccountForTest(burst.id)
    await sell(burst.id, v.id, 500)
  })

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
