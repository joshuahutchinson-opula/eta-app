// Spec 7 · Getting paid — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import jwt from 'jsonwebtoken'
import { prisma } from '@/lib/prisma'
import { GET as qr } from '@/app/api/biz/[id]/qr/route'
import { POST as makeBill } from '@/app/api/biz/[id]/bills/route'
import { GET as today } from '@/app/api/biz/[id]/today/route'
import { POST as scan } from '@/app/api/pay/scan/route'
import { POST as pay } from '@/app/api/pay/route'
import { addMember, call, makeUser, makeVendor, signIn, withPaymentsLive } from '../helpers'

async function counter(name?: string) {
  const v = await makeVendor({ name })
  const staff = await makeUser()
  await addMember(v.id, staff.id, 'STAFF')
  const guest = await makeUser({ name: 'Jordan Reid', phoneVerified: true, wallet: 200 })
  return { v, staffT: await signIn(staff), guestT: await signIn(guest), guest }
}

describe('Spec 7 · Getting paid', () => {
  it('The vendor\'s screen shows a payment within 3 seconds of the guest paying, with the right amount, name and time.', async () => {
    await withPaymentsLive(async () => {
      const { v, staffT, guestT } = await counter()
      const screenSince = new Date().toISOString()
      const { code } = (await call(qr, { token: staffT, params: { id: v.id } })).json
      const paidAt = Date.now()
      const paid = await call(pay, { token: guestT, body: { code, amount: 28.5, rail: 'ETA Wallet' } })
      expect(paid.status).toBe(201)
      // The screen polls every 2 seconds; the next poll already has it.
      const poll = await call(today, { token: staffT, params: { id: v.id }, url: `http://localhost/api/biz/x/today?since=${encodeURIComponent(screenSince)}` })
      expect(Date.now() - paidAt).toBeLessThan(3000)
      const row = (poll.json.payments as Array<{ id: string; amountCents: number; guest: string; at: string }>).find(p => p.id === paid.json.transactionId)
      expect(row).toBeTruthy()
      expect(row!.amountCents).toBe(2850)
      expect(row!.guest).toBe('Jordan R.')
      expect(Math.abs(Date.parse(row!.at) - paidAt)).toBeLessThan(3000)
    })
  })

  it('Make a bill: the guest sees the bill and can\'t change the amount.', async () => {
    await withPaymentsLive(async () => {
      const { v, staffT, guestT, guest } = await counter()
      const item = await prisma.menuItem.create({ data: { vendorId: v.id, name: 'Jerk chicken', price: 12.75 } })
      const bill = (await call(makeBill, { token: staffT, params: { id: v.id }, body: { items: [{ menuItemId: item.id, qty: 2 }] } })).json.bill
      expect(bill.amountCents).toBe(2550)
      const { code } = (await call(qr, { token: staffT, params: { id: v.id }, url: `http://localhost/api/biz/x/qr?bill=${bill.id}` })).json
      const seen = await call(scan, { token: guestT, body: { code } })
      expect(seen.json.bill.amountCents).toBe(2550)
      expect(seen.json.bill.items[0]).toMatchObject({ name: 'Jerk chicken', qty: 2 })
      // The guest's app sends a different amount: the bill's is charged.
      const paid = await call(pay, { token: guestT, body: { code, amount: 1, rail: 'ETA Wallet' } })
      expect(paid.status).toBe(201)
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: paid.json.transactionId } })).amount).toBe(25.5)
      expect((await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })).walletBalance).toBe(174.5)
      // A bill is paid once.
      expect((await call(pay, { token: guestT, body: { code, rail: 'ETA Wallet' } })).json.code).toBe('BILL_CLOSED')
    })
  })

  it('A QR shows the real business name on the guest\'s screen before they pay.', async () => {
    await withPaymentsLive(async () => {
      const { v, staffT, guestT, guest } = await counter('Scotchies Negril')
      const { code } = (await call(qr, { token: staffT, params: { id: v.id } })).json
      const seen = await call(scan, { token: guestT, body: { code } })
      expect(seen.json.vendor).toMatchObject({ id: v.id, name: 'Scotchies Negril' })
      expect((await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })).walletBalance).toBe(200)
      // A code not signed by ETA, or one past its 60 seconds, shows no business.
      const forged = jwt.sign({ v: v.id, s: 'x', n: 'y' }, 'someone-else')
      expect((await call(scan, { token: guestT, body: { code: forged } })).json.code).toBe('INVALID')
      const old = jwt.sign({ v: v.id, s: 'x', n: 'y' }, `${process.env.JWT_SECRET}:pay-qr`, { expiresIn: -1 })
      expect((await call(scan, { token: guestT, body: { code: old } })).json.code).toBe('EXPIRED')
    })
  })
})
