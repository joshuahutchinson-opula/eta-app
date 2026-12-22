// Prints INSERT statements for lib/settings.ts DEFAULTS (used to write the
// seeding part of a migration when a settings group is added).
import { DEFAULTS } from '../lib/settings'
const q = (s: string) => `'${s.replace(/'/g, "''")}'`
for (const [k, v] of Object.entries(DEFAULTS)) {
  console.log(`INSERT INTO "Setting" ("key", "value", "updatedAt", "updatedBy") VALUES (${q(k)}, ${q(JSON.stringify(v))}::jsonb, CURRENT_TIMESTAMP, 'seed') ON CONFLICT ("key") DO NOTHING;`)
}
process.exit(0)
