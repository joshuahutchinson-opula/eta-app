-- Stage 8 data: every points balance becomes the sum of its ledger lines (Spec 1).
-- Spendable: any difference between User.points and its lines gets one opening line.
INSERT INTO "PointsLedger" ("id", "points", "kind", "reason", "sourceType", "sourceId", "createdAt", "userId")
SELECT 'open-p-' || u."id", u."points" - COALESCE(l.total, 0), 'opening', 'opening', 'opening', 'spendable', CURRENT_TIMESTAMP, u."id"
FROM "User" u LEFT JOIN (SELECT "userId", SUM("points") AS total FROM "PointsLedger" GROUP BY "userId") l ON l."userId" = u."id"
WHERE u."points" - COALESCE(l.total, 0) <> 0;

-- Lifetime: earns minus take-backs; any difference from User.lifetimePoints gets one opening line
-- that counts toward lifetime (and tier) only.
INSERT INTO "PointsLedger" ("id", "points", "kind", "reason", "sourceType", "sourceId", "createdAt", "userId")
SELECT 'open-l-' || u."id", u."lifetimePoints" - COALESCE(l.total, 0), 'opening_lifetime', 'opening_lifetime', 'opening', 'lifetime', CURRENT_TIMESTAMP, u."id"
FROM "User" u LEFT JOIN (SELECT "userId", SUM("points") AS total FROM "PointsLedger" WHERE "kind" IN ('earn', 'refund') GROUP BY "userId") l ON l."userId" = u."id"
WHERE u."lifetimePoints" - COALESCE(l.total, 0) <> 0;

-- Referrals: the old PENDING is Joined, with the 90-day deadline from sign-up.
UPDATE "Referral" r SET "status" = 'JOINED', "expiresAt" = u."createdAt" + INTERVAL '90 days'
FROM "User" u WHERE u."id" = r."refereeId" AND r."status" = 'PENDING';
ALTER TABLE "Referral" ALTER COLUMN "status" SET DEFAULT 'JOINED';
