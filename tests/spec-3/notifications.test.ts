// Spec 3 · Notifications — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book, cancelBooking, changeBooking, checkBooking, runBookingJobs } from '@/lib/booking'
import { bookingNotice } from '@/lib/booking-notices'
import { addJmDays, jmAt, jmDay } from '@/lib/jm-time'
import { addMember, makeBookable, makeUser, makeVendor } from '../helpers'

const day = (n = 10) => addJmDays(jmDay(), n)
const HOUR = 3600_000
const keys = async (userId: string, prefix: string) => (await prisma.notificationLog.findMany({ where: { userId, key: { startsWith: prefix } }, select: { key: true } })).map(r => r.key.slice(prefix.length)).sort()

describe("Spec 3 · Notifications", () => {
  it("Each notification in the table is sent once, at the right time, to the right person.", async () => {
    const v = await makeVendor({ name: 'Kuyaba' })
    const owner = await makeUser()
    const door = await makeUser()
    await addMember(v.id, owner.id, 'OWNER')
    await addMember(v.id, door.id, 'DOOR')
    const guest = await makeUser({ name: 'Jordan Smith' })

    // Booked (instant): the customer gets "Confirmed", the vendor "New booking".
    const instant = await makeBookable(v.id)
    const a = await book(guest.id, { bookableId: instant.id, day: day(), time: '19:30', partySize: 4 })
    const p = `booking:${a.id}:`
    expect(await keys(guest.id, p)).toEqual(['confirmed'])
    expect(await keys(owner.id, p)).toEqual(['new'])
    expect(await keys(door.id, p)).toEqual([]) // door staff don't handle bookings
    const confirmed = await prisma.notificationLog.findFirstOrThrow({ where: { userId: guest.id, key: `${p}confirmed` } })
    expect(confirmed.title).toBe(`Confirmed: ${instant.name}, Kuyaba`)
    expect(confirmed.body).toContain('7:30 PM, 4 people')
    // Once: sending again does nothing.
    expect(await bookingNotice(a.id, 'confirmed')).toBe(false)

    // 24 h and 2 h before, once each; nothing at other times.
    const start = jmAt(day(), '19:30')
    await runBookingJobs(new Date(start.getTime() - 30 * HOUR))
    expect(await keys(guest.id, p)).toEqual(['confirmed'])
    await runBookingJobs(new Date(start.getTime() - 23 * HOUR))
    await runBookingJobs(new Date(start.getTime() - 22 * HOUR))
    expect(await keys(guest.id, p)).toEqual(['confirmed', 'day'])
    expect(await prisma.notificationLog.count({ where: { userId: owner.id, key: `vendor:${v.id}:tomorrow:${day()}` } })).toBe(1)
    await runBookingJobs(new Date(start.getTime() - 1.5 * HOUR))
    await runBookingJobs(new Date(start.getTime() - 1 * HOUR))
    expect(await keys(guest.id, p)).toEqual(['confirmed', 'day', 'hour'])

    // Requested: the customer "Request sent", the vendor "New request" and once more after 30 minutes.
    const onRequest = await makeBookable(v.id, { confirmMode: 'REQUEST' })
    const now = new Date()
    const r = await book(guest.id, { bookableId: onRequest.id, day: day(11), time: '12:00', partySize: 2 })
    const q = `booking:${r.id}:`
    expect(await keys(guest.id, q)).toEqual(['requested'])
    expect(await keys(owner.id, q)).toEqual(['new'])
    await runBookingJobs(new Date(now.getTime() + 10 * 60_000))
    expect(await keys(owner.id, q)).toEqual(['new'])
    await runBookingJobs(new Date(now.getTime() + 31 * 60_000))
    await runBookingJobs(new Date(now.getTime() + 45 * 60_000))
    expect(await keys(owner.id, q)).toEqual(['new', 'nudge'])

    // Changed or cancelled by either side: both are told.
    await changeBooking(guest.id, a.id, { partySize: 3 }, new Date(start.getTime() - 72 * HOUR))
    expect((await keys(guest.id, p)).filter(k => k.startsWith('changed'))).toHaveLength(1)
    expect((await keys(owner.id, p)).filter(k => k.startsWith('changed'))).toHaveLength(1)
    const c = await book(guest.id, { bookableId: instant.id, day: day(12), time: '12:00', partySize: 2 })
    await cancelBooking(c.id, 'VENDOR', { vendorId: v.id })
    expect(await keys(guest.id, `booking:${c.id}:`)).toEqual(['cancelled', 'confirmed'])
    expect(await keys(owner.id, `booking:${c.id}:`)).toEqual(['cancelled', 'new'])
    const apology = await prisma.notificationLog.findFirstOrThrow({ where: { userId: guest.id, key: `booking:${c.id}:cancelled` } })
    expect(apology.body).toContain('nearby alternatives')

    // After completing: "How was Kuyaba?" (a review prompt, no points).
    const today = await makeBookable(v.id, { times: ['00:01'] })
    const t = await book(guest.id, { bookableId: today.id, day: jmDay(), time: '00:01', partySize: 1, allowOverlap: true }, new Date(jmAt(jmDay(), '00:01').getTime() - 3 * HOUR))
    await checkBooking(v.id, { bookingId: t.id })
    expect(await prisma.reviewPrompt.count({ where: { userId: guest.id, vendorId: v.id } })).toBe(1)
  })

  it("Reminders respect Jamaica time and skip bookings already cancelled.", async () => {
    const v = await makeVendor({ name: 'Rick’s' })
    const b = await makeBookable(v.id, { times: ['19:30'] })
    const guest = await makeUser()
    const keep = await book(guest.id, { bookableId: b.id, day: day(), time: '19:30', partySize: 2 })
    const drop = await book(guest.id, { bookableId: b.id, day: day(), time: '19:30', partySize: 2, allowOverlap: true })
    await cancelBooking(drop.id, 'GUEST', { userId: guest.id })
    const start = jmAt(day(), '19:30')
    // 7:30 pm in Jamaica is 00:30 UTC the next day.
    expect(start.toISOString()).toBe(`${addJmDays(day(), 1)}T00:30:00.000Z`)
    await runBookingJobs(new Date(start.getTime() - 23 * HOUR))
    const sent = await prisma.notificationLog.findFirstOrThrow({ where: { userId: guest.id, key: `booking:${keep.id}:day` } })
    expect(sent.title).toBe('Tomorrow 7:30 PM at Rick’s')
    expect(await prisma.notificationLog.count({ where: { userId: guest.id, key: `booking:${drop.id}:day` } })).toBe(0)
    await runBookingJobs(new Date(start.getTime() - HOUR))
    expect(await prisma.notificationLog.count({ where: { userId: guest.id, key: `booking:${drop.id}:hour` } })).toBe(0)
    expect(await prisma.notificationLog.count({ where: { userId: guest.id, key: `booking:${keep.id}:hour` } })).toBe(1)
  })
})
