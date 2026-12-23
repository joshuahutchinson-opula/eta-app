// Spec 1 · Paying — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import { prisma } from '@/lib/prisma'
import { POST as payRoute } from '@/app/api/pay/route'
import { issuePayCode, paymentsSince, payVendor } from '@/lib/biz-pay'
import { ACC, ledgerAddsUp } from '@/lib/ledger'
import { getUsdToJmd } from '@/lib/exchange-rate'
import { convert } from '@/lib/money'
import { addMember, call, makeUser, makeVendor, setWallet, signIn, uid, withPaymentsLive } from '../helpers'

const balance = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).walletBalance

describe("Spec 1 · Paying", () => {
  it("A live vendor code pays that vendor; an expired, altered or other vendor's code is refused.", async () => {
    await withPaymentsLive(async () => {
      const ownerA = await makeUser()
      const a = await makeVendor({ ownerId: ownerA.id })
      const ownerB = await makeUser()
      const b = await makeVendor({ ownerId: ownerB.id })
      const u = await makeUser({ phoneVerified: true, wallet: 100 })
      const token = await signIn(u)
      const { code } = await issuePayCode(a.id, ownerA.id)
      const paid = await call(payRoute, { token, body: { code, amountCents: 2000, requestKey: `k-${uid()}` } })
      expect(paid.status).toBe(201)
      expect(paid.json.vendor.id).toBe(a.id)
      const tx = await prisma.transaction.findUniqueOrThrow({ where: { id: paid.json.transactionId } })
      expect(tx.vendorId).toBe(a.id)
      // Expired: past its 60 seconds.
      const old = jwt.sign({ v: a.id, s: ownerA.id, n: 'x' }, `${process.env.JWT_SECRET}:pay-qr`, { expiresIn: -1 })
      expect((await call(payRoute, { token, body: { code: old, amountCents: 2000 } })).json.code).toBe('EXPIRED')
      // Altered: vendor B's id swapped into A's code breaks ETA's signature.
      const [h, p, s] = code.split('.')
      const claims = JSON.parse(Buffer.from(p, 'base64url').toString())
      const altered = [h, Buffer.from(JSON.stringify({ ...claims, v: b.id })).toString('base64url'), s].join('.')
      expect((await call(payRoute, { token, body: { code: altered, amountCents: 2000 } })).json.code).toBe('INVALID')
      // Another vendor's code (not signed by ETA) naming A is refused too.
      const other = jwt.sign({ v: a.id, s: ownerB.id, n: 'x' }, 'another-vendors-key')
      expect((await call(payRoute, { token, body: { code: other, amountCents: 2000 } })).json.code).toBe('INVALID')
      // B's own live code pays B, never A.
      const bCode = (await issuePayCode(b.id, ownerB.id)).code
      const toB = await call(payRoute, { token, body: { code: bCode, amountCents: 1000, requestKey: `k-${uid()}` } })
      expect(toB.json.vendor.id).toBe(b.id)
      expect(await prisma.transaction.count({ where: { userId: u.id, type: 'PAYMENT' } })).toBe(2)
      expect(await balance(u.id)).toBe(70)
    })
  })

  it("A covered payment completes in one step; double-tapping creates one payment and one set of points.", async () => {
    await withPaymentsLive(async () => {
      const owner = await makeUser()
      const v = await makeVendor({ ownerId: owner.id })
      const u = await makeUser({ phoneVerified: true, wallet: 100 })
      const token = await signIn(u)
      const { code } = await issuePayCode(v.id, owner.id)
      const requestKey = `tap-${uid()}`
      const body = { code, amountCents: 3075, tipCents: 500, requestKey }
      const [one, two] = await Promise.all([call(payRoute, { token, body }), call(payRoute, { token, body })])
      expect([one.status, two.status].sort()).toEqual([200, 201])
      expect(one.json.transactionId).toBe(two.json.transactionId)
      expect(await prisma.transaction.count({ where: { userId: u.id, type: 'PAYMENT' } })).toBe(1)
      expect(await prisma.pointsLedger.count({ where: { userId: u.id, reason: 'payment' } })).toBe(1)
      // A third tap later is still the same payment.
      expect((await call(payRoute, { token, body })).json.transactionId).toBe(one.json.transactionId)
      expect(await balance(u.id)).toBeCloseTo(64.25, 10)
    })
  })

  it("The vendor's screen and notification show the payment within 5 seconds.", async () => {
    await withPaymentsLive(async () => {
      const owner = await makeUser()
      const v = await makeVendor({ ownerId: owner.id })
      const staff = await makeUser()
      await addMember(v.id, staff.id, 'STAFF')
      const u = await makeUser({ phoneVerified: true, wallet: 100, name: 'Jordan Hines' })
      const { code } = await issuePayCode(v.id, staff.id)
      const started = Date.now()
      const paid = await call(payRoute, { token: await signIn(u), body: { code, amountCents: 4500, requestKey: `k-${uid()}` } })
      // The Get Paid screen polls today's payments: it's there as soon as the payment is.
      const list = await paymentsSince(v.id, new Date(started - 1000))
      expect(list[0]).toMatchObject({ id: paid.json.transactionId, amountCents: 4500, guest: 'Jordan H.' })
      // Everyone at the business gets "Paid $45.00 by Jordan H.".
      let notes = 0
      while (Date.now() - started < 5000) {
        notes = await prisma.notificationLog.count({ where: { key: { startsWith: `paid:${paid.json.transactionId}:` } } })
        if (notes >= 2) break
        await new Promise(r => setTimeout(r, 100))
      }
      expect(notes).toBe(2)
      expect(Date.now() - started).toBeLessThan(5000)
      const note = await prisma.notificationLog.findFirstOrThrow({ where: { userId: staff.id, key: { startsWith: 'paid:' } } })
      expect(note.title).toBe('Paid $45 by Jordan H.')
    })
  })

  it("Ledger: purchase = ETA fee + vendor share, to the cent, for 100 random amounts in USD and JMD.", async () => {
    const u = await makeUser()
    await setWallet(u.id, 1_000_000)
    const food = await makeVendor()
    const ride = await makeVendor()
    await prisma.vendor.update({ where: { id: ride.id }, data: { isTransport: true } })
    const rate = (await getUsdToJmd()).rateMicro
    let seed = 7
    const rand = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n }
    for (let i = 0; i < 100; i++) {
      const jmd = i % 2 === 1
      const vendor = i % 5 === 0 ? ride : food
      // $1 to $1,000 in USD, or the same range typed in JMD.
      const typed = jmd ? convert(100 + rand(99_900), 'USD', 'JMD', rate) : 100 + rand(99_900)
      const tip = rand(3) === 0 ? rand(2000) : 0
      const { tx } = await payVendor({ userId: u.id, vendorId: vendor.id, staffId: null, amountCents: typed, tipCents: tip, currency: jmd ? 'JMD' : 'USD', requestKey: `l-${i}-${uid()}` })
      const lines = await prisma.moneyLine.findMany({ where: { transactionId: tx.id } })
      const at = (acc: string, kind?: string) => lines.filter(l => l.account === acc && (!kind || l.kind === kind)).reduce((s, l) => s + l.cents, 0)
      const fee = at(ACC.fees)
      const share = at(ACC.vendor(vendor.id), 'share')
      const tipLine = at(ACC.vendor(vendor.id), 'tip')
      const purchase = tx.amountCents!
      // The purchase in US cents, from what was typed at the day's rate.
      expect(purchase).toBe(jmd ? convert(typed, 'JMD', 'USD', rate) : typed)
      expect(fee + share).toBe(purchase)
      expect(fee).toBe(vendor.id === ride.id ? 0 : Math.round((purchase * 500) / 10000 + 1e-9))
      expect(tipLine).toBe(tx.tipCents)
      expect(-at(ACC.wallet(u.id))).toBe(purchase + tx.tipCents!)
      expect(lines.reduce((s, l) => s + l.cents, 0)).toBe(0)
      expect(tx.currency).toBe(jmd ? 'JMD' : 'USD')
      if (jmd) expect(tx.rateMicro).toBe(rate)
    }
    expect((await ledgerAddsUp()).ok).toBe(true)
  })
})
