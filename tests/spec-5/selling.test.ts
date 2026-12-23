// Spec 5 · Selling — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { addToTable, holdTicket, payTicket, reserveTable, runTicketJobs, ticketsView, ticketView, refundTicket } from '@/lib/event-tickets'
import { addPromoCode, decideEarlyPayout, requestEarlyPayout } from '@/lib/promoter'
import { createTrip, joinTrip } from '@/lib/trip'
import { addJmDays, jmDay } from '@/lib/jm-time'
import { makeEvent, makeTicketType, makeUser, makeVendor, uid, withPaymentsLive } from '../helpers'

const MIN = 60_000
const DAY = 86_400_000
const wallet = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).walletBalance
const buy = (userId: string, eventId: string, typeId: string, now = new Date(), promoCode?: string) =>
  withPaymentsLive(async () => {
    const held = await holdTicket(userId, eventId, { typeId }, now)
    return held.status === 'HELD' ? payTicket(userId, held.id, { promoCode }, now) : held
  })

describe("Spec 5 · Selling", () => {
  it("500 buyers for the last 20 tickets: exactly 20 held, nothing charged to the rest.", async () => {
    const ev = await makeEvent()
    const type = await makeTicketType(ev.id, { quantity: 1000, taken: 980, priceCents: 3000 })
    const tag = uid()
    await prisma.user.createMany({ data: Array.from({ length: 500 }, (_, i) => ({ name: `Rush ${tag} ${i}`, email: `rush-${tag}-${i}@example.test`, emailVerifiedAt: new Date(), phoneVerifiedAt: new Date(), walletBalance: 100 })) })
    const buyers = await prisma.user.findMany({ where: { email: { startsWith: `rush-${tag}-` } }, select: { id: true } })
    expect(buyers).toHaveLength(500)
    // Their $100 each, as ledger lines (Spec 1: a balance is the sum of its lines).
    await prisma.moneyLine.createMany({ data: buyers.flatMap(b => [{ account: `wallet:${b.id}`, cents: 10000, kind: 'topup' }, { account: 'eta:wipay', cents: -10000, kind: 'topup' }]) })
    const results = await withPaymentsLive(() => Promise.allSettled(buyers.map(b => holdTicket(b.id, ev.id, { typeId: type.id }))))
    const held = results.filter(r => r.status === 'fulfilled')
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected')
    expect(held).toHaveLength(20)
    expect(refused).toHaveLength(480)
    expect(refused.every(r => r.reason.code === 'SOLD_OUT' && r.reason.extra.waitlist === true)).toBe(true)
    expect(await prisma.ticket.count({ where: { eventId: ev.id, status: 'HELD' } })).toBe(20)
    expect((await prisma.ticketType.findUniqueOrThrow({ where: { id: type.id } })).taken).toBe(1000)
    // Nobody was charged anything for a hold, let alone a refusal.
    const balances = await prisma.user.findMany({ where: { id: { in: buyers.map(b => b.id) } }, select: { walletBalance: true } })
    expect(balances.every(b => b.walletBalance === 100)).toBe(true)
    expect(await prisma.transaction.count({ where: { userId: { in: buyers.map(b => b.id) } } })).toBe(0)
    expect((await ticketsView(ev.id, null))!.soldOut).toBe(true)
  }, 180_000)

  it("A hold that runs out puts the tickets back on sale and charges nothing.", async () => {
    const ev = await makeEvent()
    const type = await makeTicketType(ev.id, { quantity: 1 })
    const a = await makeUser({ wallet: 100 })
    const now = new Date()
    const held = await withPaymentsLive(() => holdTicket(a.id, ev.id, { typeId: type.id }, now))
    expect(held.status).toBe('HELD')
    expect(held.holdUntil!.getTime() - now.getTime()).toBe(10 * MIN)
    // Someone else can't get it while it's held.
    const b = await makeUser({ wallet: 100 })
    await expect(withPaymentsLive(() => holdTicket(b.id, ev.id, { typeId: type.id }, now))).rejects.toMatchObject({ code: 'SOLD_OUT' })
    // Ten minutes pass.
    const later = new Date(now.getTime() + 11 * MIN)
    expect((await runTicketJobs(later)).released).toBeGreaterThanOrEqual(1)
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: held.id } })).status).toBe('RELEASED')
    expect((await prisma.ticketType.findUniqueOrThrow({ where: { id: type.id } })).taken).toBe(0)
    await expect(withPaymentsLive(() => payTicket(a.id, held.id, {}, later))).rejects.toMatchObject({ code: 'HOLD_EXPIRED' })
    expect(await wallet(a.id)).toBe(100)
    expect(await prisma.transaction.count({ where: { userId: a.id } })).toBe(0)
    // Back on sale.
    const t = await buy(b.id, ev.id, type.id, later)
    expect(t.status).toBe('CONFIRMED')
  })

  it("Early bird stops at its date or count; Insider early access lets only Insider and Yaadie buy before its time.", async () => {
    const now = new Date()
    // By count.
    const ev = await makeEvent()
    const early = await makeTicketType(ev.id, { kind: 'EARLY_BIRD', name: 'Early bird', priceCents: 2000, quantity: 2, salesEnd: new Date(now.getTime() + DAY) })
    await makeTicketType(ev.id, { priceCents: 3000 })
    const [u1, u2, u3] = [await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 })]
    await buy(u1.id, ev.id, early.id, now)
    await buy(u2.id, ev.id, early.id, now)
    await expect(withPaymentsLive(() => holdTicket(u3.id, ev.id, { typeId: early.id }, now))).rejects.toMatchObject({ code: 'SOLD_OUT' })
    const view = await ticketsView(ev.id, null, now)
    expect(view!.types.map(t => t.name)).toEqual(['General']) // it disappears
    // By date.
    const ev2 = await makeEvent()
    const early2 = await makeTicketType(ev2.id, { kind: 'EARLY_BIRD', priceCents: 2000, quantity: 100, salesEnd: new Date(now.getTime() + DAY) })
    await expect(withPaymentsLive(() => holdTicket(u3.id, ev2.id, { typeId: early2.id }, new Date(now.getTime() + DAY + MIN)))).rejects.toMatchObject({ code: 'NOT_ON_SALE' })
    expect((await ticketsView(ev2.id, null, new Date(now.getTime() + DAY + MIN)))!.types).toHaveLength(0)

    // Insider early access.
    const ev3 = await makeEvent({ earlyAccessUntil: new Date(now.getTime() + DAY) })
    const gen = await makeTicketType(ev3.id)
    const visitor = await makeUser({ wallet: 100 })
    const explorer = await makeUser({ wallet: 100 })
    const insider = await makeUser({ wallet: 100 })
    const yaadie = await makeUser({ wallet: 100 })
    await prisma.pointsLedger.create({ data: { userId: explorer.id, points: 500, kind: 'opening_lifetime', reason: 'opening_lifetime', sourceId: `o-${explorer.id}` } })
    await (await import('@/lib/points-ledger')).syncPoints(prisma, explorer.id)
    await prisma.pointsLedger.create({ data: { userId: insider.id, points: 2000, kind: 'opening_lifetime', reason: 'opening_lifetime', sourceId: `o-${insider.id}` } })
    await (await import('@/lib/points-ledger')).syncPoints(prisma, insider.id)
    await prisma.pointsLedger.create({ data: { userId: yaadie.id, points: 6000, kind: 'opening_lifetime', reason: 'opening_lifetime', sourceId: `o-${yaadie.id}` } })
    await (await import('@/lib/points-ledger')).syncPoints(prisma, yaadie.id)
    await expect(withPaymentsLive(() => holdTicket(visitor.id, ev3.id, { typeId: gen.id }, now))).rejects.toMatchObject({ code: 'EARLY_ACCESS' })
    await expect(withPaymentsLive(() => holdTicket(explorer.id, ev3.id, { typeId: gen.id }, now))).rejects.toMatchObject({ code: 'EARLY_ACCESS' })
    expect((await buy(insider.id, ev3.id, gen.id, now)).status).toBe('CONFIRMED')
    expect((await buy(yaadie.id, ev3.id, gen.id, now)).status).toBe('CONFIRMED')
    // After its time, everyone.
    expect((await buy(visitor.id, ev3.id, gen.id, new Date(now.getTime() + DAY + MIN))).status).toBe('CONFIRMED')
  })

  it("An account can hold only one ticket per event, across all ticket types and orders.", async () => {
    const ev = await makeEvent()
    const gen = await makeTicketType(ev.id)
    const vip = await makeTicketType(ev.id, { kind: 'VIP', priceCents: 8000, rank: 1 })
    const u = await makeUser({ wallet: 200 })
    await buy(u.id, ev.id, gen.id)
    await expect(withPaymentsLive(() => holdTicket(u.id, ev.id, { typeId: vip.id }))).rejects.toMatchObject({ code: 'ONE_PER_EVENT' })
    await expect(withPaymentsLive(() => holdTicket(u.id, ev.id, { typeId: gen.id }))).rejects.toMatchObject({ code: 'ONE_PER_EVENT' })
    // Two orders racing for different types: one lands.
    const v = await makeUser({ wallet: 200 })
    const race = await withPaymentsLive(() => Promise.allSettled([holdTicket(v.id, ev.id, { typeId: gen.id }), holdTicket(v.id, ev.id, { typeId: vip.id }), holdTicket(v.id, ev.id, { typeId: gen.id })]))
    expect(race.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(await prisma.ticket.count({ where: { eventId: ev.id, userId: v.id, status: { in: ['HELD', 'CONFIRMED', 'USED'] } } })).toBe(1)
    // Nothing leaked from the losing orders.
    const types = await prisma.ticketType.findMany({ where: { eventId: ev.id } })
    expect(types.reduce((s, t) => s + t.taken, 0)).toBe(2)
  })

  it("The amount taken from the wallet equals the ticket prices minus any promo code, with nothing added.", async () => {
    const owner = await makeUser()
    const promoter = await makeVendor({ ownerId: owner.id, state: 'LIVE' })
    const ev = await makeEvent({ vendorId: promoter.id })
    const gen = await makeTicketType(ev.id, { priceCents: 3000 })
    const vip = await makeTicketType(ev.id, { kind: 'VIP', priceCents: 8000 })
    await addPromoCode(promoter.id, ev.id, { code: 'yaad10', percentBps: 1000, typeIds: [gen.id], maxUses: 1 })
    await addPromoCode(promoter.id, ev.id, { code: 'FIVE', amountCents: 500 })
    // No code: the price, nothing added.
    const a = await makeUser({ wallet: 100 })
    const ta = await buy(a.id, ev.id, vip.id)
    expect(ta.paidCents).toBe(8000)
    expect(await wallet(a.id)).toBeCloseTo(20, 10)
    const txa = await prisma.transaction.findUniqueOrThrow({ where: { id: ta.transactionId! } })
    expect(txa.amount).toBe(80)
    expect(txa.fees).toBe(0)
    // 10% off General.
    const b = await makeUser({ wallet: 100 })
    const tb = await buy(b.id, ev.id, gen.id, new Date(), 'YAAD10')
    expect(tb.paidCents).toBe(2700)
    expect(tb.discountCents).toBe(300)
    expect(await wallet(b.id)).toBeCloseTo(73, 10)
    // The code is used up; it doesn't apply to VIP.
    const c = await makeUser({ wallet: 100 })
    await expect(buy(c.id, ev.id, gen.id, new Date(), 'YAAD10')).rejects.toMatchObject({ code: 'PROMO_USED_UP' })
    expect(await wallet(c.id)).toBe(100) // a failed payment takes nothing
    const d = await makeUser({ wallet: 100 })
    await expect(buy(d.id, ev.id, vip.id, new Date(), 'YAAD10')).rejects.toMatchObject({ code: 'BAD_PROMO' })
    // An amount off.
    const e = await makeUser({ wallet: 100 })
    expect((await buy(e.id, ev.id, vip.id, new Date(), 'five')).paidCents).toBe(7500)
    expect(await wallet(e.id)).toBeCloseTo(25, 10)
  })

  it("A table reservation adds its crew to the table, and each ticket holder on it sees the table on their ticket.", async () => {
    const host = await makeUser({ wallet: 600 })
    const friend = await makeUser({ wallet: 100 })
    const stranger = await makeUser({ wallet: 100 })
    const ev = await makeEvent()
    const trip = await createTrip(host.id, { city: 'NEGRIL', start: addJmDays(jmDay(), 3), end: addJmDays(jmDay(), 8) })
    await joinTrip(friend.id, trip.linkCode!)
    const entry = await makeTicketType(ev.id, { priceCents: 3000 })
    const tableType = await makeTicketType(ev.id, { kind: 'TABLE', name: 'Table for 6 with a bottle', priceCents: 45000, quantity: 5, tableSize: 6 })
    const table = await withPaymentsLive(() => reserveTable(host.id, ev.id, tableType.id))
    expect(table.paidCents).toBe(45000)
    expect(await wallet(host.id)).toBeCloseTo(150, 10)
    await expect(addToTable(host.id, table.id, [stranger.id])).rejects.toMatchObject({ code: 'NOT_CREW' })
    const updated = await addToTable(host.id, table.id, [friend.id])
    expect(updated.members).toEqual([friend.id])
    // Everyone buys their own entry; the table shows on their ticket once they do.
    const tf = await buy(friend.id, ev.id, entry.id)
    const th = await buy(host.id, ev.id, entry.id)
    expect((await ticketView(friend.id, tf.id))!.table).toMatchObject({ name: 'Table for 6 with a bottle', owner: false })
    expect((await ticketView(host.id, th.id))!.table).toMatchObject({ name: 'Table for 6 with a bottle', owner: true })
    const ts = await buy(stranger.id, ev.id, entry.id)
    expect((await ticketView(stranger.id, ts.id))!.table).toBeNull()
  })

  it("Early payouts never exceed 50% of a promoter's sales for that event.", async () => {
    const owner = await makeUser()
    const admin = await makeUser({ role: 'ADMIN' })
    const promoter = await makeVendor({ ownerId: owner.id, state: 'LIVE' })
    const ev = await makeEvent({ vendorId: promoter.id, refundRule: 'DAYS_7', startAt: new Date(Date.now() + 20 * DAY) })
    const gen = await makeTicketType(ev.id, { priceCents: 3000 })
    const buyers = []
    for (let i = 0; i < 10; i++) { const u = await makeUser({ wallet: 50 }); buyers.push(await buy(u.id, ev.id, gen.id)) }
    // Sales $300: up to $150 early.
    await expect(requestEarlyPayout(promoter.id, ev.id, 15001)).rejects.toMatchObject({ code: 'OVER_CAP' })
    const first = await requestEarlyPayout(promoter.id, ev.id, 10000)
    await expect(requestEarlyPayout(promoter.id, ev.id, 6000)).rejects.toMatchObject({ code: 'OVER_CAP', extra: { maxCents: 5000 } })
    const second = await requestEarlyPayout(promoter.id, ev.id, 5000)
    // Racing requests can't add up past the cap either.
    const race = await Promise.allSettled([requestEarlyPayout(promoter.id, ev.id, 1), requestEarlyPayout(promoter.id, ev.id, 1)])
    expect(race.every(r => r.status === 'rejected')).toBe(true)
    await decideEarlyPayout(admin.id, first.id, true)
    // Refunds bring sales down to $210: half is $105, so the second can't be approved now.
    for (const t of buyers.slice(0, 3)) await refundTicket(t.id, 'refund')
    await expect(decideEarlyPayout(admin.id, second.id, true)).rejects.toMatchObject({ code: 'OVER_CAP' })
    const approved = await prisma.earlyPayout.aggregate({ where: { eventId: ev.id, status: 'APPROVED' }, _sum: { amountCents: true } })
    expect(approved._sum.amountCents).toBe(10000)
    expect(approved._sum.amountCents!).toBeLessThanOrEqual(21000 / 2)
  })
})
