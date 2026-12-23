// Spec 1 · Wallet — acceptance tests, named exactly as the checklist.
// Top-ups run against WiPay's test mode (lib/wipay.ts): its confirmations
// are signed, so forged ones are refused like real ones.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as topUpRoute } from '@/app/api/wallet/topups/route'
import { GET as returnRoute } from '@/app/api/wallet/topups/return/route'
import { POST as webhook } from '@/app/api/webhooks/wipay/route'
import { POST as payRoute } from '@/app/api/pay/route'
import { POST as payTopUpRoute } from '@/app/api/pay/topup/route'
import { GET as walletRoute } from '@/app/api/wallet/route'
import { issuePayCode } from '@/lib/biz-pay'
import { confirmTopUp, refundWalletBalance, reportProblem, resolveProblem, setKeepBalance, startTopUp, walletView } from '@/lib/wallet'
import { testConfirmation, wipay } from '@/lib/wipay'
import { giveCredit, payFromWallet } from '@/lib/wallet-pay'
import { ledgerAddsUp, walletParts } from '@/lib/ledger'
import { book, declineBooking } from '@/lib/booking'
import { activateTrip, cancelTrip, createTrip, runTripJobs } from '@/lib/trip'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { call, makeBookable, makeUser, makeVendor, setWallet, signIn, uid, withPaymentsLive } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)
const balance = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).walletBalance
const confirmation = async (topUpId: string, o: { status?: 'success' | 'failed'; threeDS?: string | null; totalCents?: number; ref?: string } = {}) => {
  const t = await prisma.topUp.findUniqueOrThrow({ where: { id: topUpId } })
  return testConfirmation({ topUpId, wipayRef: o.ref ?? `wp-${topUpId}`, status: o.status ?? 'success', totalCents: o.totalCents ?? t.amountCents + t.feeCents, threeDS: o.threeDS === undefined ? 'Y' : o.threeDS })
}
const confirm = async (topUpId: string, o: Parameters<typeof confirmation>[1] = {}, now?: Date) => confirmTopUp(wipay().readConfirmation(await confirmation(topUpId, o))!, now)
const cardRefunds = (userId: string) => prisma.cardRefund.findMany({ where: { userId }, include: { topUp: true }, orderBy: { createdAt: 'asc' } })

