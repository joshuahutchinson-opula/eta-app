// lib/ticket-qr.ts — what a ticket's QR holds (Spec 5). Runs on the server,
// in the guest's app and on the door phone (Web Crypto only, no database).
//
// Fixed QR (the default): ETA-TK.<code>. One scan in; it stops working when
// the event ends, or at once when the ticket is sent on (a new code).
// Live QR: ETA-TL.<ticketId>.<window>.<sig>, a new code every 30 seconds made
// from the ticket's secret, so a screenshot stops working within a minute.
// The app keeps the secret once loaded that day, so it works offline.

export const ROTATE_SECONDS = 30
export const VALID_SECONDS = 60

const enc = new TextEncoder()
const hex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')

export async function sha256(text: string): Promise<string> {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)))
}

async function sign(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(message))).slice(0, 12)
}

export const windowAt = (atMs: number) => Math.floor(atMs / 1000 / ROTATE_SECONDS)

export const fixedPayload = (code: string) => `ETA-TK.${code}`

export async function livePayload(ticketId: string, secret: string, atMs = Date.now()): Promise<string> {
  const w = windowAt(atMs)
  return `ETA-TL.${ticketId}.${w}.${await sign(secret, `${ticketId}.${w}`)}`
}

export type Parsed = { kind: 'fixed'; code: string } | { kind: 'live'; ticketId: string; window: number; sig: string } | { kind: 'bad' }

export function parseQr(raw: string): Parsed {
  const s = raw.trim()
  if (s.startsWith('ETA-TL.')) {
    const [, ticketId, w, sig] = s.split('.')
    if (ticketId && /^\d+$/.test(w ?? '') && sig) return { kind: 'live', ticketId, window: Number(w), sig }
    return { kind: 'bad' }
  }
  const code = s.startsWith('ETA-TK.') ? s.slice(7) : s
  return /^[A-Z0-9-]{4,40}$/i.test(code) ? { kind: 'fixed', code: code.toUpperCase() } : { kind: 'bad' }
}

/** A live code is good when its signature matches and it's no older than 60 seconds. */
export async function checkLive(p: { ticketId: string; window: number; sig: string }, secret: string, nowMs: number): Promise<'ok' | 'old' | 'bad'> {
  if ((await sign(secret, `${p.ticketId}.${p.window}`)) !== p.sig) return 'bad'
  const age = nowMs / 1000 - p.window * ROTATE_SECONDS
  if (age > VALID_SECONDS) return 'old'
  if (age < -ROTATE_SECONDS) return 'bad' // from the future: a clock far out
  return 'ok'
}
