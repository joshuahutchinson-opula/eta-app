// Spec 7 · Joining and states — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { jmDay } from '@/lib/jm-time'
import { issuePayCode } from '@/lib/biz-pay'
import { payoutHeld } from '@/lib/biz'
import { GET as vendorList } from '@/app/api/vendors/route'
import { GET as vendorDetail } from '@/app/api/vendors/[id]/route'
import { POST as book } from '@/app/api/bookings/route'
import { POST as apply } from '@/app/api/biz/apply/route'
import { PATCH as editListing } from '@/app/api/biz/[id]/route'
import { PUT as bank } from '@/app/api/biz/[id]/bank/route'
import { POST as scan } from '@/app/api/pay/scan/route'
import { POST as acceptAgreement } from '@/app/api/vendor-agreement/accept/route'
import { POST as adminAct } from '@/app/api/biz/admin/actions/route'
import { POST as decide } from '@/app/api/biz/admin/actions/[id]/route'
import { POST as stepUpOptions } from '@/app/api/auth/step-up/options/route'
import { POST as stepUpVerify } from '@/app/api/auth/step-up/verify/route'
import { call, lastCodeTo, makeBookable, makeEvent, makeUser, makeVendor, signIn, withPaymentsLive } from '../helpers'

const inDays = (n: number) => jmDay(new Date(Date.now() + n * 86_400_000))
const HOURS = { mon: [['09:00', '22:00']], tue: [['09:00', '22:00']], wed: [['09:00', '22:00']], thu: [['09:00', '22:00']], fri: [['09:00', '23:00']], sat: [['09:00', '23:00']], sun: [['10:00', '20:00']] }

async function applyAs(token: string, name = 'Miss Lily’s Cook Shop') {
  const r = await call(apply, { token, body: { name, types: ['VENDOR'], category: 'FOOD', city: 'NEGRIL', neighborhood: 'West End', lat: 18.26, lng: -78.36, phone: '+1 876 555 0199', hours: HOURS, photo: 'https://img.example.test/shop.jpg' } })
  expect(r.status).toBe(201)
  return r.json.business.id as string
}

async function bankDetails(token: string, email: string, vendorId: string) {
  await call(stepUpOptions, { token, body: { purpose: 'bank_details' } })
  const step = (await call(stepUpVerify, { token, body: { purpose: 'bank_details', code: lastCodeTo(email) } })).json.stepUpToken
  await call(stepUpOptions, { token, body: { purpose: 'bank_details', preferEmail: true } })
  return call(bank, { method: 'PUT', token, params: { id: vendorId }, headers: { 'x-step-up': step }, body: { accountName: 'Lily Brown', bankName: 'NCB', accountNumber: '123456789', trn: '123-456-789', emailCode: lastCodeTo(email) } })
}

const listed = async (token: string | null, id: string) => JSON.stringify((await call(vendorList, { token, url: 'http://localhost/api/vendors' })).json).includes(id)

