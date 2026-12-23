// lib/booking-notices.ts — the short sequence every booking sends (Spec 3,
// "Reminders and notifications"). Each one goes once: the inbox key is
// booking:<id>:<event> (reminders end :day / :hour, which is how WhatsApp
// tells them apart). The customer and the vendor's team each get only their
// own column of the table.
import { prisma } from '@/lib/prisma'
import { notifyUser } from '@/lib/notify'
import { formatJm, jmDay, jmDayEnd, jmDayStart } from '@/lib/jm-time'
import { shortName } from '@/lib/privacy'
import { promptReview } from '@/lib/review-prompts'

export type BookingEvent =
  | 'confirmed' | 'requested' | 'request_reminder' | 'accepted' | 'accepted_topup'
  | 'declined' | 'no_reply' | 'lapsed' | 'suggested'
  | 'reminder_24h' | 'reminder_2h' | 'changed' | 'cancelled' | 'vendor_cancelled' | 'completed'

const when = (d: Date) => `${formatJm(d, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`
const money = (cents: number) => `US$${(cents / 100).toFixed(2)}`

/** The vendor's team that runs bookings: owners, managers and staff. */
export async function bookingTeam(vendorId: string): Promise<string[]> {
  const rows = await prisma.businessMember.findMany({ where: { vendorId, removedAt: null, role: { in: ['OWNER', 'MANAGER', 'STAFF'] } }, select: { userId: true } })
  return rows.map(r => r.userId)
}

/** Sends one event's messages. True when anything new went out. */
export async function bookingNotice(bookingId: string, event: BookingEvent, extra: { at?: string; partySize?: number } = {}): Promise<boolean> {
  const b = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { bookable: { select: { name: true } }, vendor: { select: { id: true, name: true } }, user: { select: { name: true } } },
  })
  if (!b) return false
  const place = b.vendor?.name ?? b.bookable?.name ?? 'your booking'
  const what = b.bookable?.name && b.vendor?.name && b.bookable.name !== b.vendor.name ? `${b.bookable.name}, ${b.vendor.name}` : place
  const guest = shortName(b.user.name).split(' ')[0] || 'A guest'
  const url = `/bookings/${b.id}`
  const vendorUrl = b.vendorId ? `/biz/${b.vendorId}` : '/biz'
  const base = `booking:${b.id}`
  const sent: boolean[] = []

  const toGuest = (key: string, title: string, body: string, link = url) =>
    notifyUser(b.userId, 'bookings', `${base}:${key}`, { title, body, url: link }).then(x => sent.push(x))
  const toVendor = async (key: string, title: string, body: string) => {
    if (!b.vendorId) return
    for (const uid of await bookingTeam(b.vendorId)) sent.push(await notifyUser(uid, 'bookings', `${base}:${key}`, { title, body, url: vendorUrl }))
  }

  switch (event) {
    case 'confirmed':
      await toGuest('confirmed', `Confirmed: ${what}`, `${when(b.date)}, ${people(b.partySize)} · Add to calendar`, `${url}?calendar=1`)
      await toVendor('new', `New booking: ${guest}`, `${people(b.partySize)}, ${when(b.date)}`)
      break
    case 'requested':
      await toGuest('requested', `Request sent to ${place}`, `${when(b.date)}, ${people(b.partySize)}. Nothing is charged until they accept.`)
      await toVendor('new', `New request: accept or decline`, `${guest}, ${people(b.partySize)}, ${when(b.date)}`)
      break
    case 'request_reminder':
      await toVendor('nudge', `Request waiting: accept or decline`, `${guest}, ${people(b.partySize)}, ${when(b.date)}`)
      break
    case 'accepted':
      await toGuest('accepted', `Confirmed: ${what}`, `${when(b.date)}, ${people(b.partySize)} · Add to calendar`, `${url}?calendar=1`)
      break
    case 'accepted_topup':
      await toGuest('accepted_topup', `${place} accepted: top up to confirm`, `Top up your wallet by ${b.payBy ? formatJm(b.payBy, { hour: 'numeric', minute: '2-digit' }) : 'soon'} or the booking lapses. Nothing has been charged.`)
      break
    case 'declined':
    case 'no_reply':
    case 'lapsed': {
      const refund = b.paidCents > 0 ? `Refund sent: ${money(b.paidCents)}. ` : 'Nothing was charged. '
      const head = event === 'declined' ? `Declined: ${place}` : event === 'no_reply' ? `${place} didn’t reply` : `Booking lapsed: ${place}`
      await toGuest(event, head, `${refund}Here are similar places.`, `/explore?similar=${b.vendorId ?? ''}`)
      break
    }
    case 'suggested':
      await toGuest('suggested', `${place} suggested another time`, `${b.suggestedTime ? when(b.suggestedTime) : 'Another time'} works for them. Nothing was charged.`, url)
      break
    case 'reminder_24h':
      await toGuest('day', `Tomorrow ${formatJm(b.date, { hour: 'numeric', minute: '2-digit' })} at ${place}`, 'Change or cancel in the app.')
      if (b.vendorId) {
        // The vendor gets tomorrow's list once a day, not one message per booking.
        const day = jmDay(b.date)
        const n = await prisma.booking.count({ where: { vendorId: b.vendorId, status: 'CONFIRMED', date: { gte: jmDayStart(day), lte: jmDayEnd(day) } } })
        for (const uid of await bookingTeam(b.vendorId)) {
          sent.push(await notifyUser(uid, 'bookings', `vendor:${b.vendorId}:tomorrow:${day}`, { title: 'Tomorrow’s list', body: `${n} booking${n === 1 ? '' : 's'} tomorrow`, url: vendorUrl }))
        }
      }
      break
    case 'reminder_2h':
      await toGuest('hour', `In 2 hours: ${place}`, `${formatJm(b.date, { hour: 'numeric', minute: '2-digit' })} · Directions and travel time`, `${url}?directions=1`)
      break
    case 'changed': {
      const at = new Date(extra.at ?? b.date)
      const line = `Now ${when(at)}, ${people(extra.partySize ?? b.partySize)}`
      const key = `changed:${at.toISOString()}:${extra.partySize ?? b.partySize}`
      await toGuest(key, `Changed: ${place}`, line)
      await toVendor(key, `Booking changed: ${guest}`, line)
      break
    }
    case 'cancelled': {
      const refund = Math.round((b.refundAmount ?? 0) * 100)
      await toGuest('cancelled', `Cancelled: ${place}`, refund > 0 ? `Refund sent: ${money(refund)}` : 'No refund under the cancellation rule')
      await toVendor('cancelled', `Cancelled: ${guest}`, `${people(b.partySize)}, ${when(b.date)}`)
      break
    }
    case 'vendor_cancelled': {
      const refund = Math.round((b.refundAmount ?? 0) * 100)
      await toGuest('cancelled', `Sorry: ${place} cancelled`, `${refund > 0 ? `Full refund sent: ${money(refund)}. ` : ''}Here are nearby alternatives.`, `/explore?similar=${b.vendorId ?? ''}`)
      await toVendor('cancelled', `You cancelled ${guest}’s booking`, `${people(b.partySize)}, ${when(b.date)}`)
      break
    }
    case 'completed':
      // "How was <place>?" (no points for reviews).
      if (b.vendorId) await promptReview(b.userId, b.vendorId, 'visit', b.id)
      sent.push(true)
      break
  }
  return sent.some(Boolean)
}
