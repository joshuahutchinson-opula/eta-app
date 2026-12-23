// Spec 7 · Roles — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { issuePayCode } from '@/lib/biz-pay'
import { PATCH as editListing } from '@/app/api/biz/[id]/route'
import { GET as qr } from '@/app/api/biz/[id]/qr/route'
import { GET as today } from '@/app/api/biz/[id]/today/route'
import { POST as door } from '@/app/api/biz/[id]/door/route'
import { POST as closedToday } from '@/app/api/biz/[id]/closed-today/route'
import { GET as money } from '@/app/api/biz/[id]/money/route'
import { GET as staffList, POST as addStaff, DELETE as removeStaff } from '@/app/api/biz/[id]/staff/route'
import { PUT as bank } from '@/app/api/biz/[id]/bank/route'
import { POST as closeBiz } from '@/app/api/biz/[id]/close/route'
import { POST as refund } from '@/app/api/biz/[id]/payments/[txId]/refund/route'
import { GET as bookings } from '@/app/api/vendor-app/vendors/[id]/bookings/route'
import { POST as pay } from '@/app/api/pay/route'
import { addMember, call, makeEvent, makeUser, makeVendor, signIn, withPaymentsLive } from '../helpers'

async function team() {
  const v = await makeVendor()
  const people = {
    owner: await makeUser(), manager: await makeUser(), moneyManager: await makeUser(), staff: await makeUser(), door: await makeUser(),
  }
  await addMember(v.id, people.owner.id, 'OWNER')
  await addMember(v.id, people.manager.id, 'MANAGER', { refundLimitCents: 2000 })
  await addMember(v.id, people.moneyManager.id, 'MANAGER', { refundLimitCents: 0, canSeeMoney: true })
  await addMember(v.id, people.staff.id, 'STAFF')
  await addMember(v.id, people.door.id, 'DOOR')
  const tokens = Object.fromEntries(await Promise.all(Object.entries(people).map(async ([k, u]) => [k, await signIn(u)]))) as Record<keyof typeof people, string>
  return { v, people, tokens }
}

async function guestPays(vendorId: string, staffId: string, dollars: number) {
  const g = await makeUser({ phoneVerified: true, wallet: 500 })
  const { code } = await issuePayCode(vendorId, staffId)
  const r = await call(pay, { token: await signIn(g), body: { code, amount: dollars, rail: 'ETA Wallet' } })
  expect(r.status).toBe(201)
  return r.json.transactionId as string
}

describe('Spec 7 · Roles', () => {
  it('Every permission in the staff roles table is enforced by the server.', async () => {
    await withPaymentsLive(async () => {
      const { v, people, tokens } = await team()
      const p = { id: v.id }
      const st = async (h: Parameters<typeof call>[0], who: keyof typeof tokens, o: Parameters<typeof call>[1] = {}) => (await call(h, { token: tokens[who], params: p, ...o })).status
      const ev = await makeEvent({ vendorId: v.id })

      // Show the QR and take payments: owner, manager, staff.
      for (const who of ['owner', 'manager', 'staff'] as const) expect(await st(qr, who)).toBe(200)
      expect(await st(qr, 'door')).toBe(403)
      expect(await st(today, 'staff')).toBe(200)

      // Bookings: owner, manager, staff.
      for (const who of ['owner', 'manager', 'staff'] as const) expect(await st(bookings, who)).toBe(200)
      expect(await st(bookings, 'door')).toBe(403)

      // Door mode: everyone on the team.
      for (const who of ['owner', 'manager', 'staff', 'door'] as const) expect(await st(door, who, { body: { eventId: ev.id, code: 'NOPE-0000' } })).toBe(200)

      // Edit listing, menu, deals, events: owner, manager.
      for (const who of ['owner', 'manager'] as const) expect(await st(editListing, who, { method: 'PATCH', body: { description: `Edited by ${who}` } })).toBe(200)
      expect(await st(editListing, 'staff', { method: 'PATCH', body: { description: 'nope' } })).toBe(403)
      expect(await st(closedToday, 'staff', { body: { closed: true } })).toBe(403)

      // Refund: owner; manager up to the owner's limit; staff never.
      const tx1 = await guestPays(v.id, people.staff.id, 50)
      expect(await st(refund, 'staff', { params: { ...p, txId: tx1 }, body: { amountCents: 500 } })).toBe(403)
      const over = await call(refund, { token: tokens.manager, params: { ...p, txId: tx1 }, body: { amountCents: 2500 } })
      expect(over.status).toBe(403)
      expect(over.json.code).toBe('OVER_LIMIT')
      expect(await st(refund, 'manager', { params: { ...p, txId: tx1 }, body: { amountCents: 2000 } })).toBe(201)
      expect(await st(refund, 'owner', { params: { ...p, txId: tx1 }, body: { amountCents: 3000 } })).toBe(201)

      // See money and payouts: owner; a manager only if the owner allows.
      expect(await st(money, 'owner')).toBe(200)
      expect(await st(money, 'moneyManager')).toBe(200)
      for (const who of ['manager', 'staff', 'door'] as const) expect(await st(money, who)).toBe(403)

      // Bank details, staff, closing the business: owner only.
      expect(await st(staffList, 'owner')).toBe(200)
      for (const who of ['manager', 'moneyManager', 'staff'] as const) {
        expect(await st(staffList, who)).toBe(403)
        expect(await st(addStaff, who, { body: { email: people.door.email, role: 'STAFF' } })).toBe(403)
        expect(await st(bank, who, { method: 'PUT', body: {} })).toBe(403)
        expect(await st(closeBiz, who, { body: { mode: 'pause' } })).toBe(403)
      }
    })
  })

  it('Every payment and refund records the staff member who handled it.', async () => {
    await withPaymentsLive(async () => {
      const { v, people, tokens } = await team()
      const txId = await guestPays(v.id, people.staff.id, 30)
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: txId } })).staffId).toBe(people.staff.id)
      const r = await call(refund, { token: tokens.manager, params: { id: v.id, txId }, body: { amountCents: 1000 } })
      expect(r.json.refund.staffId).toBe(people.manager.id)
      expect((await prisma.transaction.findUniqueOrThrow({ where: { id: r.json.refund.id } })).staffId).toBe(people.manager.id)
      // Today's list shows who took each one.
      const list = (await call(today, { token: tokens.owner, params: { id: v.id } })).json.payments as Array<{ id: string; staff: string }>
      const first = people.staff.name.split(' ')[0]
      expect(list.find(p => p.id === txId)?.staff).toContain(first)
    })
  })

  it('A removed staff member loses access at once.', async () => {
    await withPaymentsLive(async () => {
      const { v, people, tokens } = await team()
      expect((await call(qr, { token: tokens.staff, params: { id: v.id } })).status).toBe(200)
      expect((await call(removeStaff, { method: 'DELETE', token: tokens.owner, params: { id: v.id }, body: { userId: people.staff.id } })).status).toBe(200)
      // Same token, very next request.
      expect((await call(qr, { token: tokens.staff, params: { id: v.id } })).status).toBe(403)
      expect((await call(today, { token: tokens.staff, params: { id: v.id } })).status).toBe(403)
    })
  })
})
