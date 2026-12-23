// lib/booking-offline.ts — the Business App's door check with no signal
// (Spec 3): today's bookings and their payment status are kept on the phone
// (the Today list, cached by public/biz-sw.js and in localStorage), so a
// scanned QR, a typed code or a tapped name still shows the right status.
// Runs in the browser; no server imports.

export interface TodayRow {
  id: string
  code: string | null
  name: string
  partySize: number
  date: string | Date
  status: string
  proof: 'PAID_IN_FULL' | 'DEPOSIT' | 'PAY_AT_PLACE' | 'FREE'
  dueCents: number
  paidCents: number
}

export type OfflineResult =
  | { valid: true; offline: true; bookingId: string; status: TodayRow['proof']; paidCents: number; dueCents: number; name: string; partySize: number }
  | { valid: false; offline: true; reason: 'NOT_FOUND' | 'CANCELLED'; message: string }

export function offlineCheck(rows: TodayRow[], input: { code?: string; bookingId?: string }): OfflineResult {
  const code = (input.code ?? '').trim().toUpperCase().replace(/^ETA-BK:/, '')
  const row = rows.find(r => (input.bookingId && r.id === input.bookingId) || (code && r.code === code))
  // Today's list holds only this business's bookings for today: anything else isn't in it.
  if (!row) return { valid: false, offline: true, reason: 'NOT_FOUND', message: 'Not valid: not one of today’s bookings here' }
  if (!['CONFIRMED', 'COMPLETED'].includes(row.status)) return { valid: false, offline: true, reason: 'CANCELLED', message: `Not valid: this booking is ${row.status.toLowerCase().replace('_', '-')}` }
  const extra = row.partySize > 1 ? ` + ${row.partySize - 1}` : ''
  return { valid: true, offline: true, bookingId: row.id, status: row.proof, paidCents: row.paidCents, dueCents: row.dueCents, name: `${row.name.split(' ')[0]}${extra}`, partySize: row.partySize }
}
