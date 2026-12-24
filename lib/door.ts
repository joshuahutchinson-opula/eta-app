// lib/door.ts — checking tickets in at the door (Spec 5). A ticket gets in
// once: the first scan moves it from valid to checked in, inside one
// conditional update, so two door phones can't both let it in. Re-entry,
// when the promoter allows it, is a scan out and a scan back in. A paused
// account's tickets still scan (Spec 6). Door staff see names, ticket types
// and photos, never money.
import { prisma } from '@/lib/prisma'
import { formatJm } from '@/lib/jm-time'
import { checkLive, parseQr, sha256 } from '@/lib/ticket-qr'
import { endOf } from '@/lib/event-tickets'
import type { DoorList, DoorRow } from '@/lib/door-offline'

export type ScanResult =
  | { ok: true; status: 'VALID' | 'WELCOME_BACK' | 'OUT'; ticketId: string; holder: string; type: string; table: string | null; verified18: boolean; photoUrl: string | null }
  | { ok: false; status: 'ALREADY_USED'; at: string; holder: string; ticketId: string; by?: string | null }
  | { ok: false; status: 'WRONG_EVENT' | 'NOT_VALID'; reason: string }

export interface ScanOpts { deviceId?: string; direction?: 'IN' | 'OUT'; staffId?: string | null }

const at = (d: Date) => formatJm(d, { hour: 'numeric', minute: '2-digit' })

export function shortHolder(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/)
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first
}

const TICKET_INCLUDE = {
  user: { select: { name: true, idVerifiedAt: true, idPhotoUrl: true } },
  type: { select: { name: true } },
  event: { select: { id: true, adultOnly: true, title: true, qrMode: true, reentry: true, startAt: true, endAt: true } },
} as const

async function tableName(userId: string | null, eventId: string): Promise<string | null> {
  if (!userId) return null
  const t = await prisma.eventTable.findFirst({ where: { eventId, status: 'RESERVED', OR: [{ ownerId: userId }, { members: { has: userId } }] }, include: { type: { select: { name: true } } } })
  return t ? t.type.name : null
}

/** Scans a ticket's QR (or a code typed in) at the door of this event. */
export async function scanTicket(eventId: string, raw: string, scannedAt = new Date(), opts: ScanOpts = {}): Promise<ScanResult> {
  const result = await scan(eventId, raw, scannedAt, opts)
  if (opts.deviceId) {
    await prisma.doorScan.createMany({
      data: [{ eventId, code: raw.trim().slice(0, 200), deviceId: opts.deviceId, direction: opts.direction ?? 'IN', scannedAt, staffId: opts.staffId ?? null, result: result.status, ticketId: 'ticketId' in result ? result.ticketId : null }],
      skipDuplicates: true,
    })
  }
  return result
}

async function scan(eventId: string, raw: string, scannedAt: Date, opts: ScanOpts): Promise<ScanResult> {
  const p = parseQr(raw)
  if (p.kind === 'bad') return { ok: false, status: 'NOT_VALID', reason: 'Not an ETA ticket' }
  const ticket = p.kind === 'live'
    ? await prisma.ticket.findUnique({ where: { id: p.ticketId }, include: TICKET_INCLUDE })
    : await prisma.ticket.findUnique({ where: { code: p.code }, include: TICKET_INCLUDE })
  if (!ticket) return { ok: false, status: 'NOT_VALID', reason: p.kind === 'fixed' ? 'No ticket with this code (it may have been sent on)' : 'Not a valid code' }
  if (ticket.eventId !== eventId) return { ok: false, status: 'WRONG_EVENT', reason: `This ticket is for ${ticket.event.title}` }
  if (p.kind === 'live') {
    const c = ticket.qrSecret ? await checkLive(p, ticket.qrSecret, scannedAt.getTime()) : 'bad'
    if (c !== 'ok') return { ok: false, status: 'NOT_VALID', reason: c === 'old' ? 'Old code (a screenshot?). Ask them to open the ticket in the app, or look them up by name.' : 'Not a valid code' }
  } else {
    if (ticket.event.qrMode === 'LIVE' && ticket.typeId) return { ok: false, status: 'NOT_VALID', reason: 'This event uses live tickets: open it in the app' }
    if (scannedAt > endOf(ticket.event)) return { ok: false, status: 'NOT_VALID', reason: 'The event is over' }
  }
  return admit(ticket, scannedAt, opts.direction ?? 'IN')
}

