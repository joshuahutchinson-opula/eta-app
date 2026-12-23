// Spec 7 · Admin — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { POST as adminAct } from '@/app/api/biz/admin/actions/route'
import { POST as decide } from '@/app/api/biz/admin/actions/[id]/route'
import { POST as createCause } from '@/app/api/causes/route'
import * as transactions from '@/app/api/transactions/route'
import { addMember, call, makeUser, makeVendor, reason, setWallet, signIn } from '../helpers'
import { payFromWallet } from '@/lib/wallet-pay'

// A real wallet payment (topped up, then paid), so refunds have ledger lines to reverse.
const payment = async (userId: string, vendorId: string, amount: number) => {
  const before = (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).walletBalance
  await setWallet(userId, before + amount)
  return prisma.$transaction(tx => payFromWallet(tx, { userId, cents: Math.round(amount * 100), vendorId, description: 'Test payment' }))
}

describe('Spec 7 · Admin', () => {
  it('Every admin action needs a reason and is logged with who did it.', async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const t = await signIn(admin)
    const v = await makeVendor()
    const none = await call(adminAct, { token: t, body: { action: 'pause_business', targetId: v.id } })
    expect(none.status).toBe(400)
    expect(none.json.code).toBe('REASON_REQUIRED')
    expect((await prisma.vendor.findUniqueOrThrow({ where: { id: v.id } })).state).toBe('LIVE')

    const done = await call(adminAct, { token: t, body: { action: 'pause_business', targetId: v.id, reason: 'Guests report it shut for a week' } })
    expect(done.json.status).toBe('DONE')
    const log = await prisma.adminAction.findUniqueOrThrow({ where: { id: done.json.id } })
    expect(log).toMatchObject({ adminId: admin.id, action: 'pause_business', targetId: v.id, reason: 'Guests report it shut for a week' })

    // Admin powers on any other route work the same way.
    const body = { title: `Negril recovery ${v.id}`, city: 'NEGRIL', body: 'Rebuilding after Hurricane Melissa', goalPoints: 100000, unitPoints: 500, unitLabel: 'One meal for a family' }
    const bare = await call(createCause, { token: t, body })
    expect(bare.json.code).toBe('REASON_REQUIRED')
    expect(await prisma.cause.count({ where: { title: body.title } })).toBe(0)
    expect((await call(createCause, { token: t, body, headers: reason('Approved by Joshua for launch') })).status).toBe(201)
    expect(await prisma.cause.count({ where: { title: body.title } })).toBe(1)
    expect(await prisma.adminAction.count({ where: { adminId: admin.id, action: 'POST /api/test', reason: 'Approved by Joshua for launch' } })).toBe(1)
  })

  it('Removing a business and refunds over US$500 need a second admin.', async () => {
    const [a1, a2] = [await makeUser({ role: 'ADMIN' }), await makeUser({ role: 'ADMIN' })]
    const [t1, t2] = [await signIn(a1), await signIn(a2)]
    const v = await makeVendor()

    const removal = await call(adminAct, { token: t1, body: { action: 'remove_business', targetId: v.id, reason: 'Fake listing, confirmed by visit' } })
    expect(removal.status).toBe(202)
    expect(removal.json.status).toBe('PENDING')
    expect((await prisma.vendor.findUniqueOrThrow({ where: { id: v.id } })).state).toBe('LIVE')
    const self = await call(decide, { token: t1, params: { id: removal.json.id }, body: { approve: true, reason: 'Approving my own' } })
    expect(self.json.code).toBe('SECOND_ADMIN_REQUIRED')
    expect((await call(decide, { token: t2, params: { id: removal.json.id }, body: { approve: true, reason: 'Agree with the visit notes' } })).json.status).toBe('DONE')
    expect((await prisma.vendor.findUniqueOrThrow({ where: { id: v.id } })).state).toBe('REMOVED')

    const guest = await makeUser({ wallet: 0 })
    const other = await makeVendor()
    const big = await payment(guest.id, other.id, 600)
    const bigRefund = await call(adminAct, { token: t1, body: { action: 'refund_payment', targetId: big.id, reason: 'Charged twice', data: { amountCents: 60000 } } })
    expect(bigRefund.json.status).toBe('PENDING')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })).walletBalance).toBe(0)
    await call(decide, { token: t2, params: { id: bigRefund.json.id }, body: { approve: true, reason: 'Duplicate confirmed' } })
    expect((await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })).walletBalance).toBe(600)

    const small = await payment(guest.id, other.id, 20)
    const smallRefund = await call(adminAct, { token: t1, body: { action: 'refund_payment', targetId: small.id, reason: 'Item never served', data: { amountCents: 2000 } } })
    expect(smallRefund.json.status).toBe('DONE')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })).walletBalance).toBe(620)
  })

  it('Admin accounts can\'t change money records directly or pay themselves.', async () => {
    const admin = await makeUser({ role: 'ADMIN', wallet: 0 })
    const t = await signIn(admin)
    // No route writes a money record by hand.
    expect((transactions as Record<string, unknown>).POST).toBeUndefined()
    expect((transactions as Record<string, unknown>).PATCH).toBeUndefined()

    // Refunding their own payment, or one at a business they belong to.
    const v = await makeVendor()
    const own = await payment(admin.id, v.id, 50)
    expect((await call(adminAct, { token: t, body: { action: 'refund_payment', targetId: own.id, reason: 'Testing refunds', data: { amountCents: 5000 } } })).json.code).toBe('SELF_ACTION')
    const mine = await makeVendor()
    await addMember(mine.id, admin.id, 'OWNER')
    const guest = await makeUser()
    const atMine = await payment(guest.id, mine.id, 30)
    expect((await call(adminAct, { token: t, body: { action: 'refund_payment', targetId: atMine.id, reason: 'Goodwill', data: { amountCents: 3000 } } })).json.code).toBe('SELF_ACTION')
    // Points for themselves.
    expect((await call(adminAct, { token: t, body: { action: 'adjust_points', targetId: admin.id, reason: 'Bonus', data: { points: 5000 } } })).json.code).toBe('SELF_ACTION')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: admin.id } })).walletBalance).toBe(0)
    // Points for a guest are a new, reasoned ledger line.
    const ok = await call(adminAct, { token: t, body: { action: 'adjust_points', targetId: guest.id, reason: 'Missed check-in bonus', data: { points: 100 } } })
    expect(ok.json.status).toBe('DONE')
    expect(await prisma.pointsLedger.count({ where: { userId: guest.id, kind: 'adjust', points: 100 } })).toBe(1)
  })
})
