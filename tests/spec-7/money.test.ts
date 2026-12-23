// Spec 7 · Money — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { payFromWallet } from '@/lib/wallet-pay'
import { refundPayment } from '@/lib/biz-pay'
import { buildPayoutBatch, markPayoutPaid, vendorBalance, vendorMoney } from '@/lib/payouts'
import { ACC, accountCents, ledgerAddsUp } from '@/lib/ledger'
import { monthBounds, monthOf, monthStatement, runStatementJobs } from '@/lib/statements'
import { addJmDays, jmAt, jmDay, jmParts } from '@/lib/jm-time'
import { testOutbox } from '@/lib/email'
import { PUT as bank } from '@/app/api/biz/[id]/bank/route'
import { GET as statementRoute } from '@/app/api/biz/[id]/money/statements/[month]/route'
import { POST as stepUpOptions } from '@/app/api/auth/step-up/options/route'
import { POST as stepUpVerify } from '@/app/api/auth/step-up/verify/route'
import { call, lastCodeTo, makeUser, makeVendor, signIn, uid } from '../helpers'

const DAY = 86_400_000
const sell = (userId: string, vendorId: string, cents: number, tipCents = 0) => prisma.$transaction(tx => payFromWallet(tx, { userId, cents, tipCents, vendorId, description: 'Sale' }))
/** The 7 days have passed for this payment's money. */
const mature = (transactionId: string) => prisma.moneyLine.updateMany({ where: { transactionId, availableAt: { not: null } }, data: { availableAt: new Date(Date.now() - DAY) } })

async function business() {
  const owner = await makeUser({ idVerified: true })
  const v = await makeVendor({ ownerId: owner.id })
  return { owner, v }
}

async function changeBank(token: string, email: string, vendorId: string, accountNumber: string) {
  await call(stepUpOptions, { token, body: { purpose: 'bank_details' } })
  const step = (await call(stepUpVerify, { token, body: { purpose: 'bank_details', code: lastCodeTo(email) } })).json.stepUpToken
  await call(stepUpOptions, { token, body: { purpose: 'bank_details', preferEmail: true } })
  return call(bank, { method: 'PUT', token, params: { id: vendorId }, headers: { 'x-step-up': step }, body: { accountName: 'Lily Brown', bankName: 'NCB', accountNumber, trn: '123-456-789', emailCode: lastCodeTo(email) } })
}

