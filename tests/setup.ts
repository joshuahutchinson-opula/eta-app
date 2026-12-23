// Runs in each test file before its tests: seeds the settings table so
// lib/settings.ts reads real rows, the same as in production.
import { beforeAll } from 'vitest'

beforeAll(async () => {
  const { seedSettings } = await import('@/lib/settings')
  await seedSettings()
})
