// Spec 5 · Waitlist — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { expireOffers, holdTicket, joinWaitlist, payTicket, requestRefund, sellBack } from '@/lib/event-tickets'
import { makeEvent, makeTicketType, makeUser, withPaymentsLive } from '../helpers'

const MIN = 60_000
const DAY = 86_400_000
const hold = (userId: string, eventId: string, typeId: string, now: Date) => withPaymentsLive(() => holdTicket(userId, eventId, { typeId }, now))
const entry = (eventId: string, userId: string) => prisma.eventWaitlist.findUniqueOrThrow({ where: { eventId_userId: { eventId, userId } } })

describe("Spec 5 · Waitlist", () => {
  it("A returned ticket goes to the first person on the waitlist for 15 minutes, then the next.", async () => {
    const now = new Date()
    const ev = await makeEvent({ refundRule: 'DAYS_7', startAt: new Date(now.getTime() + 20 * DAY) })
    const type = await makeTicketType(ev.id, { quantity: 1, priceCents: 3000 })
    const [a, b, c, d] = [await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 }), await makeUser({ wallet: 100 })]
    const ta = await withPaymentsLive(async () => payTicket(a.id, (await holdTicket(a.id, ev.id, { typeId: type.id }, now)).id, {}, now))
    // Not before it's sold out... it is now.
    await expect(hold(b.id, ev.id, type.id, now)).rejects.toMatchObject({ code: 'SOLD_OUT', extra: { waitlist: true } })
    await joinWaitlist(b.id, ev.id, new Date(now.getTime() + 1000))
    await joinWaitlist(c.id, ev.id, new Date(now.getTime() + 2000))

    // A refund returns the ticket: B, first in line, gets 15 minutes.
    const t1 = new Date(now.getTime() + 5 * MIN)
    await requestRefund(a.id, ta.id, t1)
    const eb = await entry(ev.id, b.id)
    expect(eb.status).toBe('OFFERED')
    expect(eb.offerUntil!.getTime()).toBe(t1.getTime() + 15 * MIN)
    expect(await prisma.notificationLog.count({ where: { userId: b.id, key: { startsWith: `waitlist:${eb.id}:` } } })).toBe(1)
    expect((await entry(ev.id, c.id)).status).toBe('WAITING')
    // Nobody else can take it meanwhile: not C, not someone off the list.
    await expect(hold(c.id, ev.id, type.id, new Date(t1.getTime() + MIN))).rejects.toMatchObject({ code: 'SOLD_OUT' })
    await expect(hold(d.id, ev.id, type.id, new Date(t1.getTime() + MIN))).rejects.toMatchObject({ code: 'SOLD_OUT' })

    // B lets the 15 minutes pass: it goes to C.
    const t2 = new Date(t1.getTime() + 16 * MIN)
    await expireOffers(t2)
    expect((await entry(ev.id, b.id)).status).toBe('PASSED')
    const ec = await entry(ev.id, c.id)
    expect(ec.status).toBe('OFFERED')
    expect(ec.offerUntil!.getTime()).toBe(t2.getTime() + 15 * MIN)
    await expect(hold(b.id, ev.id, type.id, new Date(t2.getTime() + MIN))).rejects.toMatchObject({ code: 'SOLD_OUT' })
    const hc = await hold(c.id, ev.id, type.id, new Date(t2.getTime() + MIN))
    await withPaymentsLive(() => payTicket(c.id, hc.id, {}, new Date(t2.getTime() + 2 * MIN)))
    expect((await entry(ev.id, c.id)).status).toBe('BOUGHT')
    expect((await prisma.ticketType.findUniqueOrThrow({ where: { id: type.id } }))).toMatchObject({ taken: 1, reserved: 0 })

    // A sold-back ticket goes to the waitlist first too.
    const t3 = new Date(t2.getTime() + 10 * MIN)
    await joinWaitlist(d.id, ev.id, t3)
    await sellBack(c.id, hc.id, t3)
    expect((await entry(ev.id, d.id)).status).toBe('OFFERED')
    const e = await makeUser({ wallet: 100 })
    await expect(hold(e.id, ev.id, type.id, new Date(t3.getTime() + MIN))).rejects.toMatchObject({ code: 'SOLD_OUT' })
    const hd = await hold(d.id, ev.id, type.id, new Date(t3.getTime() + MIN))
    await withPaymentsLive(() => payTicket(d.id, hd.id, {}, new Date(t3.getTime() + 2 * MIN)))
    expect((await prisma.ticket.findUniqueOrThrow({ where: { id: hc.id } })).status).toBe('REFUNDED')
    expect((await prisma.user.findUniqueOrThrow({ where: { id: c.id } })).walletBalance).toBeCloseTo(100, 10)
  })
})
