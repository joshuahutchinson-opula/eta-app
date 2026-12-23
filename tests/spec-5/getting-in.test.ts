// Spec 5 · Getting in — acceptance tests, named exactly as the checklist.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { holdTicket, payTicket, sendTicket, ticketView } from '@/lib/event-tickets'
import { scanTicket, doorList, syncScans } from '@/lib/door'
import { offlineScan, type LocalScan } from '@/lib/door-offline'
import { fixedPayload, livePayload, ROTATE_SECONDS } from '@/lib/ticket-qr'
import { GET as eventsRoute } from '@/app/api/biz/[id]/events/route'
import { PATCH as patchEvent } from '@/app/api/biz/[id]/events/[eventId]/route'
import { POST as cancelRoute } from '@/app/api/biz/[id]/events/[eventId]/cancel/route'
import { POST as typesRoute } from '@/app/api/biz/[id]/events/[eventId]/types/route'
import { GET as salesRoute } from '@/app/api/biz/[id]/events/[eventId]/sales/route'
import { GET as doorRoute, POST as doorScanRoute } from '@/app/api/biz/[id]/events/[eventId]/door/route'
import { GET as moneyRoute } from '@/app/api/biz/[id]/money/route'
import { addMember, call, makeEvent, makeTicketType, makeUser, makeVendor, signIn, withPaymentsLive } from '../helpers'

const HOUR = 3_600_000
const buy = (userId: string, eventId: string, typeId: string, now = new Date()) =>
  withPaymentsLive(async () => {
    const held = await holdTicket(userId, eventId, { typeId }, now)
    return payTicket(userId, held.id, {}, now)
  })

