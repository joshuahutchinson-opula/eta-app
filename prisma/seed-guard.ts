// prisma/seed-guard.ts — the names of the old demo vendors (seeded before the
// isMock flag existed). The demo seed scripts are gone so demo data can't
// come back; scripts/remove-mock-data.ts uses this list to find leftovers.
export const MOCK_VENDOR_NAMES = [
  'Push Cart', 'Blue Mahoe', 'Coral Reef',
  'MoBay Jerk House', "Doctor's Cave Beach Bar", 'MoBay Watersports',
  'Negril Licensed Taxi Stand', 'West End Route Taxis', 'MBJ Airport Transfers', 'Hip Strip Licensed Taxis'
]

/**
 * Seed scripts call this first: it stops the script when it would write to
 * production (NODE_ENV or Railway's environment says production, or the
 * database URL is a Railway one). There's no override.
 */
export function refuseInProduction(script: string): void {
  const url = process.env.DATABASE_URL ?? ''
  const prod =
    process.env.NODE_ENV === 'production' ||
    /^production$/i.test(process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.RAILWAY_ENVIRONMENT ?? '') ||
    /rlwy\.net|railway\.internal|railway\.app/i.test(url)
  if (prod) {
    console.error(`${script} is a seed script and refuses to run against production.`)
    process.exit(1)
  }
}
