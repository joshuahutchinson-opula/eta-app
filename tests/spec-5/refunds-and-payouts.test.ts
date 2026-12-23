// Spec 5 · Refunds and payouts — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { holdTicket, payTicket, markUnused, refundable, requestRefund, sellBack } from '@/lib/event-tickets'
import { cancelEvent, changeEvent, earnings } from '@/lib/promoter'
import { jmParts } from '@/lib/jm-time'
import { makeEvent, makeTicketType, makeUser, makeVendor, withPaymentsLive } from '../helpers'

const HOUR = 3_600_000
const DAY = 86_400_000
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } })
const buy = (userId: string, eventId: string, typeId: string, now = new Date()) =>
  withPaymentsLive(async () => {
    const held = await holdTicket(userId, eventId, { typeId }, now)
    return payTicket(userId, held.id, {}, now)
  })

describe("Spec 5 · Refunds and payouts", () => {
  it("Each refund rule refunds exactly at the right times, to the wallet, with points taken back.", async () => {
    const now = new Date()
    // Up to 7 days before.
    const start = new Date(now.getTime() + 10 * DAY)
    const week = await makeEvent({ refundRule: 'DAYS_7', startAt: start })
    const wt = await makeTicketType(week.id, { priceCents: 3000 })
    const a = await makeUser({ wallet: 100 })
    const ta = await buy(a.id, week.id, wt.id, now)
    const earned = (await user(a.id)).lifetimePoints
    expect(earned).toBeGreaterThan(0)
    expect(await refundable(ta, new Date(start.getTime() - 7 * DAY - HOUR))).toMatchObject({ ok: true })
    expect(await refundable(ta, new Date(start.getTime() - 7 * DAY + HOUR))).toMatchObject({ ok: false })
    await expect(requestRefund(a.id, ta.id, new Date(start.getTime() - 6 * DAY))).rejects.toMatchObject({ code: 'NO_REFUND' })
    expect(await requestRefund(a.id, ta.id, new Date(start.getTime() - 8 * DAY))).toBe(3000)
    const after = await user(a.id)
    expect(after.walletBalance).toBeCloseTo(100, 10)
    expect(after.lifetimePoints).toBe(0)
    expect(await prisma.transaction.count({ where: { userId: a.id, type: 'REFUND', rail: 'ETA Wallet', amount: 30 } })).toBe(1)
    // Twice: nothing more.
    await expect(requestRefund(a.id, ta.id, new Date(start.getTime() - 8 * DAY))).rejects.toMatchObject({ code: 'NO_REFUND' })
    expect((await user(a.id)).walletBalance).toBeCloseTo(100, 10)

    // Up to 24 hours before.
    const start2 = new Date(now.getTime() + 3 * DAY)
    const day = await makeEvent({ refundRule: 'HOURS_24', startAt: start2 })
    const dt = await makeTicketType(day.id, { priceCents: 2000 })
    const b = await makeUser({ wallet: 100 })
    const tb = await buy(b.id, day.id, dt.id, now)
    await expect(requestRefund(b.id, tb.id, new Date(start2.getTime() - 23 * HOUR))).rejects.toMatchObject({ code: 'NO_REFUND' })
    expect(await requestRefund(b.id, tb.id, new Date(start2.getTime() - 25 * HOUR))).toBe(2000)
    expect((await user(b.id)).walletBalance).toBeCloseTo(100, 10)
    expect((await user(b.id)).lifetimePoints).toBe(0)

    // No refunds.
    const none = await makeEvent({ refundRule: 'NONE', startAt: new Date(now.getTime() + 30 * DAY) })
    const nt = await makeTicketType(none.id)
    const c = await makeUser({ wallet: 100 })
    const tc = await buy(c.id, none.id, nt.id, now)
    await expect(requestRefund(c.id, tc.id, now)).rejects.toMatchObject({ code: 'NO_REFUND' })
    expect((await user(c.id)).walletBalance).toBeCloseTo(70, 10)
  })

  it("Cancelling an event refunds every ticket in full, once, even if the promoter taps twice.", async () => {
    const owner = await makeUser()
    const promoter = await makeVendor({ ownerId: owner.id, state: 'LIVE' })
    const ev = await makeEvent({ vendorId: promoter.id, refundRule: 'NONE' })
    const gen = await makeTicketType(ev.id, { priceCents: 3000 })
    const vip = await makeTicketType(ev.id, { kind: 'VIP', priceCents: 8000 })
    const people = [await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 })]
    await buy(people[0].id, ev.id, gen.id)
    await buy(people[1].id, ev.id, gen.id)
    await buy(people[2].id, ev.id, vip.id)
    const holder = await makeUser({ wallet: 100 })
    const held = await withPaymentsLive(() => holdTicket(holder.id, ev.id, { typeId: gen.id }))
    const taps = await Promise.allSettled([cancelEvent(ev.id), cancelEvent(ev.id)])
    expect(taps.filter(t => t.status === 'fulfilled')).toHaveLength(1)
    expect(taps.find((t): t is PromiseRejectedResult => t.status === 'rejected')!.reason.code).toBe('ALREADY_CANCELLED')
    await expect(cancelEvent(ev.id)).rejects.toMatchObject({ code: 'ALREADY_CANCELLED' })
    for (const p of people) {
      expect((await user(p.id)).walletBalance).toBeCloseTo(100, 10)
      expect((await user(p.id)).lifetimePoints).toBe(0)
      expect(await prisma.transaction.count({ where: { userId: p.id, type: 'REFUND' } })).toBe(1)
    }
    expect(await prisma.ticket.count({ where: { eventId: ev.id, status: 'REFUNDED' } })).toBe(3)
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('RELEASED')
    expect((await user(holder.id)).walletBalance).toBe(100)
    // Guests were told.
    expect(await prisma.notificationLog.count({ where: { key: `event:${ev.id}:cancelled` } })).toBe(3)
    expect((await earnings(ev.id, new Date(Date.now() + 30 * DAY))).dueCents).toBe(0)
  })

  it("A big change offers every guest a refund for 7 days; a small change doesn't.", async () => {
    const owner = await makeUser()
    const promoter = await makeVendor({ ownerId: owner.id, state: 'LIVE' })
    const now = new Date()
    const start = new Date(now.getTime() + 20 * DAY)
    const ev = await makeEvent({ vendorId: promoter.id, refundRule: 'NONE', startAt: start })
    const type = await makeTicketType(ev.id, { priceCents: 3000 })
    const a = await makeUser({ wallet: 100 })
    const b = await makeUser({ wallet: 100 })
    const ta = await buy(a.id, ev.id, type.id, now)
    const tb = await buy(b.id, ev.id, type.id, now)
    // Small: the start moves 30 minutes, a lineup addition. Told, no refund.
    const later = new Date(now.getTime() + 1000)
    const small = await changeEvent(promoter.id, ev.id, { startAt: new Date(start.getTime() + 30 * 60_000), lineupAdded: 'DJ Treasure' }, later)
    expect(small.change!.kind).toBe('SMALL')
    expect(await prisma.notificationLog.count({ where: { key: `event:${ev.id}:change:${small.change!.id}` } })).toBe(2)
    expect(await refundable(ta, later)).toMatchObject({ ok: false })
    // Big: a new date. Every guest can get a refund within 7 days.
    const at = new Date(now.getTime() + 2000)
    const big = await changeEvent(promoter.id, ev.id, { startAt: new Date(start.getTime() + 2 * DAY) }, at)
    expect(big.change!.kind).toBe('BIG')
    expect(big.change!.refundUntil!.getTime()).toBe(at.getTime() + 7 * DAY)
    expect(await prisma.notificationLog.count({ where: { key: `event:${ev.id}:change:${big.change!.id}` } })).toBe(2)
    expect(await refundable(ta, new Date(at.getTime() + 6 * DAY))).toMatchObject({ ok: true })
    expect(await refundable(tb, new Date(at.getTime() + 8 * DAY))).toMatchObject({ ok: false })
    expect(await requestRefund(a.id, ta.id, new Date(at.getTime() + 6 * DAY))).toBe(3000)
    // Doing nothing keeps the ticket.
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: tb.id } })).status).toBe('CONFIRMED')
    // A new venue and a headliner pulling out are big too.
    const v = await changeEvent(promoter.id, ev.id, { venueName: 'Another Beach' }, at)
    expect(v.change!.kind).toBe('BIG')
    const h = await changeEvent(promoter.id, ev.id, { headlinerOut: true }, at)
    expect(h.change!.kind).toBe('BIG')
  })

  it("Sell back refunds the original guest only when the ticket is bought again.", async () => {
    const ev = await makeEvent({ refundRule: 'NONE', sellBack: true })
    const type = await makeTicketType(ev.id, { priceCents: 3000, quantity: 1 })
    const a = await makeUser({ wallet: 100 })
    const ta = await buy(a.id, ev.id, type.id)
    await sellBack(a.id, ta.id)
    // Listed, not yet bought: no refund, and it still scans for them.
    expect((await user(a.id)).walletBalance).toBeCloseTo(70, 10)
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ta.id } })).status).toBe('CONFIRMED')
    // Someone holds it: still no refund.
    const b = await makeUser({ wallet: 100 })
    const hb = await withPaymentsLive(() => holdTicket(b.id, ev.id, { typeId: type.id }))
    expect((await user(a.id)).walletBalance).toBeCloseTo(70, 10)
    // They pay: the original guest gets the full price back, once.
    await withPaymentsLive(() => payTicket(b.id, hb.id))
    expect((await user(a.id)).walletBalance).toBeCloseTo(100, 10)
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: ta.id } })).status).toBe('REFUNDED')
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: hb.id } })).status).toBe('CONFIRMED')
    expect((await user(b.id)).walletBalance).toBeCloseTo(70, 10)
    expect((await prisma.ticketType.findUniqueOrThrow({ where: { id: type.id } })).taken).toBe(1)

    // Nobody buys: they keep it, and an unused ticket isn't refunded.
    const start = new Date(Date.now() + 2 * DAY)
    const ev2 = await makeEvent({ refundRule: 'NONE', sellBack: true, startAt: start, endAt: new Date(start.getTime() + 6 * HOUR) })
    const t2 = await makeTicketType(ev2.id, { quantity: 1 })
    const c = await makeUser({ wallet: 100 })
    const tc = await buy(c.id, ev2.id, t2.id)
    await sellBack(c.id, tc.id)
    await markUnused(new Date(start.getTime() + 7 * HOUR))
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: tc.id } })).status).toBe('UNUSED')
    expect((await user(c.id)).walletBalance).toBeCloseTo(70, 10)
    // Not allowed by the promoter: no sell back.
    const ev3 = await makeEvent({ sellBack: false })
    const t3 = await makeTicketType(ev3.id)
    const d = await makeUser({ wallet: 100 })
    const td = await buy(d.id, ev3.id, t3.id)
    await expect(sellBack(d.id, td.id)).rejects.toMatchObject({ code: 'NO_SELL_BACK' })
  })

  it("The promoter is paid only after the event, 7 days later, minus 5%, and never for refunded tickets.", async () => {
    const owner = await makeUser()
    const promoter = await makeVendor({ ownerId: owner.id, state: 'LIVE' })
    const now = new Date()
    const start = new Date(now.getTime() + 10 * DAY)
    const end = new Date(start.getTime() + 6 * HOUR)
    const ev = await makeEvent({ vendorId: promoter.id, refundRule: 'DAYS_7', startAt: start, endAt: end })
    const type = await makeTicketType(ev.id, { priceCents: 3000 })
    const guests = [await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 })]
    const tickets = []
    for (const g of guests) tickets.push(await buy(g.id, ev.id, type.id, now))
    await requestRefund(guests[0].id, tickets[0].id, now) // refunded: never paid out
    // A checked-in and an unused ticket are both paid for.
    await prisma.ticket.update({ where: { id: tickets[1].id }, data: { status: 'USED', usedAt: start } })
    await markUnused(new Date(end.getTime() + HOUR))
    // Before the event: held by ETA.
    const before = await earnings(ev.id, new Date(start.getTime() - HOUR))
    expect(before).toMatchObject({ state: 'HELD_UNTIL_EVENT', dueCents: 0, grossCents: 6000 })
    // Straight after: still held for 7 days.
    expect(await earnings(ev.id, new Date(end.getTime() + DAY))).toMatchObject({ state: 'HOLDING', dueCents: 0 })
    // Then the next Monday: 2 x $30 minus 5%.
    const due = await earnings(ev.id, new Date(end.getTime() + 15 * DAY))
    expect(due).toMatchObject({ state: 'DUE', grossCents: 6000, feeCents: 300, netCents: 5700, dueCents: 5700 })
    const pay = due.payableAt
    expect(pay.getTime()).toBeGreaterThanOrEqual(end.getTime() + 7 * DAY - DAY)
    expect(pay.getTime()).toBeLessThan(end.getTime() + 15 * DAY)
    expect(jmParts(pay).weekday).toBe(1)
    expect(await earnings(ev.id, new Date(pay.getTime() - 1000))).toMatchObject({ state: 'HOLDING', dueCents: 0 })
  })
})
