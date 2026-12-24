// Redesign: Door mode's Don't let in says who let the ticket in first.
import { describe, expect, it } from 'vitest'
import { holdTicket, payTicket } from '@/lib/event-tickets'
import { scanTicket } from '@/lib/door'
import { fixedPayload } from '@/lib/ticket-qr'
import { makeEvent, makeTicketType, makeUser, withPaymentsLive } from '../helpers'

describe('Door mode · Already used', () => {
  it('names the door staff who scanned it first', async () => {
    const ev = await makeEvent({ startAt: new Date(Date.now() + 3_600_000) })
    const type = await makeTicketType(ev.id)
    const guest = await makeUser({ wallet: 100 })
    const t = await withPaymentsLive(async () => payTicket(guest.id, (await holdTicket(guest.id, ev.id, { typeId: type.id })).id, {}))
    const shanice = await makeUser({ name: 'Shanice Walters' })
    const andre = await makeUser({ name: 'Andre Brown' })
    expect(await scanTicket(ev.id, fixedPayload(t.code), new Date(), { deviceId: 'north', staffId: shanice.id })).toMatchObject({ ok: true })
    expect(await scanTicket(ev.id, fixedPayload(t.code), new Date(), { deviceId: 'south', staffId: andre.id })).toMatchObject({ ok: false, status: 'ALREADY_USED', by: 'Shanice W.' })
  })

  it('says nobody when no staff was recorded', async () => {
    const ev = await makeEvent({ startAt: new Date(Date.now() + 3_600_000) })
    const type = await makeTicketType(ev.id)
    const guest = await makeUser({ wallet: 100 })
    const t = await withPaymentsLive(async () => payTicket(guest.id, (await holdTicket(guest.id, ev.id, { typeId: type.id })).id, {}))
    await scanTicket(ev.id, fixedPayload(t.code))
    expect(await scanTicket(ev.id, fixedPayload(t.code))).toMatchObject({ status: 'ALREADY_USED', by: null })
  })
})
