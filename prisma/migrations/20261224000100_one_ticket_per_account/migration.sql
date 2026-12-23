-- Its own migration: Postgres only lets a new enum value (HELD) be used
-- once the migration that added it has committed.
-- Spec 5: one ticket per account per event, across every ticket type. A
-- partial unique index (Prisma can't express it), so two buys racing can't
-- both land. Older multi-ticket orders (no type) aren't covered.
CREATE UNIQUE INDEX "Ticket_one_per_account" ON "Ticket"("eventId", "userId")
  WHERE "typeId" IS NOT NULL AND "userId" IS NOT NULL AND "status" IN ('HELD', 'CONFIRMED', 'USED');
