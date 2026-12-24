// Redesign: Money's payments list — read-only, this business's payments and
// refunds only, with what the business gets after ETA's fee.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { GET as list } from '@/app/api/biz/[id]/payments/route'
import { addMember, call, makeUser, makeVendor, signIn } from '../helpers'

async function pay(vendorId: string, userId: string, o: { cents: number; feeCents: number; type?: 'PAYMENT' | 'REFUND'; refundOfId?: string; daysAgo?: number }) {
  return prisma.transaction.create({
    data: {
      vendorId, userId, type: o.type ?? 'PAYMENT', status: 'COMPLETED', amount: o.cents / 100, amountCents: o.cents, fees: o.feeCents / 100, feeCents: o.feeCents,
      refundOfId: o.refundOfId ?? null, createdAt: new Date(Date.now() - (o.daysAgo ?? 0) * 86_400_000),
    },
  })
}

describe('Money · payments list', () => {
  it('lists this business’s payments and refunds with what it gets', async () => {
    const owner = await makeUser()
    const v = await makeVendor({ ownerId: owner.id })
    const other = await makeVendor()
    const guest = await makeUser({ name: 'Kerry-Ann Brown' })
    const p = await pay(v.id, guest.id, { cents: 2800, feeCents: 112 })
    await pay(v.id, guest.id, { cents: 1200, feeCents: 0, type: 'REFUND', refundOfId: p.id })
    await pay(v.id, guest.id, { cents: 5000, feeCents: 200, daysAgo: 30 })
    await pay(other.id, guest.id, { cents: 9900, feeCents: 0 })

    const r = await call(list, { url: 'http://localhost/api/x?days=14', token: await signIn(owner), params: { id: v.id } })
    expect(r.status).toBe(200)
    expect(r.json.payments).toHaveLength(2)
    const payment = r.json.payments.find((x: { type: string }) => x.type === 'PAYMENT')
    expect(payment).toMatchObject({ amountCents: 2800, feeCents: 112, youGetCents: 2688, refundedCents: 1200, guest: 'Kerry-Ann B.' })
    expect(r.json.payments.find((x: { type: string }) => x.type === 'REFUND').youGetCents).toBe(-1200)

    const month = await call(list, { url: 'http://localhost/api/x?days=31', token: await signIn(owner), params: { id: v.id } })
    expect(month.json.payments).toHaveLength(3)
  })

  it('staff who can’t see money get nothing', async () => {
    const owner = await makeUser()
    const v = await makeVendor({ ownerId: owner.id })
    const staff = await makeUser()
    await addMember(v.id, staff.id, 'STAFF')
    expect((await call(list, { token: await signIn(staff), params: { id: v.id } })).status).toBe(403)
  })
})
