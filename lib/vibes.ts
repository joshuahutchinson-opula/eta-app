// lib/vibes.ts — the onboarding vibe pick (localStorage eta_vibe) and the
// seeded moods it stands for. Home and the planning survey preselect these.
'use client'

export const VIBES = ['Party', 'Chill', 'Adventure', 'Romance'] as const
export type Vibe = (typeof VIBES)[number]

const VIBE_MOODS: Record<Vibe, string[]> = {
  Party: ['Out Til Sunrise', 'Rum & Bass', 'Party Time'],
  Chill: ['R&R', 'Hangover Cures'],
  Adventure: ['Water Life', 'Solo Missions'],
  Romance: ['Just The Two Of Us', 'Golden Hour', 'Sunset Chaser']
}

export function readVibe(): Vibe | null {
  try {
    const v = localStorage.getItem('eta_vibe')
    return (VIBES as readonly string[]).includes(v ?? '') ? (v as Vibe) : null
  } catch {
    return null
  }
}

/** Every vibe picked in onboarding (one or more); the first is also eta_vibe. */
export function readVibes(): Vibe[] {
  try {
    const list = (localStorage.getItem('eta_vibes') ?? '').split(',').filter((v): v is Vibe => (VIBES as readonly string[]).includes(v))
    if (list.length) return list
  } catch {}
  const one = readVibe()
  return one ? [one] : []
}

/** Saves the onboarding picks (none clears them). */
export function saveVibes(picked: readonly Vibe[]) {
  try {
    if (picked.length) { localStorage.setItem('eta_vibe', picked[0]); localStorage.setItem('eta_vibes', picked.join(',')) }
    else { localStorage.removeItem('eta_vibes') }
  } catch {}
}

/** Mood names (seeded or Home's display names) that match the saved vibe(s). */
export function vibeMoodNames(vibe: Vibe | null = null): string[] {
  const list = vibe ? [vibe] : readVibes()
  return list.flatMap(v => VIBE_MOODS[v])
}
