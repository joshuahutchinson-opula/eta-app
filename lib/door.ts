// lib/door.ts — checking tickets in at the door (Spec 5). A ticket gets in
// once: the first scan moves it from valid to checked in, inside one
// conditional update, so two door phones can't both let it in. A paused
// account's tickets still scan (Spec 6). Stage 5 adds live QR codes,
// offline lists and re-entry on top of this.
import { prisma } from '@/lib/prisma'
import { formatJm } from '@/lib/jm-time'

export type ScanResult =
  | { ok: true; status: 'VALID'; ticketId: string; holder: string; type: string; verified18: boolean; photoUrl: string | null }
  | { ok: false; status: 'ALREADY_USED'; at: string; holder: string }
  | { ok: false; status: 'WRONG_EVENT' | 'NOT_VALID'; reason: string }

export async function scanTicket(eventId: string, code: string, scannedAt = new Date()): Promise<ScanResult> {
  const ticket = await prisma.ticket.findUnique({
    where: { code: code.trim() },
    include: { user: { select: { name: true, idVerifiedAt: true, idPhotoUrl: true } }, event: { select: { id: true, adultOnly: true, title: true } } },
  })
  if (!ticket) return { ok: false, status: 'NOT_VALID', reason: 'No ticket with this code' }
  const holder = shortHolder(ticket.user.name)
  if (ticket.eventId !== eventId) return { ok: false, status: 'WRONG_EVENT', reason: `This ticket is for ${ticket.event.title}` }
  if (ticket.status === 'USED') return { ok: false, status: 'ALREADY_USED', at: formatJm(ticket.usedAt ?? scannedAt, { hour: 'numeric', minute: '2-digit' }), holder }
  if (ticket.status !== 'CONFIRMED') return { ok: false, status: 'NOT_VALID', reason: 'This ticket was cancelled or refunded' }
  const done = await prisma.ticket.updateMany({ where: { id: ticket.id, status: 'CONFIRMED' }, data: { status: 'USED', usedAt: scannedAt } })
  if (!done.count) {
    const now = await prisma.ticket.findUnique({ where: { id: ticket.id }, select: { usedAt: true } })
    return { ok: false, status: 'ALREADY_USED', at: formatJm(now?.usedAt ?? scannedAt, { hour: 'numeric', minute: '2-digit' }), holder }
  }
  const verified18 = Boolean(ticket.event.adultOnly && ticket.user.idVerifiedAt)
  return { ok: true, status: 'VALID', ticketId: ticket.id, holder, type: 'General', verified18, photoUrl: verified18 ? ticket.user.idPhotoUrl : null }
}

function shortHolder(name: string): string {
  const [first, ...rest] = name.trim().split(/\s+/)
  return rest.length ? `${first} ${rest[rest.length - 1][0]}.` : first
}
