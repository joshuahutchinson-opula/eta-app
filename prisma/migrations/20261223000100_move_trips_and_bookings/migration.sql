-- Spec 4 + Spec 3: move travel trips, group trips and crew groups into the one
-- Trip, and reservation requests and experiences into the one booking system.
-- Each source row is moved once (Trip.legacyKey is unique), then the old
-- tables are dropped. Nothing is deleted before it has been copied.

-- Jamaica day of a UTC timestamp.
CREATE OR REPLACE FUNCTION pg_temp.jm_day(ts timestamp) RETURNS text AS $$
  SELECT to_char((ts AT TIME ZONE 'UTC') AT TIME ZONE 'America/Jamaica', 'YYYY-MM-DD')
$$ LANGUAGE sql IMMUTABLE;
-- A 6-letter code from an id (letters only, no I or O).
CREATE OR REPLACE FUNCTION pg_temp.letters(src text, n int) RETURNS text AS $$
  SELECT translate(upper(substr(md5(src), 1, n)), '0123456789', 'GHJKLMNPQR')
$$ LANGUAGE sql IMMUTABLE;

-- 1. Travel trips become trips.
INSERT INTO "Trip" ("id", "slug", "name", "status", "source", "city", "date", "createdAt", "updatedAt", "ownerId",
  "kind", "state", "startDay", "endDay", "stayName", "stayCity", "stayAccommodationId", "stayLat", "stayLng", "partnerPropertyId",
  "arrivalAirport", "activatedAt", "endedAt", "cancelledAt", "linkCode", "linkEnabled", "welcomeBackRedemptionId", "legacyKey")
SELECT 'tt' || substr(t."id", 3), 'trip-' || lower(t."inviteCode"), initcap(replace(t."city"::text, '_', ' ')) || ' trip',
  (CASE t."status" WHEN 'ENDED' THEN 'COMPLETED' WHEN 'CANCELLED' THEN 'CANCELLED' WHEN 'ACTIVE' THEN 'BOOKED' ELSE 'PLANNING' END)::"TripStatus",
  'travel', t."city", t."startDate", t."createdAt", t."updatedAt", t."ownerId",
  CASE WHEN t."kind" = 'GETAWAY' THEN 'GETAWAY' ELSE 'VISIT' END,
  (CASE WHEN t."status" IN ('UPCOMING', 'ACTIVE', 'ENDED', 'CANCELLED') THEN t."status" ELSE 'UPCOMING' END)::"TripState",
  pg_temp.jm_day(t."startDate"), pg_temp.jm_day(t."endDate"), t."stayName", t."stayCity", t."stayAccommodationId", t."stayLat", t."stayLng", t."partnerPropertyId",
  t."arrivalAirport", t."arrivedAt", t."endedAt", CASE WHEN t."status" = 'CANCELLED' THEN t."updatedAt" END,
  t."inviteCode", t."status" <> 'CANCELLED', t."welcomeBackRedemptionId", 'travel:' || t."id"
FROM "TravelTrip" t
ON CONFLICT ("legacyKey") DO NOTHING;

INSERT INTO "TripLeg" ("id", "city", "startDay", "endDay", "order", "tripId")
SELECT 'tl' || substr(l."id", 3), l."city", pg_temp.jm_day(l."startDate"), pg_temp.jm_day(l."endDate"), l."order", tr."id"
FROM "TravelTripLeg" l JOIN "Trip" tr ON tr."legacyKey" = 'travel:' || l."tripId";
-- A travel trip without legs gets one leg: its town and dates.
INSERT INTO "TripLeg" ("id", "city", "startDay", "endDay", "order", "tripId")
SELECT 'tl' || substr(tr."id", 3), tr."city", tr."startDay", tr."endDay", 0, tr."id"
FROM "Trip" tr WHERE tr."legacyKey" LIKE 'travel:%' AND NOT EXISTS (SELECT 1 FROM "TripLeg" x WHERE x."tripId" = tr."id");

-- The organiser and the members, with their names.
INSERT INTO "TripMember" ("id", "name", "isOwner", "status", "joinedAt", "tripId", "userId")
SELECT 'tm' || substr(tr."id", 3), u."name", true, 'joined', t."createdAt", tr."id", t."ownerId"
FROM "TravelTrip" t JOIN "Trip" tr ON tr."legacyKey" = 'travel:' || t."id" JOIN "User" u ON u."id" = t."ownerId"
ON CONFLICT ("tripId", "userId") DO NOTHING;
INSERT INTO "TripMember" ("id", "name", "isOwner", "status", "joinedAt", "tripId", "userId")
SELECT 'tm' || substr(m."id", 3), u."name", false, 'joined', m."joinedAt", tr."id", m."userId"
FROM "TravelTripMember" m JOIN "Trip" tr ON tr."legacyKey" = 'travel:' || m."tripId" JOIN "User" u ON u."id" = m."userId"
ON CONFLICT ("tripId", "userId") DO NOTHING;

