'use client'

// Client helpers for the Business App screens.
import { apiJson, authHeaders } from '@/lib/api-client'
import { responseError } from '@/lib/errors'

export interface Business {
  id: string; name: string; state: string; stateReason: string | null; businessTypes: string[]
  category: string; city: string; neighborhood: string; description: string; images: string[]; phone: string | null
  hours: Record<string, [string, string][]> | null; priceRange: string; labels: string[]; bestTimes: string[]; visitMinutes: number | null
  adultOnly: boolean; closedToday: boolean; acceptsReservations: boolean; pendingChanges: Record<string, unknown> | null
  bank: { name: string; bank: string; last4: string } | null; payoutHoldUntil: string | null
  role: 'OWNER' | 'MANAGER' | 'STAFF' | 'DOOR' | null; permissions: string[]
}

export const STATE_TEXT: Record<string, string> = {
  APPLIED: 'Applied · set up your listing while ETA checks it',
  APPROVED: 'Approved · finish the checklist to go live',
  LIVE: 'Live · seen, paid and booked',
  DECLINED: 'Declined · see why, fix it and reapply',
  PAUSED: 'Paused · hidden, no new bookings',
  REMOVED: 'Removed from ETA',
}

export const money = (cents: number) => `US$${(cents / 100).toFixed(2)}`
export const clock = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Jamaica' })

/** apiJson plus an admin reason header (every admin change needs one). */
export async function adminJson<T = any>(url: string, reasonText: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(url, {
    method: init.method ?? 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json', 'X-Admin-Reason': encodeURIComponent(reasonText) }),
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  })
  if (!res.ok) throw await responseError(res)
  return res.json() as Promise<T>
}

export { apiJson }

export const field = { width: '100%', padding: 12, borderRadius: 12, border: '1px solid var(--separator)', background: 'var(--system-bg-elevated)', color: 'inherit', fontSize: 16, fontFamily: 'inherit' } as const
export const label = { display: 'block', fontSize: 13, fontWeight: 700, color: 'var(--label-secondary)', margin: '14px 0 6px' } as const