const loadTicket = (id: string) => prisma.ticket.findUnique({ where: { id }, include: TICKET_INCLUDE })
type Loaded = NonNullable<Awaited<ReturnType<typeof loadTicket>>>

async function admit(ticket: Loaded, scannedAt: Date, direction: 'IN' | 'OUT'): Promise<ScanResult> {
  const holder = shortHolder(ticket.user?.name ?? ticket.guestName ?? 'Guest')
  const type = ticket.type?.name ?? 'General'
  const verified18 = Boolean(ticket.event.adultOnly && ticket.user?.idVerifiedAt)
  const good = async (status: 'VALID' | 'WELCOME_BACK' | 'OUT'): Promise<ScanResult> => ({ ok: true, status, ticketId: ticket.id, holder, type, table: await tableName(ticket.userId, ticket.eventId), verified18, photoUrl: verified18 ? ticket.user!.idPhotoUrl : null })
  const used = async (): Promise<ScanResult> => {
    const now = await prisma.ticket.findUnique({ where: { id: ticket.id }, select: { usedAt: true } })
    // Who let them in first (Door mode's Don't let in names them).
    const first = await prisma.doorScan.findFirst({ where: { ticketId: ticket.id, result: { in: ['VALID', 'WELCOME_BACK'] }, staffId: { not: null } }, orderBy: { scannedAt: 'asc' }, select: { staffId: true } })
    const staff = first?.staffId ? await prisma.user.findUnique({ where: { id: first.staffId }, select: { name: true } }) : null
    return { ok: false, status: 'ALREADY_USED', at: at(now?.usedAt ?? scannedAt), holder, ticketId: ticket.id, by: staff ? shortHolder(staff.name) : null }
  }
  if (direction === 'OUT') {
    if (!ticket.event.reentry) return { ok: false, status: 'NOT_VALID', reason: 'No re-entry at this event' }
    const r = await prisma.ticket.updateMany({ where: { id: ticket.id, status: 'USED', checkedOutAt: null }, data: { checkedOutAt: scannedAt } })
    return r.count ? good('OUT') : { ok: false, status: 'NOT_VALID', reason: 'Not checked in' }
  }
  if (ticket.status === 'CONFIRMED') {
    const r = await prisma.ticket.updateMany({ where: { id: ticket.id, status: 'CONFIRMED' }, data: { status: 'USED', usedAt: scannedAt, checkedOutAt: null, sellBackAt: null } })
    if (r.count) return good('VALID')
    return used()
  }
  if (ticket.status === 'USED') {
    if (ticket.event.reentry && ticket.checkedOutAt) {
      const r = await prisma.ticket.updateMany({ where: { id: ticket.id, status: 'USED', checkedOutAt: { not: null } }, data: { checkedOutAt: null } })
      if (r.count) return good('WELCOME_BACK')
    }
    return used()
  }
  const why: Record<string, string> = { HELD: 'Not paid yet', RELEASED: 'Never paid', REFUNDED: 'This ticket was refunded', CANCELLED: 'This ticket was cancelled', UNUSED: 'The event is over' }
  return { ok: false, status: 'NOT_VALID', reason: why[ticket.status] ?? 'Not valid' }
}

/** Lost phone: staff found the guest by name and checked their photo ID. */
export async function checkInById(eventId: string, ticketId: string, scannedAt = new Date(), opts: ScanOpts = {}): Promise<ScanResult> {
  const t = await loadTicket(ticketId)
  if (!t || t.eventId !== eventId) return { ok: false, status: 'NOT_VALID', reason: 'Not on this event’s list' }
  const result = await admit(t, scannedAt, opts.direction ?? 'IN')
  if (opts.deviceId) await prisma.doorScan.createMany({ data: [{ eventId, code: `id:${ticketId}`, deviceId: opts.deviceId, direction: opts.direction ?? 'IN', scannedAt, staffId: opts.staffId ?? null, result: result.status, ticketId }], skipDuplicates: true })
  return result
}