INSERT INTO "TripChange" ("id", "startDay", "endDay", "status", "createdAt", "resolvedAt", "tripId", "proposedById")
SELECT 'tc' || substr(c."id", 3), pg_temp.jm_day(c."startDate"), pg_temp.jm_day(c."endDate"),
  CASE c."status" WHEN 'applied' THEN 'approved' ELSE c."status" END, c."createdAt", c."resolvedAt", tr."id", c."proposedById"
FROM "TravelTripChange" c JOIN "Trip" tr ON tr."legacyKey" = 'travel:' || c."tripId";

-- 2. Group trips are already trips: give them dates, a state, a leg and a link.
UPDATE "Trip" SET
  "startDay" = pg_temp.jm_day(COALESCE("date", "createdAt")),
  "endDay" = pg_temp.jm_day(COALESCE("date", "createdAt")),
  "kind" = 'GETAWAY',
  "state" = (CASE
    WHEN "status" = 'CANCELLED' THEN 'CANCELLED'
    WHEN "status" = 'COMPLETED' THEN 'ENDED'
    WHEN pg_temp.jm_day(COALESCE("date", "createdAt")) < pg_temp.jm_day(now()::timestamp) THEN 'ENDED'
    ELSE 'UPCOMING' END)::"TripState",
  "linkCode" = pg_temp.letters("id", 8),
  "legacyKey" = 'group:' || "id"
WHERE "legacyKey" IS NULL;
INSERT INTO "TripLeg" ("id", "city", "startDay", "endDay", "order", "tripId")
SELECT 'tl' || substr(tr."id", 3), tr."city", tr."startDay", tr."endDay", 0, tr."id"
FROM "Trip" tr WHERE tr."legacyKey" LIKE 'group:%' AND NOT EXISTS (SELECT 1 FROM "TripLeg" x WHERE x."tripId" = tr."id");
-- A group trip's one booking is in the trip.
UPDATE "Booking" b SET "tripId" = tr."id" FROM "Trip" tr WHERE tr."bookingId" = b."id" AND b."tripId" IS NULL;

-- 3. Crew groups become (past) trips holding the same people, so nothing is lost.
INSERT INTO "Trip" ("id", "slug", "name", "status", "source", "city", "createdAt", "updatedAt", "ownerId",
  "kind", "state", "startDay", "endDay", "endedAt", "linkCode", "linkEnabled", "legacyKey")
SELECT 'cg' || substr(g."id", 3), 'crew-' || lower(g."code"), g."name", 'COMPLETED'::"TripStatus", 'crew',
  COALESCE(u."stayCity", 'NEGRIL'::"City"), g."createdAt", g."createdAt", g."creatorId",
  'GETAWAY', 'ENDED'::"TripState", pg_temp.jm_day(g."createdAt"), pg_temp.jm_day(g."createdAt"), g."createdAt",
  'CREW' || pg_temp.letters(g."id", 6), false, 'crew:' || g."id"
FROM "CrewGroup" g JOIN "User" u ON u."id" = g."creatorId"
ON CONFLICT ("legacyKey") DO NOTHING;
INSERT INTO "TripLeg" ("id", "city", "startDay", "endDay", "order", "tripId")
SELECT 'tl' || substr(tr."id", 3), tr."city", tr."startDay", tr."endDay", 0, tr."id"
FROM "Trip" tr WHERE tr."legacyKey" LIKE 'crew:%' AND NOT EXISTS (SELECT 1 FROM "TripLeg" x WHERE x."tripId" = tr."id");
INSERT INTO "TripMember" ("id", "name", "isOwner", "status", "joinedAt", "tripId", "userId", "lat", "lng")
SELECT 'cm' || substr(m."id", 3), u."name", m."userId" = g."creatorId", CASE WHEN m."isActive" THEN 'joined' ELSE 'left' END, m."joinedAt", tr."id", m."userId",
  NULLIF(m."lastLocation"->>'lat', '')::float, NULLIF(m."lastLocation"->>'lng', '')::float
FROM "CrewMember" m JOIN "CrewGroup" g ON g."id" = m."groupId" JOIN "Trip" tr ON tr."legacyKey" = 'crew:' || g."id" JOIN "User" u ON u."id" = m."userId"
ON CONFLICT ("tripId", "userId") DO NOTHING;
INSERT INTO "TripMember" ("id", "name", "isOwner", "status", "joinedAt", "tripId", "userId")
SELECT 'cc' || substr(tr."id", 3), u."name", true, 'joined', g."createdAt", tr."id", g."creatorId"
FROM "CrewGroup" g JOIN "Trip" tr ON tr."legacyKey" = 'crew:' || g."id" JOIN "User" u ON u."id" = g."creatorId"
ON CONFLICT ("tripId", "userId") DO NOTHING;

