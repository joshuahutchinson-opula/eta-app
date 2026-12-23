// Resets and migrates the test database once before each run.
import { execSync } from 'node:child_process'

export default function setup() {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@localhost:5433/eta_test'
  // Never point this at a real database: the name must say it's a test one.
  if (!/test/i.test(new URL(url).pathname)) throw new Error(`Refusing to reset ${new URL(url).pathname}: not a test database`)
  execSync('npx prisma migrate reset --force --skip-seed --skip-generate', {
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'ignore',
  })
}
