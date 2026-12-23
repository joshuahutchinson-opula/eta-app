// One ticket per account per event (Spec 5) is enforced by a partial unique
// index that Prisma's schema can't express. A future `prisma migrate diff`
// would offer to drop it; this test fails if it's ever lost.
import { describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'

describe('Ticket_one_per_account index', () => {
  it('exists after migrations, unique and partial on eventId and userId', async () => {
    const rows = await prisma.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'Ticket' AND indexname = 'Ticket_one_per_account'`
    expect(rows).toHaveLength(1)
    const def = rows[0].indexdef
    expect(def).toMatch(/^CREATE UNIQUE INDEX/)
    expect(def).toContain('("eventId", "userId")')
    expect(def).toMatch(/WHERE/)
    expect(def).toMatch(/HELD/)
    expect(def).toMatch(/CONFIRMED/)
    expect(def).toMatch(/USED/)
  })
})
