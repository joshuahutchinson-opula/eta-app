'use client'

// Client helpers for the Business App screens.
import { apiJson } from '@/lib/api-client'

export interface Business {
  id: string; name: string; state: string; stateReason: string | null; businessTypes: string[]
  category: string; city: string; neighborhood: string; description: string; images: string[]; videos?: string[]; phone: string | null
  lat?: number | null; lng?: number | null; dishOfDay?: { name?: string; price?: number | null; imageUrl?: string | null; note?: string | null } | null
  hours: Record<string, [string, string][]> | null; priceRange: string; labels: string[]; bestTimes: string[]; visitMinutes: number | null
  adultOnly: boolean; closedToday: boolean; acceptsReservations: boolean; pendingChanges: Record<string, unknown> | null
  bank: { name: string; bank: string; last4: string } | null; payoutHoldUntil: string | null
  role: 'OWNER' | 'MANAGER' | 'STAFF' | 'DOOR' | null; permissions: string[]
}

export { apiJson }
