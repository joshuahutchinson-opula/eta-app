// lib/format.ts — small display helpers safe for client components.
import { cityName } from '@/lib/regions'

export function formatCity(city: string): string {
  return cityName(city)
}

/** Website prices: whole dollars, or "Free" (never "$0"). */
export function webPrice(price: number, free: string): string {
  return price > 0 ? `$${Math.round(price)}` : free
}
