import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

// Tests run against a real Postgres test database (TEST_DATABASE_URL), reset
// and migrated once before each run by tests/global-setup.ts. Files run one
// at a time because they share that database.
const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5433/eta_test'

export default defineConfig({
  resolve: { alias: { '@': resolve(__dirname) } },
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    fileParallelism: false,
    testTimeout: 20000,
    hookTimeout: 60000,
    env: { DATABASE_URL: TEST_DB, TEST_DATABASE_URL: TEST_DB, NODE_ENV: 'test', JWT_SECRET: 'test-secret', PAYMENTS_LIVE: 'false', EMAIL_API_KEY: 'test', NEXT_PUBLIC_SITE_URL: 'https://eta.test' },
  },
})