describe("Spec 1 · Wallet", () => {
  it("A top-up reaches the wallet only after WiPay's confirmation; a declined card adds nothing; a repeated confirmation adds it once.", async () => {
    await withPaymentsLive(async () => {
      const u = await makeUser({ phoneVerified: true })
      const token = await signIn(u)
      const r = await call(topUpRoute, { token, body: { amountCents: 10000, requestKey: `k-${uid()}` } })
      expect(r.status).toBe(201)
      // Card processing on top: they pay $103.75 and get $100.
      expect(r.json).toMatchObject({ amountCents: 10000, feeCents: 375, totalCents: 10375, status: 'PENDING' })
      expect(r.json.checkoutUrl).toContain(r.json.topUpId)
      expect(await balance(u.id)).toBe(0)
      // WiPay's callback, then the same again, then the customer's return with the same confirmation.
      const conf = await confirmation(r.json.topUpId)
      expect((await call(webhook, { body: conf })).json.status).toBe('CONFIRMED')
      expect((await call(webhook, { body: conf })).json.status).toBe('DUPLICATE')
      const back = await call(returnRoute, { url: `http://localhost/api/wallet/topups/return?${new URLSearchParams(conf)}` })
      expect(back.headers.get('location')).toContain('topup=duplicate')
      expect(await balance(u.id)).toBe(100)
      expect(await prisma.transaction.count({ where: { userId: u.id, type: 'TOPUP' } })).toBe(1)
      // A forged confirmation (amount changed) is refused.
      const t2 = await startTopUp(u.id, { amountCents: 5000, requestKey: `k-${uid()}` })
      const forged = { ...(await confirmation(t2.topUpId)), total: '999.00' }
      expect((await call(webhook, { body: forged })).status).toBe(400)
      // A declined card adds nothing.
      expect((await confirm(t2.topUpId, { status: 'failed' })).status).toBe('DECLINED')
      expect(await balance(u.id)).toBe(100)
      // WiPay confirms a different amount than asked: held for an admin, nothing reaches the wallet.
      const t3 = await startTopUp(u.id, { amountCents: 2000, requestKey: `k-${uid()}` })
      expect((await confirm(t3.topUpId, { totalCents: 1000 })).status).toBe('REVIEW')
      expect(await balance(u.id)).toBe(100)
      expect(await prisma.fraudAlert.count({ where: { userId: u.id, kind: 'topup_amount' } })).toBe(1)
      expect((await ledgerAddsUp()).ok).toBe(true)
    })
  })

  it("\"Top up $X and pay\" tops up exactly the shortfall and completes the payment once the top-up is confirmed.", async () => {
    await withPaymentsLive(async () => {
      const owner = await makeUser()
      const v = await makeVendor({ ownerId: owner.id })
      const u = await makeUser({ phoneVerified: true, wallet: 30 })
      const token = await signIn(u)
      const { code } = await issuePayCode(v.id, owner.id)
      const requestKey = `pay-${uid()}`
      const short = await call(payRoute, { token, body: { code, amountCents: 4500, tipCents: 350, requestKey } })
      expect(short.status).toBe(402)
      expect(short.json).toMatchObject({ code: 'WALLET_SHORT', shortCents: 1850 })
      const t = await call(payTopUpRoute, { token, body: { code, amountCents: 4500, tipCents: 350, requestKey } })
      expect(t.status).toBe(201)
      expect(t.json.amountCents).toBe(1850)
      expect(t.json.shortfallCents).toBe(1850)
      // Nothing is paid until the top-up is confirmed.
      expect(await prisma.transaction.count({ where: { userId: u.id, type: 'PAYMENT' } })).toBe(0)
      const done = await confirm(t.json.topUpId)
      expect(done.status).toBe('CONFIRMED')
      expect(done.paid?.transactionId).toBeTruthy()
      const pay = await prisma.transaction.findUniqueOrThrow({ where: { id: done.paid!.transactionId } })
      expect(pay).toMatchObject({ vendorId: v.id, amountCents: 4500, tipCents: 350, type: 'PAYMENT' })
      expect(await balance(u.id)).toBe(0)
      // A declined top-up card: nothing is paid.
      const u2 = await makeUser({ phoneVerified: true, wallet: 10 })
      const t2 = await call(payTopUpRoute, { token: await signIn(u2), body: { code, amountCents: 4500, requestKey: `pay-${uid()}` } })
      await confirm(t2.json.topUpId, { status: 'failed' })
      expect(await prisma.transaction.count({ where: { userId: u2.id, type: 'PAYMENT' } })).toBe(0)
      expect(await balance(u2.id)).toBe(10)
      // The app closed during checkout and WiPay confirmed later: the money lands, the payment isn't made.
      const u3 = await makeUser({ phoneVerified: true, wallet: 10 })
      const t3 = await call(payTopUpRoute, { token: await signIn(u3), body: { code, amountCents: 4500, requestKey: `pay-${uid()}` } })
      const late = await confirm(t3.json.topUpId, {}, new Date(Date.now() + 30 * 60_000))
      expect(late.payAgain).toBe(true)
      expect(await prisma.transaction.count({ where: { userId: u3.id, type: 'PAYMENT' } })).toBe(0)
      expect(await balance(u3.id)).toBe(45)
    })
  })

  it("Wallet limits ($2,000 balance, $2,000 a day) hold.", async () => {
    // Balance: $1,900 in the wallet takes at most $100 more.
    const a = await makeUser({ wallet: 1900 })
    await expect(startTopUp(a.id, { amountCents: 20000, requestKey: `k-${uid()}` })).rejects.toMatchObject({ code: 'OVER_BALANCE_LIMIT' })
    const ok = await startTopUp(a.id, { amountCents: 10000, requestKey: `k-${uid()}` })
    // A pending top-up counts too, so two at once can't pass the limit.
    await expect(startTopUp(a.id, { amountCents: 1000, requestKey: `k-${uid()}` })).rejects.toMatchObject({ code: 'OVER_BALANCE_LIMIT' })
    await confirm(ok.topUpId)
    expect(await balance(a.id)).toBe(2000)
    // A day: $1,500 topped up and spent, then only $500 more today.
    const b = await makeUser()
    const v = await makeVendor()
    const t1 = await startTopUp(b.id, { amountCents: 150000, requestKey: `k-${uid()}` })
    await confirm(t1.topUpId)
    await prisma.$transaction(tx => payFromWallet(tx, { userId: b.id, cents: 150000, vendorId: v.id, description: 'Spent' }))
    expect(await balance(b.id)).toBe(0)
    await expect(startTopUp(b.id, { amountCents: 60000, requestKey: `k-${uid()}` })).rejects.toMatchObject({ code: 'OVER_DAILY_LIMIT' })
    await startTopUp(b.id, { amountCents: 50000, requestKey: `k-${uid()}` })
    // Under $10 is refused.
    await expect(startTopUp(makeUserId(), { amountCents: 999, requestKey: `k-${uid()}` })).rejects.toMatchObject({ code: 'TOO_SMALL' })
  })

  it("At 11:59 pm on the trip's last day the leftover is refunded to the card automatically, within 5 minutes, and the app shows \"Refund sent\".", async () => {
    const u = await makeUser({ wallet: 64.5 })
    const t = await createTrip(u.id, { city: 'NEGRIL', start: day(0), end: day(1) })
    await activateTrip(u.id, t.id)
    await runTripJobs(jmAt(day(1), '23:58'))
    expect(await cardRefunds(u.id)).toHaveLength(0)
    const at = jmAt(day(1), '23:59')
    await runTripJobs(at)
    const r = await cardRefunds(u.id)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ cents: 6450, status: 'SENT', reason: 'trip_end' })
    expect(await balance(u.id)).toBe(0)
    // The job that runs at 11:59 pm sends it in that run (the scheduler calls it every 5 minutes).
    expect(r[0].sentAt!.getTime() - r[0].createdAt.getTime()).toBeLessThan(5 * 60_000)
    const token = await signIn(u)
    const view = await call(walletRoute, { token })
    expect(view.json.lastRefund).toMatchObject({ cents: 6450, status: 'Refund sent' })
    expect(view.json.lastRefund.at).toBeTruthy()
  })

  it("Cancelling a trip starts the leftover refund within 5 minutes.", async () => {
    const u = await makeUser({ wallet: 40 })
    const t = await createTrip(u.id, { city: 'NEGRIL', start: day(3), end: day(6) })
    const before = Date.now()
    await cancelTrip(u.id, t.id, { confirm: true })
    const r = await cardRefunds(u.id)
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ cents: 4000, status: 'SENT', reason: 'trip_cancelled' })
    expect(r[0].createdAt.getTime() - before).toBeLessThan(5 * 60_000)
    expect(await balance(u.id)).toBe(0)
  })

  it("\"Keep my balance\" stops the automatic refund; \"Refund my balance\" sends it straight away, for locals too.", async () => {
    const u = await makeUser({ wallet: 25 })
    await setKeepBalance(u.id, true)
    const t = await createTrip(u.id, { city: 'NEGRIL', start: day(0), end: day(0) })
    await activateTrip(u.id, t.id)
    await runTripJobs(jmAt(day(0), '23:59'))
    expect(await cardRefunds(u.id)).toHaveLength(0)
    expect(await balance(u.id)).toBe(25)
    // Later: Refund my balance.
    expect((await refundWalletBalance(u.id, 'requested')).status).toBe('SENT')
    expect(await balance(u.id)).toBe(0)
    // A local (no trip end) can do it any time.
    const local = await makeUser({ wallet: 80, travelerType: 'LOCAL' })
    const r = await refundWalletBalance(local.id, 'requested')
    expect(r).toMatchObject({ status: 'SENT', refundedCents: 8000 })
    expect(await cardRefunds(local.id)).toHaveLength(1)
  })

  it("With several top-ups, the refund goes to each card newest first and never exceeds any top-up.", async () => {
    const u = await makeUser()
    await setWallet(u.id, 100, { at: new Date(Date.now() - 3 * 86_400_000) })
    await setWallet(u.id, 150, { at: new Date(Date.now() - 86_400_000) })
    await setWallet(u.id, 170)
    const v = await makeVendor()
    await prisma.$transaction(tx => payFromWallet(tx, { userId: u.id, cents: 3000, vendorId: v.id, description: 'Lunch' }))
    const r = await refundWalletBalance(u.id, 'requested')
    expect(r.refundedCents).toBe(14000)
    const sent = await cardRefunds(u.id)
    // Newest first: $20, then $50, then $70 of the $100.
    expect(sent.map(s => [s.topUp!.amountCents, s.cents])).toEqual([[2000, 2000], [5000, 5000], [10000, 7000]])
    for (const s of sent) expect(s.cents).toBeLessThanOrEqual(s.topUp!.amountCents)
    // A second refund has nothing left to send.
    expect((await refundWalletBalance(u.id, 'requested')).status).toBe('NOTHING')
  })

  it("Money tied to an open booking or dispute is held back and refunded when it closes.", async () => {
    await withPaymentsLive(async () => {
      const owner = await makeUser()
      const v = await makeVendor({ ownerId: owner.id })
      const bk = await makeBookable(v.id, { confirmMode: 'REQUEST', payment: 'PAY_NOW', priceCents: 4000, perPerson: false })
      const u = await makeUser({ wallet: 100 })
      const t = await createTrip(u.id, { city: 'NEGRIL', start: day(0), end: day(1) })
      await activateTrip(u.id, t.id)
      const req = await book(u.id, { bookableId: bk.id, day: day(1), time: '19:00', partySize: 2 })
      expect(req.status).toBe('REQUESTED')
      // A payment with a problem reported.
      const pay = await prisma.$transaction(tx => payFromWallet(tx, { userId: u.id, cents: 1500, vendorId: v.id, description: 'Drinks' }))
      const problem = await reportProblem(u.id, pay.id, 'Charged for drinks we never got')
      await runTripJobs(jmAt(day(1), '23:59'))
      // $85 left: $40 for the open request and $15 under dispute are held; $30 goes back.
      expect((await cardRefunds(u.id)).reduce((s, r) => s + r.cents, 0)).toBe(3000)
      expect(await balance(u.id)).toBe(55)
      expect((await walletView(u.id)).heldBackCents).toBe(5500)
      // The vendor declines: that $40 goes out.
      await declineBooking(req.id, 'VENDOR')
      expect((await cardRefunds(u.id)).reduce((s, r) => s + r.cents, 0)).toBe(7000)
      // The problem is resolved: the rest goes out.
      await resolveProblem(problem.id, 'Vendor explained the bill')
      expect((await cardRefunds(u.id)).reduce((s, r) => s + r.cents, 0)).toBe(8500)
      expect(await balance(u.id)).toBe(0)
    })
  })

  it("Promo credit is spent first and never refunded to a card.", async () => {
    const u = await makeUser({ wallet: 50 })
    await prisma.$transaction(tx => giveCredit(tx, u.id, 2000, 'Sorry about the wait'))
    expect(await balance(u.id)).toBe(70)
    const v = await makeVendor()
    await prisma.$transaction(tx => payFromWallet(tx, { userId: u.id, cents: 3000, vendorId: v.id, description: 'Dinner' }))
    // The $20 credit went first, then $10 of card money.
    expect(await walletParts(prisma, u.id)).toEqual({ cardCents: 4000, creditCents: 0, totalCents: 4000 })
    await prisma.$transaction(tx => giveCredit(tx, u.id, 1500, 'Promo'))
    const r = await refundWalletBalance(u.id, 'requested')
    expect(r.refundedCents).toBe(4000)
    expect(await walletParts(prisma, u.id)).toEqual({ cardCents: 0, creditCents: 1500, totalCents: 1500 })
    expect(await balance(u.id)).toBe(15)
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).creditCents).toBe(1500)
  })

  it("Every top-up goes through 3D Secure; one that fails or skips it adds nothing to the wallet.", async () => {
    const u = await makeUser()
    const failed = await startTopUp(u.id, { amountCents: 5000, requestKey: `k-${uid()}` })
    expect((await confirm(failed.topUpId, { threeDS: 'N' })).status).toBe('FAILED_3DS')
    const skipped = await startTopUp(u.id, { amountCents: 5000, requestKey: `k-${uid()}` })
    expect((await confirm(skipped.topUpId, { threeDS: null })).status).toBe('FAILED_3DS')
    expect(await balance(u.id)).toBe(0)
    const good = await startTopUp(u.id, { amountCents: 5000, requestKey: `k-${uid()}` })
    expect((await confirm(good.topUpId, { threeDS: 'Y' })).status).toBe('CONFIRMED')
    expect(await balance(u.id)).toBe(50)
    // Three declined cards in a row pause top-ups for 24 hours.
    const p = await makeUser()
    for (let i = 0; i < 3; i++) {
      const t = await startTopUp(p.id, { amountCents: 5000, requestKey: `k-${uid()}` })
      await confirm(t.topUpId, { status: 'failed' })
    }
    await expect(startTopUp(p.id, { amountCents: 5000, requestKey: `k-${uid()}` })).rejects.toMatchObject({ code: 'TOPUPS_PAUSED' })
    expect((await ledgerAddsUp()).ok).toBe(true)
  })
})

/** A throwaway id: the minimum check happens before the account is read. */
function makeUserId() { return `nobody-${uid()}` }
