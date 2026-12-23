// Spec 6 · Privacy and closing — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { ticketCode } from '@/lib/tickets'
import { wipeClosedAccounts } from '@/lib/account'
import { createTrip } from '@/lib/travel-trips'
import { addJmDays, jmDay } from '@/lib/jm-time'
import { POST as exportData } from '@/app/api/account/export/route'
import { GET as download } from '@/app/api/account/data/[id]/route'
import { GET as closePreview, POST as close } from '@/app/api/account/close/route'
import { POST as stepUpOptions } from '@/app/api/auth/step-up/options/route'
import { POST as stepUpVerify } from '@/app/api/auth/step-up/verify/route'
import { GET as me } from '@/app/api/users/me/route'
import { GET as vendorDetail } from '@/app/api/vendors/[id]/route'
import { call, lastCodeTo, lastEmailTo, makeEvent, makeUser, makeVendor, signIn } from '../helpers'

async function closeWithStepUp(token: string, email: string) {
  await call(stepUpOptions, { token, body: { purpose: 'close_account' } })
  const step = (await call(stepUpVerify, { token, body: { purpose: 'close_account', code: lastCodeTo(email) } })).json.stepUpToken
  return call(close, { token, body: {}, headers: { 'x-step-up': step } })
}

describe('Spec 6 · Privacy and closing', () => {
  it('Download my data includes every kind of record listed.', async () => {
    const u = await makeUser()
    const vendor = await makeVendor()
    const event = await makeEvent()
    await createTrip(u.id, { city: 'NEGRIL', start: addJmDays(jmDay(), 5), end: addJmDays(jmDay(), 8) })
    await prisma.booking.create({ data: { userId: u.id, vendorId: vendor.id, date: new Date(Date.now() + 6 * 86_400_000), totalPrice: 40 } })
    await prisma.ticket.create({ data: { userId: u.id, eventId: event.id, quantity: 1, unitPrice: 15, totalPrice: 15, code: ticketCode() } })
    await prisma.transaction.create({ data: { userId: u.id, vendorId: vendor.id, amount: 12, type: 'PAYMENT', status: 'COMPLETED' } })
    await prisma.pointsLedger.create({ data: { userId: u.id, points: 24, kind: 'earn', reason: 'payment' } })
    await (await import('@/lib/points-ledger')).syncPoints(prisma, u.id)
    const t = await signIn(u)
    const r = await call(exportData, { token: t, body: {} })
    expect(r.status).toBe(200)
    expect(lastEmailTo(u.email)?.subject).toMatch(/data is ready/)
    const file = (await call(download, { token: t, params: { id: r.json.id } })).json
    // Account, trips, bookings, tickets, payments and points.
    expect(file.account.email).toBe(u.email)
    expect(file.account.password).toBeUndefined()
    expect(file.trips).toHaveLength(1)
    expect(file.bookings).toHaveLength(1)
    expect(file.tickets).toHaveLength(1)
    expect(file.payments).toHaveLength(1)
    expect(file.points.ledger).toHaveLength(1)
    // Only its owner can download it.
    expect((await call(download, { token: await signIn(await makeUser()), params: { id: r.json.id } })).status).toBe(404)
  })

  it('Closing refunds the wallet and cancels future bookings and tickets under their rules before anything else.', async () => {
    const u = await makeUser({ wallet: 50, phoneVerified: true })
    const vendor = await makeVendor()
    const farEvent = await makeEvent({ startAt: new Date(Date.now() + 10 * 86_400_000) })
    const soonEvent = await makeEvent({ startAt: new Date(Date.now() + 30 * 3_600_000) })
    const far = await prisma.ticket.create({ data: { userId: u.id, eventId: farEvent.id, quantity: 1, unitPrice: 20, totalPrice: 20, code: ticketCode() } })
    // 30 hours out: half back under the standard rule.
    const soon = await prisma.ticket.create({ data: { userId: u.id, eventId: soonEvent.id, quantity: 1, unitPrice: 10, totalPrice: 10, code: ticketCode() } })
    const booking = await prisma.booking.create({ data: { userId: u.id, vendorId: vendor.id, date: new Date(Date.now() + 9 * 86_400_000), totalPrice: 30, status: 'CONFIRMED' } })
    const t = await signIn(u)
    const preview = (await call(closePreview, { token: t })).json
    expect(preview.walletCents).toBe(5000)
    expect(preview.tickets.map((x: { refundCents: number }) => x.refundCents).sort((a: number, b: number) => a - b)).toEqual([500, 2000])
    expect(preview.bookings[0].refundCents).toBe(3000)

    const r = await closeWithStepUp(t, u.email)
    expect(r.status).toBe(200)
    // Cancelled under their rules first, so their refunds reach the card too: 50 + 20 + 5 + 30.
    expect(r.json.refundedCents).toBe(10500)
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: far.id } })).status).toBe('CANCELLED')
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: soon.id } })).refundAmount).toBe(5)
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe('CANCELLED')
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(after.walletBalance).toBe(0)
    expect(after.closedAt).not.toBeNull()
    const cardRefund = await prisma.transaction.findFirstOrThrow({ where: { userId: u.id, type: 'REFUND', rail: 'card' } })
    expect(cardRefund.amount).toBe(105)
    // The refund to the card comes after every booking and ticket refund.
    const walletRefunds = await prisma.transaction.findMany({ where: { userId: u.id, type: 'REFUND', rail: 'ETA Wallet' } })
    expect(walletRefunds.every(w => w.createdAt <= cardRefund.createdAt)).toBe(true)
    // Signed out everywhere.
    expect((await call(me, { token: t })).status).toBe(401)
  })

  it('Personal details are wiped after 30 days; payment records stay without a name.', async () => {
    const u = await makeUser({ name: 'Jordan Rivers' })
    const vendor = await makeVendor()
    const payment = await prisma.transaction.create({ data: { userId: u.id, vendorId: vendor.id, amount: 12, type: 'PAYMENT', status: 'COMPLETED' } })
    await closeWithStepUp(await signIn(u), u.email)
    // Day 29: still there (and signing in would reopen it).
    await prisma.user.update({ where: { id: u.id }, data: { closedAt: new Date(Date.now() - 29 * 86_400_000) } })
    await wipeClosedAccounts()
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).name).toBe('Jordan Rivers')
    // Day 31: wiped.
    await prisma.user.update({ where: { id: u.id }, data: { closedAt: new Date(Date.now() - 31 * 86_400_000) } })
    expect(await wipeClosedAccounts()).toBeGreaterThanOrEqual(1)
    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } })
    expect(after.name).toBe('Former ETA member')
    expect(after.email).not.toBe(u.email)
    expect(after.phone).toBeNull()
    expect(after.avatarUrl).toBeNull()
    expect(after.wipedAt).not.toBeNull()
    const kept = await prisma.transaction.findUniqueOrThrow({ where: { id: payment.id } })
    expect(kept.amount).toBe(12)
    expect(kept.userId).toBe(u.id)
  })

  it('Others only ever see first name, last initial, photo and tier.', async () => {
    const author = await makeUser({ name: 'Maya Alicia Rodriguez' })
    const vendor = await makeVendor()
    await prisma.review.create({ data: { userId: author.id, vendorId: vendor.id, rating: 5, comment: 'Great jerk' } })
    const r = await call(vendorDetail, { token: await signIn(await makeUser()), params: { id: vendor.id } })
    const text = JSON.stringify(r.json)
    expect(text).toContain('Maya R.')
    expect(text).not.toContain('Rodriguez')
    expect(text).not.toContain(author.email)
  })
})
