// Spec 4 · The plan and splitting — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book, cancelBooking } from '@/lib/booking'
import { decideSplit, payShare, runSplitJobs, splitBooking, SplitError } from '@/lib/splits'
import { claimLines, payPart, runTableSplitJobs, splitView, startTableSplit } from '@/lib/table-split'
import { issuePayCode } from '@/lib/biz-pay'
import { ledgerAddsUp } from '@/lib/ledger'
import { createTrip, joinTrip, plan } from '@/lib/trip'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { makeBookable, makeEvent, makeUser, makeVendor, uid, withPaymentsLive } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)
const HOUR = 3_600_000
const user = (id: string) => prisma.user.findUniqueOrThrow({ where: { id } })
const errCode = (p: Promise<unknown>) => p.then(() => 'OK', (e: unknown) => (e instanceof SplitError ? e.code : String(e)))

/** Jordan's trip with Maya and Dev on it, everyone with their own wallet. */
async function crew(wallets: [number, number, number] = [200, 100, 100]) {
  const jordan = await makeUser({ name: 'Jordan Brown', wallet: wallets[0] })
  const maya = await makeUser({ name: 'Maya Lee', wallet: wallets[1] })
  const dev = await makeUser({ name: 'Dev Shah', wallet: wallets[2] })
  const trip = await createTrip(jordan.id, { city: 'NEGRIL', start: day(10), end: day(13) })
  await joinTrip(maya.id, trip.linkCode!)
  await joinTrip(dev.id, trip.linkCode!)
  return { jordan, maya, dev, trip }
}
/** A table at a vendor whose QR the guests scan, with an optional bill. */
async function table(bill?: { amountCents: number; items?: Array<{ name: string; priceCents: number; qty: number }>; taxCents?: number; serviceCents?: number }) {
  const owner = await makeUser()
  const v = await makeVendor({ ownerId: owner.id })
  const b = bill ? await prisma.bill.create({ data: { vendorId: v.id, createdById: owner.id, amountCents: bill.amountCents, items: bill.items ?? undefined, taxCents: bill.taxCents ?? 0, serviceCents: bill.serviceCents ?? 0 } }) : null
  const { code } = await issuePayCode(v.id, owner.id, b?.id)
  return { v, owner, bill: b, code }
}

