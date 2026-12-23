// Spec 4 · The trip — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { execSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PrismaClient } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { book } from '@/lib/booking'
import { createTrip, joinTrip, TripError } from '@/lib/trip'
import { POST as claim } from '@/app/api/account/claim/route'
import { addJmDays, addJmMonths, jmDay } from '@/lib/jm-time'
import { call, makeBookable, makeUser, makeVendor, signIn } from '../helpers'

const day = (n: number) => addJmDays(jmDay(), n)
async function codeOf(p: Promise<unknown>) {
  try { await p; return 'OK' } catch (e) { return e instanceof TripError ? e.code : String(e) }
}

describe("Spec 4 · The trip", () => {
  it("A trip can't be saved without at least one town and valid dates; trips longer than 30 days or more than 6 months ahead are refused.", async () => {
    const u = await makeUser()
    expect(await codeOf(createTrip(u.id, { start: day(5), end: day(8) }))).toBe('NO_TOWN')
    expect(await codeOf(createTrip(u.id, { city: 'ATLANTIS', start: day(5), end: day(8) }))).toBe('NO_TOWN')
    expect(await codeOf(createTrip(u.id, { city: 'NEGRIL', start: day(8), end: day(5) }))).toBe('BAD_DATES')
    expect(await codeOf(createTrip(u.id, { city: 'NEGRIL', start: 'soon', end: day(5) }))).toBe('BAD_DATES')
    expect(await codeOf(createTrip(u.id, { city: 'NEGRIL', start: day(5), end: day(35) }))).toBe('TOO_LONG')
    expect(await codeOf(createTrip(u.id, { city: 'NEGRIL', start: addJmDays(addJmMonths(jmDay(), 6), 1), end: addJmDays(addJmMonths(jmDay(), 6), 3) }))).toBe('TOO_FAR')
    // 30 days exactly, two towns, is fine.
    const ok = await createTrip(u.id, { legs: [{ city: 'NEGRIL', start: day(5), end: day(20) }, { city: 'OCHO_RIOS', start: day(20), end: day(34) }] })
    expect(ok).toMatchObject({ startDay: day(5), endDay: day(34), state: 'UPCOMING' })
    expect(ok.legs.map(l => l.city)).toEqual(['NEGRIL', 'OCHO_RIOS'])
  })

  it("A person can't be on two trips with overlapping days; joining offers Join and merge, which moves their bookings into the trip.", async () => {
    const host = await makeUser()
    const me = await makeUser()
    const theirs = await createTrip(host.id, { city: 'NEGRIL', start: day(10), end: day(14) })
    const mine = await createTrip(me.id, { city: 'NEGRIL', start: day(12), end: day(16) })
    expect(await codeOf(createTrip(me.id, { city: 'KINGSTON', start: day(13), end: day(15) }))).toBe('OVERLAP')
    const v = await makeVendor()
    const b = await makeBookable(v.id)
    const booked = await book(me.id, { bookableId: b.id, day: day(13), time: '19:00', partySize: 2 })
    expect(booked.tripId).toBe(mine.id)
    let offered: TripError | null = null
    try { await joinTrip(me.id, theirs.linkCode!) } catch (e) { offered = e as TripError }
    expect(offered).toMatchObject({ code: 'OVERLAP', extra: { tripId: mine.id, choices: ['MERGE', 'CANCEL'] } })
    // Cancel = nothing happens; Join and merge moves the bookings.
    expect(await prisma.tripMember.count({ where: { tripId: theirs.id, userId: me.id } })).toBe(0)
    const joined = await joinTrip(me.id, theirs.linkCode!, { merge: true })
    expect(joined.members.map(m => m.userId)).toContain(me.id)
    expect((await prisma.booking.findUniqueOrThrow({ where: { id: booked.id } })).tripId).toBe(theirs.id)
    expect((await prisma.trip.findUniqueOrThrow({ where: { id: mine.id } })).state).toBe('ENDED')
  })

  it("A guest's trip on the phone moves to their account at sign-up.", async () => {
    const u = await makeUser()
    const res = await call(claim, { token: await signIn(u), body: { trip: { city: 'OCHO_RIOS', start: day(30), end: day(33), stayName: 'Jamaica Inn' } } })
    expect(res.json).toMatchObject({ trip: true })
    const t = await prisma.trip.findFirstOrThrow({ where: { members: { some: { userId: u.id, isOwner: true } } }, include: { legs: true } })
    expect(t).toMatchObject({ startDay: day(30), endDay: day(33), stayName: 'Jamaica Inn', state: 'UPCOMING' })
    expect(t.legs.map(l => l.city)).toEqual(['OCHO_RIOS'])
  })

  it("Existing travel trips, group trips and crew groups are moved into the new trip once, with nothing lost.", async () => {
    // A scratch database at the schema just before the move, with old-style rows; then the move runs.
    const base = new URL(process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5433/eta_test')
    const url = new URL(base.toString()); url.pathname = '/eta_migtest'
    await prisma.$executeRawUnsafe('DROP DATABASE IF EXISTS eta_migtest WITH (FORCE)')
    await prisma.$executeRawUnsafe('CREATE DATABASE eta_migtest')
    const dir = mkdtempSync(join(tmpdir(), 'eta-mig-'))
    const src = resolve(__dirname, '../../prisma')
    const MOVE = ['20261223000000_one_trip_one_booking', '20261223000100_move_trips_and_bookings']
    cpSync(join(src, 'schema.prisma'), join(dir, 'schema.prisma'))
    mkdirSync(join(dir, 'migrations'))
    for (const m of readdirSync(join(src, 'migrations'))) if (!MOVE.includes(m)) cpSync(join(src, 'migrations', m), join(dir, 'migrations', m), { recursive: true })
    const env = { ...process.env, DATABASE_URL: url.toString() }
    const deploy = () => execSync(`npx prisma migrate deploy --schema "${join(dir, 'schema.prisma')}"`, { env, stdio: 'pipe' }).toString()
    deploy()
    writeFileSync(join(dir, 'fixture.sql'), `
      INSERT INTO "User" ("id","email","name","updatedAt","stayCity") VALUES
        ('u1','u1@x.test','Jordan Brown',now(),'NEGRIL'),('u2','u2@x.test','Maya Lee',now(),NULL),('u3','u3@x.test','Dev Shah',now(),NULL);
      INSERT INTO "Vendor" ("id","name","category","neighborhood","city","lat","lng","priceRange","description","updatedAt") VALUES
        ('v1','Kuyaba','FOOD','West End','NEGRIL',18.27,-78.35,'$$','Food',now());
      INSERT INTO "TravelTrip" ("id","kind","status","city","startDate","endDate","stayName","inviteCode","createdAt","updatedAt","ownerId") VALUES
        ('ctt0000001','VISIT','UPCOMING','NEGRIL','2027-01-10T05:00:00Z','2027-01-14T05:00:00Z','Rockhouse','ABCD2345',now(),now(),'u1');
      INSERT INTO "TravelTripLeg" ("id","city","startDate","endDate","order","tripId") VALUES
        ('cl00000001','NEGRIL','2027-01-10T05:00:00Z','2027-01-12T05:00:00Z',0,'ctt0000001'),('cl00000002','OCHO_RIOS','2027-01-12T05:00:00Z','2027-01-14T05:00:00Z',1,'ctt0000001');
      INSERT INTO "TravelTripMember" ("id","joinedAt","tripId","userId") VALUES ('cm00000001',now(),'ctt0000001','u2');
      INSERT INTO "TravelTripChange" ("id","startDate","endDate","status","tripId","proposedById") VALUES ('cc00000001','2027-01-11T05:00:00Z','2027-01-14T05:00:00Z','pending','ctt0000001','u2');
      INSERT INTO "Booking" ("id","status","date","partySize","totalPrice","userId","vendorId","updatedAt") VALUES ('cb00000001','PENDING','2027-02-01T23:00:00Z',3,0,'u1','v1',now());
      INSERT INTO "Trip" ("id","slug","name","status","city","date","updatedAt","ownerId","bookingId") VALUES ('cgt0000001','grp-1','Birthday crew','PLANNING','NEGRIL','2027-02-01T17:00:00Z',now(),'u1','cb00000001');
      INSERT INTO "TripMember" ("id","name","isOwner","status","tripId","userId") VALUES ('cgm0000001','Jordan Brown',true,'joined','cgt0000001','u1'),('cgm0000002','Dev Shah',false,'pending','cgt0000001','u3'),('cgm0000003','Aunt Pat',false,'pending','cgt0000001',NULL);
      INSERT INTO "CrewGroup" ("id","name","code","creatorId") VALUES ('ccg0000001','Beach crew','CREW01','u1');
      INSERT INTO "CrewMember" ("id","isActive","lastLocation","groupId","userId") VALUES ('ccm0000001',true,'{"lat":18.3,"lng":-78.3}','ccg0000001','u2'),('ccm0000002',false,NULL,'ccg0000001','u3');
      INSERT INTO "ReservationRequest" ("id","date","time","partySize","note","status","respondedAt","vendorId","userId") VALUES ('crr0000001','2027-01-11T00:30:00Z','19:30',4,'Birthday','CONFIRMED',now(),'v1','u3');
    `)
    execSync(`npx prisma db execute --url "${url}" --file "${join(dir, 'fixture.sql')}"`, { env, stdio: 'pipe' })
    for (const m of MOVE) cpSync(join(src, 'migrations', m), join(dir, 'migrations', m), { recursive: true })
    deploy()
    // Running it again moves nothing twice.
    expect(deploy()).toMatch(/No pending migrations/)
    const db = new PrismaClient({ datasources: { db: { url: url.toString() } } })
    try {
      const trips = await db.trip.findMany({ include: { legs: { orderBy: { order: 'asc' } }, members: { orderBy: { name: 'asc' } }, changes: true, bookings: true }, orderBy: { legacyKey: 'asc' } })
      expect(trips.map(t => t.legacyKey)).toEqual(['crew:ccg0000001', 'group:cgt0000001', 'travel:ctt0000001'])
      const [crew, group, travel] = trips
      expect(travel).toMatchObject({ startDay: '2027-01-10', endDay: '2027-01-14', state: 'UPCOMING', stayName: 'Rockhouse', linkCode: 'ABCD2345', kind: 'VISIT' })
      expect(travel.legs.map(l => [l.city, l.startDay, l.endDay])).toEqual([['NEGRIL', '2027-01-10', '2027-01-12'], ['OCHO_RIOS', '2027-01-12', '2027-01-14']])
      expect(travel.members.map(m => [m.name, m.isOwner, m.userId])).toEqual([['Jordan Brown', true, 'u1'], ['Maya Lee', false, 'u2']])
      expect(travel.changes).toHaveLength(1)
      expect(travel.changes[0]).toMatchObject({ startDay: '2027-01-11', status: 'pending', proposedById: 'u2' })
      expect(group).toMatchObject({ startDay: '2027-02-01', state: 'UPCOMING', name: 'Birthday crew' })
      expect(group.members.map(m => m.name)).toEqual(['Aunt Pat', 'Dev Shah', 'Jordan Brown'])
      expect(group.bookings.map(b => [b.id, b.status, b.kind])).toEqual([['cb00000001', 'REQUESTED', 'TABLE']])
      expect(crew).toMatchObject({ state: 'ENDED', name: 'Beach crew', linkEnabled: false })
      expect(crew.members.map(m => [m.name, m.isOwner, m.status, m.lat])).toEqual([['Dev Shah', false, 'left', null], ['Jordan Brown', true, 'joined', null], ['Maya Lee', false, 'joined', 18.3]])
      const table = await db.booking.findUniqueOrThrow({ where: { id: 'rrr0000001' } }) // 'rr' + the old id after its first 2 letters
      expect(table).toMatchObject({ kind: 'TABLE', status: 'CONFIRMED', vendorId: 'v1', userId: 'u3', partySize: 4, time: '19:30', note: 'Birthday', payment: 'FREE' })
      expect(table.code).toMatch(/^[A-Z]{6}$/)
    } finally {
      await db.$disconnect()
      await prisma.$executeRawUnsafe('DROP DATABASE IF EXISTS eta_migtest WITH (FORCE)')
      rmSync(dir, { recursive: true, force: true })
    }
  }, 240_000)
})