/** The guest list to download before doors open. No money in it. */
export async function doorList(eventId: string, now = new Date()): Promise<DoorList> {
  const ev = await prisma.event.findUniqueOrThrow({ where: { id: eventId } })
  const tickets = await prisma.ticket.findMany({ where: { eventId, status: { in: ['CONFIRMED', 'USED'] } }, include: TICKET_INCLUDE, orderBy: { createdAt: 'asc' } })
  const tables = await prisma.eventTable.findMany({ where: { eventId, status: 'RESERVED' }, include: { type: { select: { name: true } } } })
  const tableOf = (uid: string | null) => (uid ? tables.find(t => t.ownerId === uid || t.members.includes(uid))?.type.name ?? null : null)
  const rows: DoorRow[] = []
  for (const t of tickets) {
    const verified18 = Boolean(ev.adultOnly && t.user?.idVerifiedAt)
    rows.push({
      ticketId: t.id,
      codeHash: ev.qrMode === 'FIXED' || !t.typeId ? await sha256(t.code) : null,
      liveSecret: ev.qrMode === 'LIVE' ? t.qrSecret : null,
      holder: shortHolder(t.user?.name ?? t.guestName ?? 'Guest'),
      type: t.type?.name ?? (t.guestList ? 'Guest list' : 'General'),
      table: tableOf(t.userId),
      status: t.status === 'USED' ? (t.checkedOutAt ? 'OUT' : 'IN') : 'VALID',
      at: t.usedAt?.toISOString() ?? null,
      verified18,
      photoUrl: verified18 ? t.user!.idPhotoUrl : null,
    })
  }
  return { eventId, qrMode: ev.qrMode, reentry: ev.reentry, endsAt: endOf(ev).toISOString(), rows, at: now.toISOString() }
}

export interface SyncScan { code: string; direction?: 'IN' | 'OUT'; scannedAt: string }

/**
 * Applies scans a phone made offline, oldest first. A scan already synced
 * returns what it got before. When two phones let the same ticket in, the
 * first scan to reach ETA keeps it; the other comes back Already used.
 */
export async function syncScans(eventId: string, deviceId: string, scans: SyncScan[], staffId: string | null = null) {
  const sorted = [...scans].sort((a, b) => a.scannedAt.localeCompare(b.scannedAt))
  const results: { code: string; scannedAt: string; result: ScanResult | { status: string; repeat: true } }[] = []
  for (const s of sorted) {
    const when = new Date(s.scannedAt)
    const seen = await prisma.doorScan.findUnique({ where: { deviceId_code_scannedAt: { deviceId, code: s.code.trim().slice(0, 200), scannedAt: when } } })
    if (seen) { results.push({ code: s.code, scannedAt: s.scannedAt, result: { status: seen.result, repeat: true } }); continue }
    const result = s.code.startsWith('id:')
      ? await checkInById(eventId, s.code.slice(3), when, { deviceId, direction: s.direction ?? 'IN', staffId })
      : await scanTicket(eventId, s.code, when, { deviceId, direction: s.direction ?? 'IN', staffId })
    results.push({ code: s.code, scannedAt: s.scannedAt, result })
  }
  return { results, list: await doorList(eventId) }
}

/** Lost phone: look the guest up by name. */
export async function doorSearch(eventId: string, q: string) {
  const needle = q.trim()
  if (needle.length < 2) return []
  const rows = await prisma.ticket.findMany({
    where: { eventId, status: { in: ['CONFIRMED', 'USED'] }, OR: [{ user: { name: { contains: needle, mode: 'insensitive' } } }, { guestName: { contains: needle, mode: 'insensitive' } }] },
    include: TICKET_INCLUDE, take: 20,
  })
  return rows.map(t => ({ ticketId: t.id, holder: t.user?.name ?? t.guestName ?? 'Guest', type: t.type?.name ?? 'General', status: t.status === 'USED' ? 'Checked in' : 'Valid', photoUrl: t.event.adultOnly && t.user?.idVerifiedAt ? t.user.idPhotoUrl : null }))
}

/** On the night: checked in against tickets sold. */
export async function doorCounts(eventId: string) {
  const [inside, sold] = await Promise.all([
    prisma.ticket.count({ where: { eventId, status: 'USED' } }),
    prisma.ticket.count({ where: { eventId, status: { in: ['CONFIRMED', 'USED'] } } }),
  ])
  return { checkedIn: inside, tickets: sold }
}