describe("Spec 7 · Money", () => {
  it("Coming to you, Next payout and Paid out always add up to every payment, minus fees and refunds.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const { v } = await business()
    await prisma.vendor.update({ where: { id: v.id }, data: { bankAccountRef: `bank-${uid()}` } })
    const u = await makeUser({ wallet: 800 })
    const check = async () => {
      const m = await vendorMoney(v.id)
      const pays = await prisma.transaction.findMany({ where: { vendorId: v.id, type: 'PAYMENT' } })
      const refunds = await prisma.transaction.findMany({ where: { vendorId: v.id, type: 'REFUND' } })
      const fees = await prisma.moneyLine.aggregate({ where: { account: ACC.fees, transactionId: { in: [...pays, ...refunds].map(t => t.id) } }, _sum: { cents: true } })
      const paid = pays.reduce((n, t) => n + (t.amountCents ?? 0) + (t.tipCents ?? 0), 0)
      const back = refunds.reduce((n, t) => n + (t.amountCents ?? 0), 0)
      expect(m.comingToYou.cents + m.nextPayout.cents + m.paidOutCents).toBe(paid - (fees._sum.cents ?? 0) - back)
      expect(m.comingToYou.byDay.reduce((n, d) => n + d.cents, 0)).toBe(m.comingToYou.cents)
      return m
    }
    const a = await sell(u.id, v.id, 10000, 1000)
    await mature(a.id)
    await sell(u.id, v.id, 5000)
    const c = await sell(u.id, v.id, 3000, 500)
    let m = await check()
    expect(m).toMatchObject({ comingToYou: { cents: 4750 + 2850 + 500 }, nextPayout: { cents: 9500 + 1000 }, paidOutCents: 0 })
    expect(jmParts(jmAt(m.nextPayout.day, '12:00')).weekday).toBe(1)
    await refundPayment({ transactionId: c.id, amountCents: 1500, byUserId: admin.id, byAdmin: true })
    await check()
    // A payout goes out.
    await buildPayoutBatch(new Date(), { anyDay: true })
    const p = await prisma.payout.findFirstOrThrow({ where: { vendorId: v.id } })
    await markPayoutPaid(p.id, 'NCB-1', admin.id)
    m = await check()
    expect(m.paidOutCents).toBe(p.cents)
    // More sales and a full refund after the payout.
    const d = await sell(u.id, v.id, 2000)
    await refundPayment({ transactionId: d.id, amountCents: 2000, byUserId: admin.id, byAdmin: true })
    await sell(u.id, v.id, 1234, 100)
    await check()
    expect((await ledgerAddsUp()).ok).toBe(true)
  })

  it("Refunds come from waiting money first, then the next payout, and return ETA's fee on a full refund.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const { v } = await business()
    const u = await makeUser({ wallet: 500 })
    const a = await sell(u.id, v.id, 10000)
    await mature(a.id)
    const b = await sell(u.id, v.id, 4000)
    expect(await vendorBalance(v.id)).toMatchObject({ heldCents: 3800, availableCents: 9500 })
    // $60 back on the first sale: the vendor's $57 comes out of the $38 waiting first, then $19 from the next payout.
    await refundPayment({ transactionId: a.id, amountCents: 6000, byUserId: admin.id, byAdmin: true })
    expect(await vendorBalance(v.id)).toMatchObject({ heldCents: 0, availableCents: 7600 })
    // When the waiting money's date comes, nothing jumps: it was already spoken for.
    expect(await vendorBalance(v.id, new Date(Date.now() + 8 * DAY))).toMatchObject({ heldCents: 0, availableCents: 7600 })
    // A full refund of the second sale: nothing waiting now, so it comes off the next payout, and ETA's fee comes back in full.
    const feesBefore = await accountCents(prisma, ACC.fees)
    await refundPayment({ transactionId: b.id, amountCents: 4000, byUserId: admin.id, byAdmin: true })
    expect(await vendorBalance(v.id)).toMatchObject({ heldCents: 0, availableCents: 3800 })
    expect(await accountCents(prisma, ACC.fees)).toBe(feesBefore - 200)
    const bRefund = await prisma.transaction.findFirstOrThrow({ where: { refundOfId: b.id } })
    const feeLines = await prisma.moneyLine.aggregate({ where: { account: ACC.fees, transactionId: { in: [b.id, bRefund.id] } }, _sum: { cents: true } })
    expect(feeLines._sum.cents).toBe(0)
    // The customer has every cent back.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).walletBalance).toBeCloseTo(500 - 40, 10)
    expect((await ledgerAddsUp()).ok).toBe(true)
  })

  it("Changing bank details holds the next payout 3 days and notifies the owner.", async () => {
    const { owner, v } = await business()
    const token = await signIn(owner)
    // First bank details: no hold.
    const first = await changeBank(token, owner.email, v.id, '111222333')
    expect(first.status).toBe(200)
    expect(first.json.payoutHoldUntil).toBeNull()
    const u = await makeUser({ wallet: 300 })
    const sale = await sell(u.id, v.id, 20000)
    await mature(sale.id)
    // Changed: the next payout is held 3 days, and the owner is told (email and the app).
    const before = Date.now()
    const changed = await changeBank(token, owner.email, v.id, '444555666')
    expect(changed.status).toBe(200)
    const holdUntil = new Date(changed.json.payoutHoldUntil).getTime()
    expect(holdUntil).toBeGreaterThanOrEqual(before + 3 * DAY - 1000)
    expect(holdUntil).toBeLessThanOrEqual(Date.now() + 3 * DAY)
    expect(testOutbox.filter(m => m.to === owner.email && /bank/i.test(m.subject)).length).toBeGreaterThanOrEqual(1)
    const note = await prisma.notificationLog.findFirstOrThrow({ where: { userId: owner.id, key: { startsWith: `bank-changed:${v.id}:` } } })
    expect(note.body).toContain('5666')
    // A payout run inside the 3 days leaves this business out; after, it's paid.
    await buildPayoutBatch(new Date(Date.now() + 2 * DAY), { anyDay: true })
    expect(await prisma.payout.count({ where: { vendorId: v.id } })).toBe(0)
    await buildPayoutBatch(new Date(Date.now() + 3 * DAY + 3_600_000), { anyDay: true })
    expect((await prisma.payout.findFirstOrThrow({ where: { vendorId: v.id } })).cents).toBe(19000)
  })

  it("Monthly statements match the Money screen to the cent.", async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const { owner, v } = await business()
    await prisma.vendor.update({ where: { id: v.id }, data: { bankAccountRef: `bank-${uid()}` } })
    const u = await makeUser({ wallet: 900 })
    const thisMonth = monthOf()
    const lastMonth = monthOf(new Date(monthBounds(thisMonth).from.getTime() - DAY))
    // Last month: two sales, a refund and a payout (their lines dated last month).
    const s1 = await sell(u.id, v.id, 12000, 1500)
    const s2 = await sell(u.id, v.id, 8000)
    await mature(s1.id); await mature(s2.id)
    await refundPayment({ transactionId: s2.id, amountCents: 3000, byUserId: admin.id, byAdmin: true })
    await buildPayoutBatch(new Date(), { anyDay: true })
    const p = await prisma.payout.findFirstOrThrow({ where: { vendorId: v.id } })
    await markPayoutPaid(p.id, 'NCB-77', admin.id)
    const lastMonthDay = jmAt(`${lastMonth}-15`, '12:00')
    await prisma.moneyLine.updateMany({ where: { account: ACC.vendor(v.id) }, data: { createdAt: lastMonthDay } })
    // This month: more sales, one refunded in part.
    const s3 = await sell(u.id, v.id, 4500, 500)
    await sell(u.id, v.id, 2550)
    await refundPayment({ transactionId: s3.id, amountCents: 1000, byUserId: admin.id, byAdmin: true })

    const prev = await monthStatement(v.id, lastMonth)
    const cur = await monthStatement(v.id, thisMonth)
    const money = await vendorMoney(v.id)
    // Each month adds up line by line, and runs on from the last.
    for (const s of [prev, cur]) {
      expect(s.openingCents + s.salesCents + s.tipsCents - s.feesCents - s.refundsCents - s.payoutsCents + s.otherCents).toBe(s.closingCents)
      expect(s.otherCents).toBe(0)
      expect(s.rows.reduce((n, r) => n + r.cents, 0)).toBe(s.closingCents - s.openingCents)
    }
    expect(prev).toMatchObject({ openingCents: 0, salesCents: 20000, tipsCents: 1500, payoutsCents: p.cents })
    expect(cur.openingCents).toBe(prev.closingCents)
    // The Money screen: the balance (Coming to you + Next payout) is this month's closing, Paid out is the payouts.
    expect(money.comingToYou.cents + money.nextPayout.cents).toBe(cur.closingCents)
    expect(money.paidOutCents).toBe(prev.payoutsCents + cur.payoutsCents)
    expect(money.thisMonth).toMatchObject({ month: thisMonth, salesCents: cur.salesCents, feesCents: cur.feesCents, tipsCents: cur.tipsCents, refundsCents: cur.refundsCents, closingCents: cur.closingCents })
    // Kept in the app as a PDF and a spreadsheet.
    const token = await signIn(owner)
    const csv = await call(statementRoute, { token, params: { id: v.id, month: thisMonth }, url: `http://localhost/api/biz/${v.id}/money/statements/${thisMonth}?format=csv` })
    expect(csv.json).toContain(`Closing balance,${(cur.closingCents / 100).toFixed(2)}`)
    const pdf = await call(statementRoute, { token, params: { id: v.id, month: thisMonth }, url: `http://localhost/api/biz/${v.id}/money/statements/${thisMonth}?format=pdf` })
    expect(String(pdf.json).startsWith('%PDF-1.4')).toBe(true)
    // Emailed on the 1st, once, with both files.
    const first = jmAt(addJmDays(`${monthBounds(thisMonth).to.toISOString().slice(0, 7)}-01`, 0), '08:00')
    expect(jmDay(first).endsWith('-01')).toBe(true)
    testOutbox.length = 0
    await runStatementJobs(first)
    await runStatementJobs(first)
    const mails = testOutbox.filter(m => m.to === owner.email)
    expect(mails).toHaveLength(1)
    expect(mails[0].attachments?.map(a => a.contentType)).toEqual(['application/pdf', 'text/csv'])
    expect(Buffer.from(mails[0].attachments![1].content, 'base64').toString()).toContain(`Closing balance,${(cur.closingCents / 100).toFixed(2)}`)
    const kept = await prisma.vendorStatement.findUniqueOrThrow({ where: { vendorId_month: { vendorId: v.id, month: thisMonth } } })
    expect((kept.data as { closingCents: number }).closingCents).toBe(cur.closingCents)
  })
})
