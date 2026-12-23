// Spec 4 · The plan and splitting — acceptance tests, named exactly as the checklist.
// Split shares and table splits are paid extras: they're built in Stage 9 of
// the launch build (docs/build-notes.md), so those checks wait until then.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book } from '@/lib/booking'
import { createTrip, joinTrip, plan } from '@/lib/trip'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { makeBookable, makeEvent, makeUser, makeVendor, uid, withPaymentsLive } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)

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

  it.todo("Split shares add up exactly to the price; each share comes from its payer's wallet and earns that payer's points.")
  it.todo("Unpaid shares at the deadline give the booker Cover the rest or Cancel; Cancel refunds every paid share in full.")
  it.todo("No money ever moves from one guest's wallet to another's.")
  it.todo("Pay for what I had: each person is charged exactly their items, plus their even share of shared items and their proportional share of tax and service charge. Every item is paid for once, and the parts add up exactly to the bill.")
  it.todo("Enter my amount can't go over what's left, and the bill closes only at exactly zero.")
  it.todo("Parts unpaid after 20 minutes are charged to the person who started the split, once.")
})
