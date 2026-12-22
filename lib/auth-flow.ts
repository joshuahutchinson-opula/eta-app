// lib/auth-flow.ts — the sign-in steps shared by the login screen (Spec 6):
// a device id per phone (so ETA can tell a new phone from a known one), and
// what happens right after any sign-in: links used before signing up
// (Bring Your Crew, a trip link, a partner hotel) and the guest's planned
// trip are sent to /api/account/claim. Saved places sync on their own
// (lib/saved.ts).
'use client'

import { authHeaders } from '@/lib/api-client'

const DEVICE_KEY = 'eta_device_id'
const PENDING_KEY = 'eta_pending_links'

export function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = crypto.randomUUID()
      localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return 'unknown'
  }
}

export interface PendingLinks { referralCode?: string; tripCode?: string; partnerCode?: string }

/** Remember a link opened before signing up (kept until the next sign-in). */
export function rememberLink(links: PendingLinks) {
  try {
    const prev = JSON.parse(localStorage.getItem(PENDING_KEY) || '{}')
    // Spec 2: the last invite link opened before sign-up wins.
    localStorage.setItem(PENDING_KEY, JSON.stringify({ ...prev, ...links, at: Date.now() }))
  } catch {}
}

/** POST helper for the sign-in calls: carries the device id. */
export async function authPost<T = any>(url: string, body: unknown): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId(), ...authHeaders() }, body: JSON.stringify(body) })
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) }
}

/** After any sign-in: link what was used before it. Never blocks the sign-in. */
export async function afterSignIn(): Promise<void> {
  try {
    const pending = JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') as PendingLinks & { at?: number }
    // Links are remembered for 30 days (Spec 2).
    if (pending.at && Date.now() - pending.at > 30 * 86_400_000) { localStorage.removeItem(PENDING_KEY); return }
    const trip = JSON.parse(localStorage.getItem('eta_guest_trip') || 'null')
    if (!pending.referralCode && !pending.tripCode && !pending.partnerCode && !trip) return
    const r = await authPost('/api/account/claim', { referralCode: pending.referralCode ?? null, tripCode: pending.tripCode ?? null, partnerCode: pending.partnerCode ?? null, trip })
    if (r.ok) {
      localStorage.removeItem(PENDING_KEY)
      localStorage.removeItem('eta_guest_trip')
    }
  } catch {}
}