describe('Spec 7 · Joining and states', () => {
  it('A business can\'t be seen, paid or booked until it\'s Live.', async () => {
    const owner = await makeUser({ idVerified: true })
    const ownerT = await signIn(owner)
    const id = await applyAs(ownerT)
    await makeBookable(id, { kind: 'TABLE' })
    const guest = await makeUser({ phoneVerified: true, wallet: 100 })
    const guestT = await signIn(guest)

    // Applied: not seen, not bookable, not payable. Its own team can see it.
    expect(await listed(guestT, id)).toBe(false)
    expect((await call(vendorDetail, { token: guestT, params: { id } })).status).toBe(404)
    expect((await call(vendorDetail, { token: ownerT, params: { id } })).status).toBe(200)
    expect((await call(book, { token: guestT, body: { vendorId: id, date: inDays(3), time: '19:00', partySize: 2 } })).json.code).toBe('BUSINESS_NOT_AVAILABLE')
    await withPaymentsLive(async () => {
      await expect(issuePayCode(id, owner.id)).rejects.toThrow()
    })

    // Live: seen, booked and paid.
    await prisma.vendor.update({ where: { id }, data: { state: 'LIVE' } })
    const code = await issuePayCode(id, owner.id)
    expect(await listed(guestT, id)).toBe(true)
    expect((await call(vendorDetail, { token: guestT, params: { id } })).status).toBe(200)
    expect((await call(book, { token: guestT, body: { vendorId: id, date: inDays(3), time: '19:00', partySize: 2 } })).status).toBe(201)
    await withPaymentsLive(async () => {
      expect((await call(scan, { token: guestT, body: { code: code.code } })).status).toBe(200)
      // Back out of Live (a code already on screen stops working too).
      await prisma.vendor.update({ where: { id }, data: { state: 'APPROVED' } })
      expect((await call(scan, { token: guestT, body: { code: code.code } })).json.code).toBe('NOT_PAYABLE')
    })
    expect(await listed(guestT, id)).toBe(false)
  })

  it('Approval needs the owner\'s verified ID, bank details and the accepted agreement.', async () => {
    const owner = await makeUser()
    const ownerT = await signIn(owner)
    const admin = await makeUser({ role: 'ADMIN' })
    const adminT = await signIn(admin)
    const id = await applyAs(ownerT, 'Sunset Shack')
    const approve = () => call(adminAct, { token: adminT, body: { action: 'approve_business', targetId: id, reason: 'Visited, matches the photos' } })

    const first = await approve()
    expect(first.status).toBe(409)
    expect(first.json.error).toMatch(/owner_id/)
    expect(first.json.error).toMatch(/bank_details/)
    expect(first.json.error).toMatch(/agreement/)

    await prisma.user.update({ where: { id: owner.id }, data: { idVerifiedAt: new Date() } })
    expect((await bankDetails(ownerT, owner.email, id)).status).toBe(200)
    expect((await approve()).json.error).toMatch(/agreement/)
    expect((await call(acceptAgreement, { token: ownerT, body: { vendorId: id, typedName: 'Lily Brown' } })).status).toBe(201)

    const ok = await approve()
    expect(ok.status).toBe(200)
    // Approved; it goes live when the set-up checklist is done.
    const v = await prisma.vendor.findUniqueOrThrow({ where: { id } })
    expect(['APPROVED', 'LIVE']).toContain(v.state)
    await call(editListing, { method: 'PATCH', token: ownerT, params: { id }, body: { labels: ['street_food'], priceRange: '$' } })
    expect((await prisma.vendor.findUniqueOrThrow({ where: { id } })).state).toBe('LIVE')
  })

  it('Paused hides the business and stops new bookings, while existing bookings and earned payouts continue (unless under fraud review).', async () => {
    const admin = await makeUser({ role: 'ADMIN' })
    const adminT = await signIn(admin)
    const v = await makeVendor()
    await makeBookable(v.id, { kind: 'TABLE' })
    const guest = await makeUser()
    const guestT = await signIn(guest)
    const existing = await prisma.booking.create({ data: { userId: guest.id, vendorId: v.id, date: new Date(Date.now() + 4 * 86_400_000), totalPrice: 0, status: 'CONFIRMED' } })

    const paused = await call(adminAct, { token: adminT, body: { action: 'pause_business', targetId: v.id, reason: '3 complaints about closing early' } })
    expect(paused.json.status).toBe('DONE')
    expect(await listed(guestT, v.id)).toBe(false)
    expect((await call(vendorDetail, { token: guestT, params: { id: v.id } })).status).toBe(404)
    expect((await call(book, { token: guestT, body: { vendorId: v.id, date: inDays(5), time: '19:00', partySize: 2 } })).json.code).toBe('BUSINESS_NOT_AVAILABLE')
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: existing.id } })).status).toBe('CONFIRMED')
    expect(payoutHeld(await prisma.vendor.findUniqueOrThrow({ where: { id: v.id } }))).toBe(false)

    // Under fraud review, earned payouts wait too.
    await call(adminAct, { token: adminT, body: { action: 'unpause_business', targetId: v.id, reason: 'Owner fixed the hours' } })
    await call(adminAct, { token: adminT, body: { action: 'pause_business', targetId: v.id, reason: 'Card testing pattern', data: { fraud: true } } })
    expect(payoutHeld(await prisma.vendor.findUniqueOrThrow({ where: { id: v.id } }))).toBe(true)
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: existing.id } })).status).toBe('CONFIRMED')
  })

  it('Removing a business refunds future bookings and tickets in full.', async () => {
    const [a1, a2] = [await makeUser({ role: 'ADMIN' }), await makeUser({ role: 'ADMIN' })]
    const v = await makeVendor()
    const guest = await makeUser({ wallet: 0 })
    const booking = await prisma.booking.create({ data: { userId: guest.id, vendorId: v.id, date: new Date(Date.now() + 6 * 86_400_000), totalPrice: 40, status: 'CONFIRMED' } })
    // Paid in full; a strict rule would normally refund nothing this close.
    await prisma.transaction.create({ data: { userId: guest.id, vendorId: v.id, bookingId: booking.id, amount: 40, type: 'PAYMENT', status: 'COMPLETED', rail: 'ETA Wallet' } })
    const event = await makeEvent({ vendorId: v.id })
    const ticket = await prisma.ticket.create({ data: { userId: guest.id, eventId: event.id, quantity: 1, unitPrice: 25, totalPrice: 25, code: `T-${booking.id}`, status: 'CONFIRMED' } as never })
    const past = await prisma.booking.create({ data: { userId: guest.id, vendorId: v.id, date: new Date(Date.now() - 86_400_000), totalPrice: 10, status: 'COMPLETED' } })

    const asked = await call(adminAct, { token: await signIn(a1), body: { action: 'remove_business', targetId: v.id, reason: 'Repeated safety reports' } })
    expect(asked.json.status).toBe('PENDING')
    const done = await call(decide, { token: await signIn(a2), params: { id: asked.json.id }, body: { approve: true, reason: 'Agree, reports confirmed' } })
    expect(done.json.status).toBe('DONE')

    expect((await prisma.vendor.findUniqueOrThrow({ where: { id: v.id } })).state).toBe('REMOVED')
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).toMatchObject({ status: 'CANCELLED', refundAmount: 40 })
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe('CANCELLED')
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: past.id } })).status).toBe('COMPLETED')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: guest.id } })).walletBalance).toBe(65)
  })
})
