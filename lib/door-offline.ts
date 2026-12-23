// lib/door-offline.ts — Door mode with no signal (Spec 5). Before doors open
// the phone downloads the guest list; scans are checked against it and kept
// on the phone, then synced (POST .../door/sync) when the signal is back.
// The server applies every phone's scans in time order, so a ticket two
// entrances let in offline shows Already used on the second once they sync.
// Client-safe: no database.
import { checkLive, parseQr, sha256 } from '@/lib/ticket-qr'

export interface DoorRow {
  ticketId: string
  /** sha256 of the fixed code (fixed-QR events). */
  codeHash: string | null
  /** Live-QR events: the secret the door checks codes against. */
  liveSecret: string | null
  holder: string
  type: string
  table: string | null
  status: 'VALID' | 'IN' | 'OUT'
  at: string | null
  verified18: boolean
  photoUrl: string | null
}

export interface DoorList { eventId: string; qrMode: 'FIXED' | 'LIVE'; reentry: boolean; endsAt: string; rows: DoorRow[]; at: string }

export interface LocalScan { code: string; ticketId: string | null; direction: 'IN' | 'OUT'; scannedAt: string; result: string }

export type OfflineResult =
  | { ok: true; status: 'VALID' | 'WELCOME_BACK' | 'OUT'; row: DoorRow }
  | { ok: false; status: 'ALREADY_USED'; at: string | null; row: DoorRow }
  | { ok: false; status: 'NOT_VALID' | 'WRONG_EVENT'; reason: string }

/** Checks one scan against the downloaded list and the scans this phone already made. */
export async function offlineScan(list: DoorList, raw: string, local: LocalScan[], nowMs = Date.now(), direction: 'IN' | 'OUT' = 'IN'): Promise<OfflineResult> {
  const p = parseQr(raw)
  if (p.kind === 'bad') return { ok: false, status: 'NOT_VALID', reason: 'Not an ETA ticket' }
  let row: DoorRow | undefined
  if (p.kind === 'live') {
    if (list.qrMode !== 'LIVE') return { ok: false, status: 'NOT_VALID', reason: 'Not a ticket for this event' }
    row = list.rows.find(r => r.ticketId === p.ticketId)
    if (!row?.liveSecret) return { ok: false, status: 'WRONG_EVENT', reason: 'Not on this event’s list' }
    const c = await checkLive(p, row.liveSecret, nowMs)
    if (c !== 'ok') return { ok: false, status: 'NOT_VALID', reason: c === 'old' ? 'Old code: ask them to open the ticket in the app' : 'Not a valid code' }
  } else {
    if (list.qrMode === 'LIVE') return { ok: false, status: 'NOT_VALID', reason: 'This event uses live tickets: open it in the app' }
    if (nowMs > Date.parse(list.endsAt)) return { ok: false, status: 'NOT_VALID', reason: 'The event is over' }
    const h = await sha256(p.code)
    row = list.rows.find(r => r.codeHash === h)
    if (!row) return { ok: false, status: 'NOT_VALID', reason: 'Not on this event’s list (or sent on to someone else)' }
  }
  // The latest of the list and this phone's own scans.
  const mine = local.filter(s => s.ticketId === row!.ticketId && s.result !== 'NOT_VALID' && s.result !== 'ALREADY_USED').sort((a, b) => a.scannedAt.localeCompare(b.scannedAt)).pop()
  const state = mine ? (mine.direction === 'IN' ? 'IN' : 'OUT') : row.status
  if (direction === 'OUT') {
    if (!list.reentry || state !== 'IN') return { ok: false, status: 'NOT_VALID', reason: list.reentry ? 'Not checked in' : 'No re-entry at this event' }
    return { ok: true, status: 'OUT', row }
  }
  if (state === 'IN') return { ok: false, status: 'ALREADY_USED', at: mine?.scannedAt ?? row.at, row }
  if (state === 'OUT') return list.reentry ? { ok: true, status: 'WELCOME_BACK', row } : { ok: false, status: 'ALREADY_USED', at: row.at, row }
  return { ok: true, status: 'VALID', row }
}