-- 4. Bookings: requests get their new state name, a code, a payment and amounts.
UPDATE "Booking" SET "status" = 'REQUESTED' WHERE "status" = 'PENDING';
UPDATE "Booking" b SET
  "code" = pg_temp.letters(b."id", 6),
  "kind" = CASE WHEN b."transferServiceId" IS NOT NULL THEN 'RIDE' WHEN b."experienceId" IS NOT NULL THEN 'EXPERIENCE' WHEN b."accommodationId" IS NOT NULL THEN 'STAY' ELSE 'TABLE' END,
  "payment" = CASE WHEN b."totalPrice" > 0 THEN 'PAY_NOW' ELSE 'FREE' END,
  "priceCents" = round(b."totalPrice" * 100)::int,
  "places" = b."partySize",
  "paidCents" = COALESCE((SELECT round(sum(t."amount") * 100)::int FROM "Transaction" t WHERE t."bookingId" = b."id" AND t."type" = 'PAYMENT' AND t."status" = 'COMPLETED'), 0),
  "completedAt" = CASE WHEN b."status" = 'COMPLETED' THEN b."updatedAt" END
WHERE b."code" IS NULL;

-- 5. Reservation requests (tables) become TABLE bookings.
INSERT INTO "Booking" ("id", "status", "date", "time", "partySize", "totalPrice", "createdAt", "updatedAt", "userId", "vendorId",
  "kind", "code", "payment", "places", "note", "acceptedAt", "declinedAt", "declineReason", "completedAt")
SELECT 'rr' || substr(r."id", 3),
  (CASE r."status" WHEN 'REQUESTED' THEN 'REQUESTED' WHEN 'CONFIRMED' THEN 'CONFIRMED' WHEN 'DECLINED' THEN 'DECLINED' ELSE 'COMPLETED' END)::"BookingStatus",
  r."date", r."time", r."partySize", 0, r."createdAt", COALESCE(r."respondedAt", r."createdAt"), r."userId", r."vendorId",
  'TABLE', pg_temp.letters(r."id", 6), 'FREE', 1, r."note",
  CASE WHEN r."status" IN ('CONFIRMED', 'COMPLETED') THEN r."respondedAt" END,
  CASE WHEN r."status" = 'DECLINED' THEN r."respondedAt" END,
  CASE WHEN r."status" = 'DECLINED' THEN 'VENDOR' END,
  CASE WHEN r."status" = 'COMPLETED' THEN r."respondedAt" END
FROM "ReservationRequest" r
ON CONFLICT ("id") DO NOTHING;

-- 6. Each experience becomes a bookable (its times, places, price and rule).
INSERT INTO "Bookable" ("id", "kind", "name", "times", "placesPerTime", "countBy", "partyMax", "confirmMode", "payment", "priceCents", "perPerson", "rule", "updatedAt", "vendorId", "experienceId")
SELECT 'bk' || substr(e."id", 3), 'EXPERIENCE', e."name",
  (SELECT jsonb_object_agg(d, to_jsonb(e."startTimes")) FROM unnest(ARRAY['mon','tue','wed','thu','fri','sat','sun']) d),
  COALESCE(e."capacityPerSlot", 20), 'PEOPLE', COALESCE(e."maxPartySize", 8), 'INSTANT',
  CASE WHEN e."price" > 0 THEN 'PAY_NOW' ELSE 'FREE' END, round(e."price" * 100)::int, true, upper(e."cancellationTier"), now(),
  (SELECT s."vendorId" FROM "ExperienceStop" s WHERE s."experienceId" = e."id" AND s."vendorId" IS NOT NULL ORDER BY s."order" LIMIT 1),
  e."id"
FROM "Experience" e
ON CONFLICT ("experienceId") DO NOTHING;
UPDATE "Booking" b SET "bookableId" = bk."id" FROM "Bookable" bk WHERE bk."experienceId" = b."experienceId" AND b."bookableId" IS NULL;

-- 7. Airport rides are bookables too (pay now, instant; a vehicle per half hour).
INSERT INTO "Bookable" ("id", "kind", "name", "times", "placesPerTime", "countBy", "partyMax", "confirmMode", "payment", "priceCents", "perPerson", "rule", "minAheadHours", "updatedAt", "vendorId", "transferServiceId")
SELECT 'br' || substr(t."id", 3), 'RIDE', t."airport" || ' ' || t."vehicle",
  (SELECT jsonb_object_agg(d, (SELECT jsonb_agg(to_char(make_time(h, m, 0), 'HH24:MI') ORDER BY h, m) FROM generate_series(0, 23) h, unnest(ARRAY[0, 30]) m)) FROM unnest(ARRAY['mon','tue','wed','thu','fri','sat','sun']) d),
  1, 'TABLES', t."seats", 'INSTANT', 'PAY_NOW', round(t."baseFare" * 100)::int, false, 'FLEXIBLE', 1, now(), t."vendorId", t."id"
FROM "TransferService" t
ON CONFLICT ("transferServiceId") DO NOTHING;
UPDATE "Booking" b SET "bookableId" = bk."id" FROM "Bookable" bk WHERE bk."transferServiceId" = b."transferServiceId" AND b."bookableId" IS NULL;

-- 8. Done moving: drop what was replaced.
DROP TABLE "TravelTripChange";
DROP TABLE "TravelTripMember";
DROP TABLE "TravelTripLeg";
DROP TABLE "TravelTrip";
DROP TABLE "CrewMember";
DROP TABLE "CrewGroup";
DROP TABLE "ReservationRequest";
DROP TYPE "ReservationStatus";