describe("Spec 5 · Getting in", () => {
  it("Live QR: the code changes every 30 seconds, and a code older than 60 seconds is refused. Fixed QR: the code stops working when the event ends, or as soon as the ticket is sent on.", async () => {
    const start = new Date(Date.now() + 2 * HOUR)
    const ev = await makeEvent({ qrMode: 'LIVE', startAt: start, endAt: new Date(start.getTime() + 6 * HOUR) })
    const type = await makeTicketType(ev.id)
    const a = await makeUser({ wallet: 100 })
    const b = await makeUser({ wallet: 100 })
    const ta = await buy(a.id, ev.id, type.id)
    const tb = await buy(b.id, ev.id, type.id)
    // The app gets the secret from 24 hours before (it's 2 hours away).
    const view = await ticketView(a.id, ta.id)
    expect(view!.qr).toMatchObject({ mode: 'LIVE', rotateSeconds: 30 })
    const secret = (view!.qr as { secret: string }).secret
    // A new code every 30 seconds.
    const w0 = Math.floor(Date.now() / 30_000) * 30_000
    const c0 = await livePayload(ta.id, secret, w0)
    expect(await livePayload(ta.id, secret, w0 + 29_000)).toBe(c0)
    expect(await livePayload(ta.id, secret, w0 + ROTATE_SECONDS * 1000)).not.toBe(c0)
    // Older than 60 seconds: refused. A fixed code isn't accepted at a live event.
    expect(await scanTicket(ev.id, c0, new Date(w0 + 61_000))).toMatchObject({ ok: false, status: 'NOT_VALID' })
    expect(await scanTicket(ev.id, fixedPayload(ta.code), new Date(w0))).toMatchObject({ ok: false, status: 'NOT_VALID' })
    expect(await scanTicket(ev.id, c0, new Date(w0 + 59_000))).toMatchObject({ ok: true, status: 'VALID' })
    // Someone else's secret can't forge a code.
    const bSecret = (await prisma.ticket.findUniqueOrThrow({ where: { id: tb.id } })).qrSecret!
    expect(await scanTicket(ev.id, await livePayload(ta.id, bSecret, w0), new Date(w0))).toMatchObject({ ok: false, status: 'NOT_VALID' })

    // Fixed QR: from the moment of buying, until the event ends.
    const ev2 = await makeEvent({ startAt: start, endAt: new Date(start.getTime() + 6 * HOUR) })
    const t2 = await makeTicketType(ev2.id)
    const c = await makeUser({ wallet: 100 })
    const tc = await buy(c.id, ev2.id, t2.id)
    expect((await ticketView(c.id, tc.id))!.qr).toMatchObject({ mode: 'FIXED', payload: fixedPayload(tc.code), addToWallet: true })
    expect(await scanTicket(ev2.id, fixedPayload(tc.code), new Date(start.getTime() + 7 * HOUR))).toMatchObject({ ok: false, status: 'NOT_VALID', reason: 'The event is over' })
    // Sent on: the old code stops at once; the new one works.
    const ev3 = await makeEvent({ startAt: new Date(Date.now() + 5 * HOUR) })
    const t3 = await makeTicketType(ev3.id)
    const d = await makeUser({ wallet: 100 })
    const e = await makeUser()
    const td = await buy(d.id, ev3.id, t3.id)
    await sendTicket(d.id, td.id, e.id)
    expect(await scanTicket(ev3.id, fixedPayload(td.code))).toMatchObject({ ok: false, status: 'NOT_VALID' })
    const now = await prisma.ticket.findUniqueOrThrow({ where: { id: td.id } })
    expect(now.userId).toBe(e.id)
    expect(await scanTicket(ev3.id, fixedPayload(now.code))).toMatchObject({ ok: true, status: 'VALID' })
  })

  it("A ticket checks in once; a second scan, on any door phone, shows Already used.", async () => {
    const ev = await makeEvent({ startAt: new Date(Date.now() + HOUR) })
    const type = await makeTicketType(ev.id)
    const u = await makeUser({ wallet: 100, name: 'Maya Richards' })
    const t = await buy(u.id, ev.id, type.id)
    const first = await scanTicket(ev.id, fixedPayload(t.code), new Date(), { deviceId: 'phone-north' })
    expect(first).toMatchObject({ ok: true, status: 'VALID', holder: 'Maya R.', type: 'General' })
    expect(await scanTicket(ev.id, fixedPayload(t.code), new Date(), { deviceId: 'phone-south' })).toMatchObject({ ok: false, status: 'ALREADY_USED', holder: 'Maya R.' })
    expect(await scanTicket(ev.id, fixedPayload(t.code), new Date(), { deviceId: 'phone-north' })).toMatchObject({ ok: false, status: 'ALREADY_USED' })
    // Two phones at the same moment: one gets in.
    const v = await makeUser({ wallet: 100 })
    const tv = await buy(v.id, ev.id, type.id)
    const race = await Promise.all([scanTicket(ev.id, tv.code, new Date(), { deviceId: 'a1' }), scanTicket(ev.id, tv.code, new Date(), { deviceId: 'b1' }), scanTicket(ev.id, tv.code, new Date(), { deviceId: 'c1' })])
    expect(race.filter(r => r.ok)).toHaveLength(1)
    expect(race.filter(r => r.status === 'ALREADY_USED')).toHaveLength(2)
    // Wrong event.
    const other = await makeEvent()
    expect(await scanTicket(other.id, tv.code)).toMatchObject({ ok: false, status: 'WRONG_EVENT' })
  })

  it("Door mode works offline with the downloaded list and syncs without letting a ticket in twice.", async () => {
    const ev = await makeEvent({ startAt: new Date(Date.now() + HOUR) })
    const type = await makeTicketType(ev.id)
    const u = await makeUser({ wallet: 100 })
    const w = await makeUser({ wallet: 100 })
    const tu = await buy(u.id, ev.id, type.id)
    const tw = await buy(w.id, ev.id, type.id)
    // Both phones download the list before doors open, then lose signal.
    const list = await doorList(ev.id)
    expect(list.rows).toHaveLength(2)
    expect(JSON.stringify(list)).not.toMatch(/cents|price|paid/i)
    const north: LocalScan[] = []
    const south: LocalScan[] = []
    const t0 = Date.now()
    const scanOn = async (phone: LocalScan[], code: string, at: number) => {
      const r = await offlineScan(list, code, phone, at)
      phone.push({ code, ticketId: 'row' in r ? r.row.ticketId : null, direction: 'IN', scannedAt: new Date(at).toISOString(), result: r.status })
      return r
    }
    // The same phone won't let a ticket in twice, even offline.
    expect((await scanOn(north, fixedPayload(tu.code), t0)).status).toBe('VALID')
    expect((await scanOn(north, fixedPayload(tu.code), t0 + 1000)).status).toBe('ALREADY_USED')
    // Someone shows the same ticket at the other entrance before the phones sync.
    expect((await scanOn(south, fixedPayload(tu.code), t0 + 2000)).status).toBe('VALID')
    expect((await scanOn(south, fixedPayload(tw.code), t0 + 3000)).status).toBe('VALID')
    expect((await scanOn(south, 'TIX-NOPE1234', t0 + 4000)).status).toBe('NOT_VALID')
    // Signal's back. The first scan keeps it; the second comes back Already used.
    const n = await syncScans(ev.id, 'phone-north', north.map(s => ({ code: s.code, scannedAt: s.scannedAt })))
    expect(n.results.map(r => r.result.status)).toEqual(['VALID', 'ALREADY_USED'])
    const s = await syncScans(ev.id, 'phone-south', south.map(x => ({ code: x.code, scannedAt: x.scannedAt })))
    expect(s.results.map(r => r.result.status)).toEqual(['ALREADY_USED', 'VALID', 'NOT_VALID'])
    // Syncing again changes nothing.
    const again = await syncScans(ev.id, 'phone-north', north.map(x => ({ code: x.code, scannedAt: x.scannedAt })))
    expect(again.results.every(r => 'repeat' in r.result)).toBe(true)
    expect(await prisma.ticket.count({ where: { eventId: ev.id, status: 'USED' } })).toBe(2)
    // A third phone with the fresh list refuses both offline.
    const fresh = s.list
    expect((await offlineScan(fresh, fixedPayload(tu.code), [], t0 + 5000)).status).toBe('ALREADY_USED')
    expect((await offlineScan(fresh, fixedPayload(tw.code), [], t0 + 5000)).status).toBe('ALREADY_USED')
  })

  it("Sending a ticket on stops the old QR at once.", async () => {
    // Fixed QR.
    const ev = await makeEvent({ startAt: new Date(Date.now() + 5 * HOUR) })
    const type = await makeTicketType(ev.id)
    const a = await makeUser({ wallet: 100 })
    const b = await makeUser()
    const ta = await buy(a.id, ev.id, type.id)
    const oldList = await doorList(ev.id)
    await sendTicket(a.id, ta.id, b.id)
    expect(await scanTicket(ev.id, fixedPayload(ta.code))).toMatchObject({ ok: false, status: 'NOT_VALID' })
    // Even a door phone with an old list refuses it once it has the new list.
    const newList = await doorList(ev.id)
    expect((await offlineScan(newList, fixedPayload(ta.code), [])).status).toBe('NOT_VALID')
    expect(oldList.rows[0].codeHash).not.toBe(newList.rows[0].codeHash)
    // It's gone from the sender's tickets and shows for the new holder.
    expect(await ticketView(a.id, ta.id)).toBeNull()
    expect((await ticketView(b.id, ta.id))!.qr).toMatchObject({ mode: 'FIXED' })

    // Live QR: the old secret's codes stop too.
    const live = await makeEvent({ qrMode: 'LIVE', startAt: new Date(Date.now() + 5 * HOUR) })
    const lt = await makeTicketType(live.id)
    const c = await makeUser({ wallet: 100 })
    const d = await makeUser()
    const tc = await buy(c.id, live.id, lt.id)
    const oldSecret = (await prisma.ticket.findUniqueOrThrow({ where: { id: tc.id } })).qrSecret!
    await sendTicket(c.id, tc.id, d.id)
    expect(await scanTicket(live.id, await livePayload(tc.id, oldSecret))).toMatchObject({ ok: false, status: 'NOT_VALID' })
    const newSecret = (await prisma.ticket.findUniqueOrThrow({ where: { id: tc.id } })).qrSecret!
    expect(await scanTicket(live.id, await livePayload(tc.id, newSecret))).toMatchObject({ ok: true, status: 'VALID' })
    // Too close to the start: can't be sent.
    const soon = await makeEvent({ startAt: new Date(Date.now() + HOUR) })
    const st = await makeTicketType(soon.id)
    const e = await makeUser({ wallet: 100 })
    const te = await buy(e.id, soon.id, st.id)
    await expect(sendTicket(e.id, te.id, b.id)).rejects.toMatchObject({ code: 'TOO_LATE' })
  })

  it("Door staff logins can't see money or change the event.", async () => {
    const owner = await makeUser()
    const doorPerson = await makeUser()
    const promoter = await makeVendor({ ownerId: owner.id, state: 'LIVE' })
    await addMember(promoter.id, doorPerson.id, 'DOOR')
    const ev = await makeEvent({ vendorId: promoter.id, startAt: new Date(Date.now() + HOUR) })
    const type = await makeTicketType(ev.id, { priceCents: 3000 })
    const guest = await makeUser({ wallet: 100 })
    const t = await buy(guest.id, ev.id, type.id)
    const token = await signIn(doorPerson)
    const p = { id: promoter.id, eventId: ev.id }
    // Door mode works: the list, a scan.
    const list = await call(doorRoute, { token, params: p })
    expect(list.status).toBe(200)
    expect(JSON.stringify(list.json)).not.toMatch(/cents|price|paid|amount|wallet/i)
    const scan = await call(doorScanRoute, { token, params: p, body: { code: fixedPayload(t.code), deviceId: 'door-phone-1' } })
    expect(scan.json).toMatchObject({ ok: true, status: 'VALID' })
    // Their event list has no money in it.
    const events = await call(eventsRoute, { token, params: { id: promoter.id } })
    expect(events.status).toBe(200)
    expect(JSON.stringify(events.json)).not.toMatch(/cents|price/i)
    // No sales, no money, no changes.
    expect((await call(salesRoute, { token, params: p })).status).toBe(403)
    expect((await call(moneyRoute, { token, params: { id: promoter.id } })).status).toBe(403)
    expect((await call(patchEvent, { token, params: p, body: { title: 'Changed by the door' } })).status).toBe(403)
    expect((await call(typesRoute, { token, params: p, body: { name: 'Free for friends', kind: 'FREE', priceCents: 0, quantity: 50 } })).status).toBe(403)
    expect((await call(cancelRoute, { token, params: p })).status).toBe(403)
    const after = await prisma.event.findUniqueOrThrow({ where: { id: ev.id } })
    expect(after.title).toBe(ev.title)
    expect(after.status).toBe('LIVE')
  })
})
