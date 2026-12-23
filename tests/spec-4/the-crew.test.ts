// Spec 4 · The crew — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { book } from '@/lib/booking'
import { activateTrip, createTrip, crewLocations, endTrip, joinTrip, leaveTrip, setLink, setSharing, updateLocation } from '@/lib/trip'
import { GET as preview, POST as join } from '@/app/api/travel-trips/join/route'
import { PATCH as patchTrip } from '@/app/api/travel-trips/[id]/route'
import { DELETE as removeRoute, POST as handOverRoute } from '@/app/api/travel-trips/[id]/members/[userId]/route'
import { POST as cancelRoute } from '@/app/api/travel-trips/[id]/cancel/route'
import { POST as linkRoute } from '@/app/api/travel-trips/[id]/link/route'
import { POST as ideaRoute } from '@/app/api/travel-trips/[id]/plan/route'
import { POST as likeRoute } from '@/app/api/travel-trips/ideas/[stopId]/like/route'
import { POST as bookRoute } from '@/app/api/bookings/route'
import { addJmDays, jmDay } from '@/lib/jm-time'
import { call, makeBookable, makeUser, makeVendor, signIn } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)

describe("Spec 4 · The crew", () => {
  it("A trip link joins the trip only with an account; a turned-off link refuses with the right message.", async () => {
    const host = await makeUser()
    const trip = await createTrip(host.id, { city: 'NEGRIL', start: day(20), end: day(23) })
    // Anyone can see the preview; joining needs an account.
    expect((await call(preview, { url: `http://localhost/api/travel-trips/join?code=${trip.linkCode}` })).status).toBe(200)
    expect((await call(join, { body: { code: trip.linkCode } })).status).toBe(401)
    const friend = await makeUser()
    const ok = await call(join, { token: await signIn(friend), body: { code: trip.linkCode } })
    expect(ok.status).toBe(200)
    expect(await prisma.tripMember.count({ where: { tripId: trip.id, userId: friend.id } })).toBe(1)
    // Turned off by the organiser: refused with the message.
    await setLink(host.id, trip.id, { enabled: false })
    const late = await makeUser()
    const off = await call(join, { token: await signIn(late), body: { code: trip.linkCode } })
    expect(off.status).toBe(410)
    expect(off.json.error).toBe('This trip link doesn’t work any more')
    expect((await call(preview, { url: `http://localhost/api/travel-trips/join?code=${trip.linkCode}` })).json.error).toBe('That trip link doesn’t work any more')
    // A new link works; the old one still doesn't.
    const renewed = await setLink(host.id, trip.id, { renew: true })
    expect(renewed.linkCode).not.toBe(trip.linkCode)
    expect((await call(join, { token: await signIn(late), body: { code: renewed.linkCode } })).status).toBe(200)
  })

  it("A new account made from a trip link is recorded as a Bring Your Crew invite (Spec 2).", async () => {
    const host = await makeUser()
    const sharer = await makeUser()
    const trip = await createTrip(host.id, { city: 'NEGRIL', start: day(20), end: day(23) })
    await joinTrip(sharer.id, trip.linkCode!)
    // Maya shared the link; the new person signs up and joins.
    const newbie = await makeUser()
    await joinTrip(newbie.id, trip.linkCode!, { inviterId: sharer.id })
    expect(await prisma.referral.findUnique({ where: { refereeId: newbie.id } })).toMatchObject({ referrerId: sharer.id, status: 'PENDING' })
    expect((await prisma.user.findUniqueOrThrow({ where: { id: newbie.id } })).referredById).toBe(sharer.id)
    // Without a sharer it's the organiser's invite. An older account isn't a new invite.
    const other = await makeUser()
    await joinTrip(other.id, trip.linkCode!)
    expect((await prisma.referral.findUnique({ where: { refereeId: other.id } }))?.referrerId).toBe(host.id)
    const old = await makeUser()
    await prisma.user.update({ where: { id: old.id }, data: { createdAt: new Date(Date.now() - 60 * 86_400_000) } })
    await joinTrip(old.id, trip.linkCode!)
    expect(await prisma.referral.count({ where: { refereeId: old.id } })).toBe(0)
  })

  it("Each permission in the Who can do what table is enforced by the server, not just hidden in the app.", async () => {
    const org = await makeUser()
    const crew = await makeUser()
    const third = await makeUser()
    const trip = await createTrip(org.id, { city: 'NEGRIL', start: day(20), end: day(23) })
    await joinTrip(crew.id, trip.linkCode!)
    await joinTrip(third.id, trip.linkCode!)
    const [tOrg, tCrew] = [await signIn(org), await signIn(crew)]
    const params = { id: trip.id }
    // Crew: ideas, votes, book for themselves and for the crew.
    const v = await makeVendor()
    const idea = await call(ideaRoute, { token: tCrew, params, body: { vendorId: v.id, day: day(21) } })
    expect(idea.status).toBe(201)
    expect((await call(likeRoute, { token: tCrew, params: { stopId: idea.json.id }, body: {} })).json).toEqual({ liked: true })
    const bk = await makeBookable(v.id)
    expect((await call(bookRoute, { token: tCrew, body: { bookableId: bk.id, date: day(21), time: '12:00', partySize: 1 } })).status).toBe(201)
    const forCrew = await call(bookRoute, { token: tCrew, body: { bookableId: bk.id, date: day(22), time: '12:00', partySize: 2, crew: [third.id] } })
    expect(forCrew.status).toBe(201)
    expect(await prisma.bookingGuest.count({ where: { bookingId: forCrew.json.id, userId: third.id } })).toBe(1)
    // Crew: a change of dates is only a suggestion; the organiser approves.
    const suggest = await call(patchTrip, { token: tCrew, params, method: 'PATCH', body: { end: day(24) } })
    expect(suggest.status).toBe(202)
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: trip.id } })).endDay).toBe(day(23))
    // Crew can't remove someone, cancel the trip, hand over the organiser role or change the link.
    expect((await call(removeRoute, { token: tCrew, params: { id: trip.id, userId: third.id }, method: 'DELETE' })).status).toBe(403)
    expect((await call(cancelRoute, { token: tCrew, params, body: { confirm: true } })).status).toBe(403)
    expect((await call(handOverRoute, { token: tCrew, params: { id: trip.id, userId: crew.id }, body: { organiser: true } })).status).toBe(403)
    expect((await call(linkRoute, { token: tCrew, params, body: { enabled: false } })).status).toBe(403)
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: trip.id } })).state).toBe('UPCOMING')
    // Someone not on the trip can't even see it.
    const stranger = await signIn(await makeUser())
    expect((await call(ideaRoute, { token: stranger, params, body: { vendorId: v.id } })).status).toBe(404)
    // The organiser can do each of them.
    expect((await call(patchTrip, { token: tOrg, params, method: 'PATCH', body: { end: day(24) } })).status).toBe(200)
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: trip.id } })).endDay).toBe(day(24))
    expect((await call(removeRoute, { token: tOrg, params: { id: trip.id, userId: third.id }, method: 'DELETE' })).status).toBe(200)
    expect((await call(handOverRoute, { token: tOrg, params: { id: trip.id, userId: crew.id }, body: { organiser: true } })).status).toBe(200)
    expect((await prisma.tripMember.findFirstOrThrow({ where: { tripId: trip.id, userId: crew.id } })).isOwner).toBe(true)
    expect((await call(cancelRoute, { token: tCrew, params, body: { confirm: true } })).json).toMatchObject({ cancelled: true })
  })

  it("Leaving keeps the person's own bookings and moves them to a trip of their own.", async () => {
    const org = await makeUser()
    const me = await makeUser()
    const trip = await createTrip(org.id, { legs: [{ city: 'NEGRIL', start: day(20), end: day(22) }, { city: 'OCHO_RIOS', start: day(22), end: day(24) }] })
    await joinTrip(me.id, trip.linkCode!)
    const v = await makeVendor()
    const mine = await book(me.id, { bookableId: (await makeBookable(v.id)).id, day: day(21), time: '19:00', partySize: 2 })
    expect(mine.tripId).toBe(trip.id)
    const { movedTo } = await leaveTrip(me.id, trip.id)
    expect(movedTo).toBeTruthy()
    const own = await prisma.trip.findUniqueOrThrow({ where: { id: movedTo! }, include: { members: true, legs: true } })
    expect(own).toMatchObject({ startDay: day(20), endDay: day(24), ownerId: me.id })
    expect(own.legs.map(l => l.city).sort()).toEqual(['NEGRIL', 'OCHO_RIOS'])
    expect(await prisma.booking.findUniqueOrThrow({ where: { id: mine.id } })).toMatchObject({ tripId: own.id, status: 'CONFIRMED', userId: me.id })
    expect((await prisma.tripMember.findFirstOrThrow({ where: { tripId: trip.id, userId: me.id } })).status).toBe('left')
    // If the organiser leaves, the role passes to the longest-standing member.
    const a = await makeUser(); const b = await makeUser()
    const t2 = await createTrip(org.id, { city: 'NEGRIL', start: day(40), end: day(42) })
    await joinTrip(a.id, t2.linkCode!)
    await joinTrip(b.id, t2.linkCode!)
    await leaveTrip(org.id, t2.id)
    expect((await prisma.tripMember.findFirstOrThrow({ where: { tripId: t2.id, userId: a.id } })).isOwner).toBe(true)
    // The last person leaving ends it.
    await leaveTrip(a.id, t2.id); await leaveTrip(b.id, t2.id)
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: t2.id } })).state).toBe('ENDED')
  })

  it("Location sharing is off by default, seen only by the crew, and stops when the trip ends or the person leaves.", async () => {
    const org = await makeUser({ name: 'Jordan Brown' })
    const maya = await makeUser({ name: 'Maya Lee' })
    const dev = await makeUser({ name: 'Dev Shah' })
    const trip = await createTrip(org.id, { city: 'NEGRIL', start: day(0), end: day(2) })
    await joinTrip(maya.id, trip.linkCode!)
    await joinTrip(dev.id, trip.linkCode!)
    expect((await prisma.tripMember.findMany({ where: { tripId: trip.id } })).every(m => !m.sharingLocation)).toBe(true)
    // Only during the trip's days (an active trip).
    await expect(setSharing(maya.id, trip.id, true)).rejects.toMatchObject({ code: 'NOT_ACTIVE' })
    await activateTrip(org.id, trip.id)
    await setSharing(maya.id, trip.id, true)
    await updateLocation(maya.id, trip.id, 18.29, -78.34)
    await setSharing(dev.id, trip.id, true)
    await updateLocation(dev.id, trip.id, 18.3, -78.35)
    expect((await crewLocations(org.id, trip.id)).map(c => c.name).sort()).toEqual(['Dev', 'Maya'])
    // Not for anyone outside the crew.
    await expect(crewLocations((await makeUser()).id, trip.id)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    // Leaving stops it.
    await leaveTrip(dev.id, trip.id)
    expect((await crewLocations(org.id, trip.id)).map(c => c.name)).toEqual(['Maya'])
    expect(await prisma.tripMember.findFirstOrThrow({ where: { tripId: trip.id, userId: dev.id } })).toMatchObject({ sharingLocation: false, lat: null })
    // Ending stops it for everyone.
    await endTrip(trip.id)
    expect(await crewLocations(org.id, trip.id)).toEqual([])
    expect(await prisma.tripMember.count({ where: { tripId: trip.id, sharingLocation: true } })).toBe(0)
  })
})
