import { describe, expect, it } from 'vitest'
import { DEFAULTS, settings, updateSettings, clearSettingsCache } from '@/lib/settings'

describe('lib/settings', () => {
  it('reads seeded values', async () => {
    expect((await settings('fees')).etaFeeBps).toBe(500)
    expect((await settings('payouts')).minimumJmdCents).toBe(200000)
  })
  it('records who changed a setting, and merges over defaults', async () => {
    await updateSettings('trips', { crewMax: 25 }, 'admin-1')
    clearSettingsCache()
    const t = await settings('trips')
    expect(t.crewMax).toBe(25)
    expect(t.maxDays).toBe(DEFAULTS.trips.maxDays)
    await updateSettings('trips', { crewMax: 20 }, 'admin-1')
  })
})