describe("Spec 4 · The plan and splitting", () => {
  it("Every booking, ticket and ride lands on the right day for every person on it.", async () => {
    await withPaymentsLive(async () => {
      const jordan = await makeUser({ name: 'Jordan Brown', wallet: 200 })
      const maya = await makeUser({ name: 'Maya Lee' })
      const dev = await makeUser({ name: 'Dev Shah' })
      const trip = await createTrip(jordan.id, { city: 'NEGRIL', start: day(10), end: day(13) })
      await joinTrip(maya.id, trip.linkCode!)
      await joinTrip(dev.id, trip.linkCode!)
      const v = await makeVendor()
      // A crew booking (Jordan books for himself and Maya) on day 2.
      const cruise = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 5000 })
      const crewBooking = await book(jordan.id, { bookableId: cruise.id, day: day(11), time: '19:00', partySize: 2, crewUserIds: [maya.id] })
      // A ride on day 1.
      const ride = await makeBookable(v.id, { kind: 'RIDE', payment: 'PAY_NOW', times: ['14:00'], perPerson: false })
      const rideBooking = await book(jordan.id, { bookableId: ride.id, day: day(10), time: '14:00', partySize: 2, priceCents: 6500 })
      // Dev's own ticket on day 3.
      const ev = await makeEvent({ startAt: jmAt(day(12), '21:00') })
      const ticket = await prisma.ticket.create({ data: { eventId: ev.id, userId: dev.id, quantity: 1, unitPrice: 20, totalPrice: 20, code: `TK${uid()}`, tripId: trip.id } })

      const where = async (userId: string, id: string) => {
        const p = await plan(userId, trip.id)
        for (const d of p.days) { const i = d.booked.find(x => x.id === id); if (i) return { ...i, day: d.day } }
        return null
      }
      // On it: on the right day, with the price, code and QR.
      expect(await where(jordan.id, crewBooking.id)).toMatchObject({ day: day(11), mine: true, priceCents: 10000, qr: `ETA-BK:${crewBooking.code}`, people: ['Jordan', 'Maya'] })
      expect(await where(maya.id, crewBooking.id)).toMatchObject({ day: day(11), mine: true, priceCents: 10000 })
      // Not on it: "Jordan: name", no price.
      const seen = await where(dev.id, crewBooking.id)
      expect(seen).toMatchObject({ day: day(11), mine: false, title: `Jordan: ${cruise.name}` })
      expect(seen).not.toHaveProperty('priceCents')
      expect(await where(jordan.id, rideBooking.id)).toMatchObject({ day: day(10), time: '14:00', priceCents: 6500 })
      expect(await where(dev.id, ticket.id)).toMatchObject({ day: day(12), mine: true, type: 'ticket' })
      // Travel: the last day.
      const p = await plan(jordan.id, trip.id)
      expect(p.days.map(d => d.day)).toEqual([day(10), day(11), day(12), day(13)])
      expect(p.days[3].travel.map(t => t.title)).toContain('Last day')
    })
  })

  it("Split shares add up exactly to the price; each share comes from its payer's wallet and earns that payer's points.", async () => {
    await withPaymentsLive(async () => {
      const { jordan, maya, dev } = await crew()
      const v = await makeVendor()
      const cat = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 10000, perPerson: false })
      // Evenly three ways: $33.34 (the odd cent to the booker), $33.33, $33.33.
      const { booking, shares } = await splitBooking(jordan.id, { bookableId: cat.id, day: day(11), time: '19:00', partySize: 3, mode: 'EVEN', shares: [{ userId: maya.id }, { userId: dev.id }] })
      expect(shares.map(x => x.cents)).toEqual([3334, 3333, 3333])
      expect(shares.reduce((n, x) => n + x.cents, 0)).toBe(10000)
      // The booker's share is paid at once and holds the places.
      expect(booking).toMatchObject({ status: 'CONFIRMED', paidCents: 3334, splitState: 'OPEN' })
      expect((await user(jordan.id)).walletBalance).toBeCloseTo(200 - 33.34, 10)
      // Maya and Dev were asked, then pay their own.
      expect(await prisma.notificationLog.count({ where: { userId: maya.id, key: `share:${booking.id}:${maya.id}`, title: { contains: 'Pay your $33.33 share' } } })).toBe(1)
      await payShare(maya.id, booking.id)
      await payShare(dev.id, booking.id)
      await payShare(dev.id, booking.id) // a second tap pays nothing more
      const b = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id }, include: { shares: true } })
      expect(b).toMatchObject({ paidCents: 10000, splitState: 'DONE' })
      expect((await user(maya.id)).walletBalance).toBeCloseTo(100 - 33.33, 10)
      expect((await user(dev.id)).walletBalance).toBeCloseTo(100 - 33.33, 10)
      // Each payment is the payer's own, to the vendor, and earns that payer's points (pending).
      for (const sh of b.shares) {
        const t = await prisma.transaction.findUniqueOrThrow({ where: { id: sh.transactionId! } })
        expect(t).toMatchObject({ userId: sh.userId, vendorId: v.id, bookingId: booking.id, amountCents: sh.cents })
        const pts = await prisma.pointsLedger.aggregate({ where: { userId: sh.userId, transactionId: t.id }, _sum: { points: true } })
        expect(pts._sum.points).toBe(Math.floor((sh.cents * 2) / 100))
      }
      // By amount: they have to add up exactly.
      const other = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 9000, perPerson: false })
      await expect(splitBooking(jordan.id, { bookableId: other.id, day: day(12), time: '19:00', partySize: 2, mode: 'AMOUNT', shares: [{ userId: jordan.id, cents: 6000 }, { userId: maya.id, cents: 2000 }] })).rejects.toMatchObject({ code: 'SHARES_DONT_ADD_UP' })
      const byAmount = await splitBooking(jordan.id, { bookableId: other.id, day: day(12), time: '19:00', partySize: 2, mode: 'AMOUNT', shares: [{ userId: jordan.id, cents: 6000 }, { userId: maya.id, cents: 3000 }] })
      expect(byAmount.booking.paidCents).toBe(6000)
      // Only with people on the trip.
      const stranger = await makeUser()
      expect(await errCode(splitBooking(jordan.id, { bookableId: other.id, day: day(12), time: '19:30', partySize: 2, mode: 'EVEN', shares: [{ userId: stranger.id }] }))).toBe('NOT_CREW')
      expect((await ledgerAddsUp()).ok).toBe(true)
    })
  })

  it("Unpaid shares at the deadline give the booker Cover the rest or Cancel; Cancel refunds every paid share in full.", async () => {
    await withPaymentsLive(async () => {
      const { jordan, maya, dev } = await crew()
      const v = await makeVendor()
      const cat = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 9000, perPerson: false, rule: 'STRICT' })
      const now = new Date()
      const { booking } = await splitBooking(jordan.id, { bookableId: cat.id, day: day(11), time: '19:00', partySize: 3, mode: 'EVEN', shares: [{ userId: maya.id }, { userId: dev.id }] }, now)
      // Due within 2 hours (the start is days away).
      expect(booking.splitDueAt!.getTime()).toBe(now.getTime() + 2 * HOUR)
      await payShare(maya.id, booking.id)
      expect(await errCode(decideSplit(jordan.id, booking.id, 'CANCEL'))).toBe('NOT_DECIDING')
      // Time's up: Dev didn't pay. The booker is asked, once.
      const later = new Date(now.getTime() + 2 * HOUR + 60_000)
      await runSplitJobs(later)
      await runSplitJobs(later)
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).splitState).toBe('DECIDE')
      const ask = await prisma.notificationLog.findMany({ where: { userId: jordan.id, key: `split:${booking.id}:decide` } })
      expect(ask).toHaveLength(1)
      expect(ask[0].body).toContain('Dev')
      expect(ask[0].body).toContain('Cover the rest')
      expect(await errCode(payShare(dev.id, booking.id, later))).toBe('TIME_UP')
      // Cancel: everyone who paid gets it all back, even under a Strict rule.
      await decideSplit(jordan.id, booking.id, 'CANCEL', later)
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status).toBe('CANCELLED')
      expect((await user(jordan.id)).walletBalance).toBeCloseTo(200, 10)
      expect((await user(maya.id)).walletBalance).toBeCloseTo(100, 10)
      expect((await user(dev.id)).walletBalance).toBeCloseTo(100, 10)
      expect((await user(maya.id)).lifetimePoints).toBe(0)
      expect(await prisma.notificationLog.count({ where: { userId: maya.id, key: `split:${booking.id}:refund:${maya.id}` } })).toBe(1)

      // Cover the rest: the booker pays what's unpaid from their own wallet.
      const two = await splitBooking(jordan.id, { bookableId: cat.id, day: day(12), time: '19:00', partySize: 3, mode: 'EVEN', shares: [{ userId: maya.id }, { userId: dev.id }] }, now)
      await payShare(dev.id, two.booking.id)
      await runSplitJobs(later)
      await decideSplit(jordan.id, two.booking.id, 'COVER', later)
      const covered = await prisma.booking.findUniqueOrThrow({ where: { id: two.booking.id }, include: { shares: true } })
      expect(covered).toMatchObject({ status: 'CONFIRMED', paidCents: 9000, splitState: 'COVERED' })
      expect(covered.shares.find(x => x.kind === 'COVER')).toMatchObject({ userId: jordan.id, cents: 3000, status: 'PAID' })
      expect((await user(jordan.id)).walletBalance).toBeCloseTo(200 - 60, 10)
      expect((await user(maya.id)).walletBalance).toBeCloseTo(100, 10)
      // A choice not made by the start: cancelled, everyone refunded.
      const three = await splitBooking(jordan.id, { bookableId: cat.id, day: day(13), time: '19:00', partySize: 2, mode: 'EVEN', shares: [{ userId: maya.id }] }, now)
      await runSplitJobs(later)
      await runSplitJobs(new Date(three.booking.date.getTime() + 60_000))
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: three.booking.id } })).status).toBe('CANCELLED')
      expect((await user(jordan.id)).walletBalance).toBeCloseTo(200 - 60, 10)
      expect((await ledgerAddsUp()).ok).toBe(true)
    })
  })

  it("No money ever moves from one guest's wallet to another's.", async () => {
    await withPaymentsLive(async () => {
      const { jordan, maya, dev, trip } = await crew([300, 300, 300])
      const v = await makeVendor()
      const cat = await makeBookable(v.id, { payment: 'PAY_NOW', priceCents: 12000, perPerson: false, rule: 'FLEXIBLE' })
      // Shares paid, then the booking cancelled under its rule: each share back to its own wallet.
      const a = await splitBooking(jordan.id, { bookableId: cat.id, day: day(11), time: '19:00', partySize: 3, mode: 'EVEN', shares: [{ userId: maya.id }, { userId: dev.id }] })
      await payShare(maya.id, a.booking.id)
      await payShare(dev.id, a.booking.id)
      await cancelBooking(a.booking.id, 'GUEST', { userId: jordan.id })
      for (const u of [jordan, maya, dev]) expect((await user(u.id)).walletBalance).toBeCloseTo(300, 10)
      // A share left unpaid when Dev leaves the trip: cancelled, and the booker covers it from their own wallet.
      const b = await splitBooking(jordan.id, { bookableId: cat.id, day: day(12), time: '19:00', partySize: 3, mode: 'EVEN', shares: [{ userId: maya.id }, { userId: dev.id }] })
      await payShare(maya.id, b.booking.id)
      const { leaveTrip } = await import('@/lib/trip')
      await leaveTrip(dev.id, trip.id)
      expect((await prisma.booking.findUniqueOrThrow({ where: { id: b.booking.id } })).splitState).toBe('DECIDE')
      await decideSplit(jordan.id, b.booking.id, 'COVER')
      // A table split covered by the person who started it.
      const t = await table({ amountCents: 6000 })
      const sp = await startTableSplit(maya.id, { code: t.code, mode: 'EVEN', people: [jordan.id, dev.id] })
      await payPart(jordan.id, sp.id, { tipCents: 500 })
      await runTableSplitJobs(new Date(Date.now() + 21 * 60_000))

      // Every money line: in any one payment or refund, at most one guest's wallet, and it's that payment's own payer.
      const lines = await prisma.moneyLine.findMany({ where: { OR: [{ account: { startsWith: 'wallet:' } }, { account: { startsWith: 'credit:' } }], transactionId: { not: null } } })
      const byTx = new Map<string, Set<string>>()
      for (const l of lines) {
        const set = byTx.get(l.transactionId!) ?? new Set<string>()
        set.add(l.account.split(':')[1])
        byTx.set(l.transactionId!, set)
      }
      const txs = await prisma.transaction.findMany({ where: { id: { in: Array.from(byTx.keys()) } }, select: { id: true, userId: true } })
      for (const t2 of txs) expect(Array.from(byTx.get(t2.id)!)).toEqual([t2.userId])
      // Dev, who never paid, lost nothing; nobody's wallet went up from someone else's payment.
      expect((await user(dev.id)).walletBalance).toBeCloseTo(300, 10)
      // Maya: her share of the second booking, then the whole table less Jordan's part (her own and Dev's).
      expect((await user(maya.id)).walletBalance).toBeCloseTo(300 - 40 - 40, 10)
      // Jordan: his share and Dev's unpaid share of the second booking, his table part and tip.
      expect((await user(jordan.id)).walletBalance).toBeCloseTo(300 - 40 - 40 - 20 - 5, 10)
      expect((await ledgerAddsUp()).ok).toBe(true)
    })
  })

  it("Pay for what I had: each person is charged exactly their items, plus their even share of shared items and their proportional share of tax and service charge. Every item is paid for once, and the parts add up exactly to the bill.", async () => {
    await withPaymentsLive(async () => {
      const { jordan, maya, dev } = await crew()
      const items = [
        { name: 'Jerk chicken', priceCents: 1500, qty: 1 },
        { name: 'Escovitch fish', priceCents: 1800, qty: 1 },
        { name: 'Bottle of Appleton', priceCents: 4000, qty: 1 },
        { name: 'Festival', priceCents: 300, qty: 3 },
      ]
      // $82 of items, $12.30 tax, $8.20 service: $102.50.
      const t = await table({ amountCents: 10250, items, taxCents: 1230, serviceCents: 820 })
      const sp = await startTableSplit(jordan.id, { code: t.code })
      expect(sp.mode).toBe('ITEMS')
      // Maya scanned too: same split.
      expect((await startTableSplit(maya.id, { code: t.code })).id).toBe(sp.id)
      await claimLines(jordan.id, sp.id, [0, 2])
      // Not every item picked yet: nobody can pay.
      expect(await errCode(payPart(jordan.id, sp.id))).toBe('NOT_ALL_PICKED')
      await claimLines(maya.id, sp.id, [1, 2])
      await claimLines(dev.id, sp.id, [2, 3])
      // The bottle is shared three ways ($13.34 to Jordan, who tapped first; $13.33 each).
      // Items: Jordan 28.34, Maya 31.33, Dev 22.33; tax and service ($20.50) in proportion.
      expect((await splitView(sp.id, jordan.id)).myPartCents).toBe(3543)
      expect((await splitView(sp.id, maya.id)).myPartCents).toBe(3916)
      expect((await splitView(sp.id, dev.id)).myPartCents).toBe(2791)
      expect(3543 + 3916 + 2791).toBe(10250)
      await payPart(jordan.id, sp.id, { tipCents: 500 })
      // Picks are fixed once someone has paid.
      expect(await errCode(claimLines(dev.id, sp.id, [3]))).toBe('PICKS_FIXED')
      expect(await errCode(payPart(jordan.id, sp.id))).toBe('ALREADY_PAID')
      await payPart(maya.id, sp.id)
      expect((await prisma.bill.findUniqueOrThrow({ where: { id: t.bill!.id } })).status).toBe('OPEN')
      await payPart(dev.id, sp.id, { tipCents: 200 })
      // The last part lands: one bill, marked paid; the vendor is told once.
      expect((await prisma.bill.findUniqueOrThrow({ where: { id: t.bill!.id } })).status).toBe('PAID')
      const parts = await prisma.tableSplitPart.findMany({ where: { splitId: sp.id } })
      expect(parts.reduce((n, p) => n + p.cents, 0)).toBe(10250)
      const txs = await prisma.transaction.findMany({ where: { id: { in: parts.map(p => p.transactionId) } } })
      expect(txs.map(x => x.amountCents).sort()).toEqual([2791, 3543, 3916])
      expect(txs.reduce((n, x) => n + (x.tipCents ?? 0), 0)).toBe(700)
      const notes = await prisma.notificationLog.findMany({ where: { userId: t.owner.id, key: { startsWith: `tsplit:${sp.id}:paid` } } })
      expect(notes).toHaveLength(1)
      expect(notes[0].title).toBe('Bill paid: $102.50 + $7 tips')
      expect(await errCode(payPart(dev.id, sp.id))).toBe('CLOSED')
    })
  })

  it("Enter my amount can't go over what's left, and the bill closes only at exactly zero.", async () => {
    await withPaymentsLive(async () => {
      const { jordan, maya, dev } = await crew()
      const t = await table({ amountCents: 5000 })
      const sp = await startTableSplit(jordan.id, { code: t.code })
      expect(sp.mode).toBe('AMOUNT')
      await payPart(jordan.id, sp.id, { cents: 2000 })
      // Everyone sees what's left.
      expect((await splitView(sp.id, maya.id)).leftCents).toBe(3000)
      expect(await errCode(payPart(maya.id, sp.id, { cents: 3001 }))).toBe('TOO_MUCH')
      await payPart(maya.id, sp.id, { cents: 2999 })
      const one = await splitView(sp.id, dev.id)
      expect(one).toMatchObject({ status: 'OPEN', leftCents: 1 })
      expect((await prisma.bill.findUniqueOrThrow({ where: { id: t.bill!.id } })).status).toBe('OPEN')
      await payPart(dev.id, sp.id, { cents: 1 })
      expect(await splitView(sp.id, dev.id)).toMatchObject({ status: 'CLOSED', leftCents: 0 })
      expect((await prisma.bill.findUniqueOrThrow({ where: { id: t.bill!.id } })).status).toBe('PAID')
      // Split evenly, on a total typed in Scan & Pay (no bill).
      const t2 = await table()
      const even = await startTableSplit(jordan.id, { code: t2.code, mode: 'EVEN', totalCents: 1001, people: [maya.id, dev.id] })
      expect((await splitView(even.id, jordan.id)).myPartCents).toBe(334)
      expect((await splitView(even.id, maya.id)).myPartCents).toBe(334)
      expect((await splitView(even.id, dev.id)).myPartCents).toBe(333)
    })
  })

  it("Parts unpaid after 20 minutes are charged to the person who started the split, once.", async () => {
    await withPaymentsLive(async () => {
      const { jordan, maya, dev } = await crew()
      const t = await table({ amountCents: 9000 })
      const now = new Date()
      const sp = await startTableSplit(jordan.id, { code: t.code, mode: 'EVEN', people: [maya.id, dev.id] }, now)
      await payPart(jordan.id, sp.id)
      await payPart(maya.id, sp.id, { tipCents: 300 })
      // 19 minutes: nothing yet.
      await runTableSplitJobs(new Date(now.getTime() + 19 * 60_000))
      expect((await splitView(sp.id, jordan.id)).status).toBe('OPEN')
      // 21 minutes, run twice at once: Jordan pays Dev's $30, once.
      const later = new Date(now.getTime() + 21 * 60_000)
      await Promise.all([runTableSplitJobs(later), runTableSplitJobs(later)])
      await runTableSplitJobs(later)
      const covers = await prisma.tableSplitPart.findMany({ where: { splitId: sp.id, kind: 'COVER' } })
      expect(covers).toHaveLength(1)
      expect(covers[0]).toMatchObject({ userId: jordan.id, cents: 3000 })
      expect((await user(jordan.id)).walletBalance).toBeCloseTo(200 - 30 - 30, 10)
      expect((await user(dev.id)).walletBalance).toBeCloseTo(100, 10)
      expect((await prisma.bill.findUniqueOrThrow({ where: { id: t.bill!.id } })).status).toBe('PAID')
      // Jordan sees who didn't pay; Dev's crew sees it too.
      const note = await prisma.notificationLog.findFirstOrThrow({ where: { userId: jordan.id, key: `tsplit:${sp.id}:covered` } })
      expect(note.body).toBe('Not paid: Dev S.')
      expect(await prisma.notificationLog.count({ where: { userId: dev.id, key: `tsplit:${sp.id}:unpaid:${dev.id}` } })).toBe(1)
      expect(await errCode(payPart(dev.id, sp.id))).toBe('CLOSED')
    })
  })
})
