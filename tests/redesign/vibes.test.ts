// The first questions can pick more than one vibe (lib/vibes.ts).
import { beforeEach, describe, expect, it } from 'vitest'
import { readVibe, readVibes, saveVibes, vibeMoodNames } from '@/lib/vibes'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  ;(globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v) },
    removeItem: (k: string) => { store.delete(k) }
  }
})

describe('vibes', () => {
  it('saves several picks, the first as the single vibe', () => {
    saveVibes(['Chill', 'Adventure'])
    expect(readVibe()).toBe('Chill')
    expect(readVibes()).toEqual(['Chill', 'Adventure'])
    expect(vibeMoodNames()).toEqual(['R&R', 'Hangover Cures', 'Water Life', 'Solo Missions'])
  })

  it('reads a vibe saved by the older one-pick onboarding', () => {
    store.set('eta_vibe', 'Party')
    expect(readVibes()).toEqual(['Party'])
    expect(vibeMoodNames('Romance')).toEqual(['Just The Two Of Us', 'Golden Hour', 'Sunset Chaser'])
  })

  it('ignores unknown values', () => {
    store.set('eta_vibes', 'Party,Nope')
    expect(readVibes()).toEqual(['Party'])
  })
})
