-- CreateEnum
CREATE TYPE "TripState" AS ENUM ('UPCOMING', 'ACTIVE', 'ENDED', 'CANCELLED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "BookingStatus" ADD VALUE 'REQUESTED';
ALTER TYPE "BookingStatus" ADD VALUE 'DECLINED';
ALTER TYPE "BookingStatus" ADD VALUE 'NO_SHOW';
ALTER TYPE "BookingStatus" ADD VALUE 'UNCONFIRMED';
ALTER TYPE "BookingStatus" ADD VALUE 'LAPSED';

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "arrivedAt" TIMESTAMP(3),
ADD COLUMN     "bookableId" TEXT,
ADD COLUMN     "cancelledBy" TEXT,
ADD COLUMN     "code" TEXT,
ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "declineReason" TEXT,
ADD COLUMN     "declinedAt" TIMESTAMP(3),
ADD COLUMN     "depositCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "endAt" TIMESTAMP(3),
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'EXPERIENCE',
ADD COLUMN     "noShowAt" TIMESTAMP(3),
ADD COLUMN     "note" TEXT,
ADD COLUMN     "paidCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "payBy" TIMESTAMP(3),
ADD COLUMN     "payment" TEXT NOT NULL DEFAULT 'AT_PLACE',
ADD COLUMN     "places" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "priceCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "requestKey" TEXT,
ADD COLUMN     "respondBy" TIMESTAMP(3),
ADD COLUMN     "rule" TEXT NOT NULL DEFAULT 'STANDARD',
ADD COLUMN     "suggestedTime" TIMESTAMP(3),
ADD COLUMN     "tripId" TEXT;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "tripId" TEXT;

-- AlterTable
ALTER TABLE "Trip" ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "arrivalAirport" TEXT,
ADD COLUMN     "arrivalAt" TIMESTAMP(3),
ADD COLUMN     "arrivalFlight" TEXT,
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "endDay" TEXT,
ADD COLUMN     "endedAt" TIMESTAMP(3),
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'VISIT',
ADD COLUMN     "legacyKey" TEXT,
ADD COLUMN     "linkCode" TEXT,
ADD COLUMN     "linkEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "partnerPropertyId" TEXT,
ADD COLUMN     "startDay" TEXT,
ADD COLUMN     "state" "TripState" NOT NULL DEFAULT 'UPCOMING',
ADD COLUMN     "stayAccommodationId" TEXT,
ADD COLUMN     "stayCity" "City",
ADD COLUMN     "stayLat" DOUBLE PRECISION,
ADD COLUMN     "stayLng" DOUBLE PRECISION,
ADD COLUMN     "stayName" TEXT,
ADD COLUMN     "stillHereAskedAt" TIMESTAMP(3),
ADD COLUMN     "welcomeBackRedemptionId" TEXT;

-- AlterTable
ALTER TABLE "TripStop" ADD COLUMN     "day" TEXT,
ADD COLUMN     "eventId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "keepWalletBalance" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "TripLeg" (
    "id" TEXT NOT NULL,
    "city" "City" NOT NULL,
    "startDay" TEXT NOT NULL,
    "endDay" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "tripId" TEXT NOT NULL,

    CONSTRAINT "TripLeg_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TripChange" (
    "id" TEXT NOT NULL,
    "startDay" TEXT,
    "endDay" TEXT,
    "legs" JSONB,
    "stay" JSONB,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "tripId" TEXT NOT NULL,
    "proposedById" TEXT NOT NULL,

    CONSTRAINT "TripChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BookingGuest" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "BookingGuest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bookable" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "times" JSONB NOT NULL,
    "placesPerTime" INTEGER NOT NULL,
    "countBy" TEXT NOT NULL DEFAULT 'PEOPLE',
    "tableSize" INTEGER,
    "partyMin" INTEGER NOT NULL DEFAULT 1,
    "partyMax" INTEGER NOT NULL DEFAULT 8,
    "minAheadHours" INTEGER,
    "maxAheadDays" INTEGER NOT NULL DEFAULT 180,
    "durationMinutes" INTEGER NOT NULL DEFAULT 120,
    "confirmMode" TEXT NOT NULL DEFAULT 'INSTANT',
    "payment" TEXT NOT NULL DEFAULT 'FREE',
    "depositBps" INTEGER NOT NULL DEFAULT 0,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "perPerson" BOOLEAN NOT NULL DEFAULT true,
    "rule" TEXT NOT NULL DEFAULT 'STANDARD',
    "closedDays" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "vendorId" TEXT,
    "experienceId" TEXT,
    "transferServiceId" TEXT,

    CONSTRAINT "Bookable_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TripLeg_tripId_idx" ON "TripLeg"("tripId");

-- CreateIndex
CREATE INDEX "TripChange_tripId_status_idx" ON "TripChange"("tripId", "status");

-- CreateIndex
CREATE INDEX "BookingGuest_userId_idx" ON "BookingGuest"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "BookingGuest_bookingId_userId_key" ON "BookingGuest"("bookingId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "Bookable_experienceId_key" ON "Bookable"("experienceId");

-- CreateIndex
CREATE UNIQUE INDEX "Bookable_transferServiceId_key" ON "Bookable"("transferServiceId");

-- CreateIndex
CREATE INDEX "Bookable_vendorId_idx" ON "Bookable"("vendorId");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_code_key" ON "Booking"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Booking_requestKey_key" ON "Booking"("requestKey");

-- CreateIndex
CREATE INDEX "Booking_bookableId_date_idx" ON "Booking"("bookableId", "date");

-- CreateIndex
CREATE INDEX "Booking_vendorId_date_idx" ON "Booking"("vendorId", "date");

-- CreateIndex
CREATE INDEX "Booking_tripId_idx" ON "Booking"("tripId");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_linkCode_key" ON "Trip"("linkCode");

-- CreateIndex
CREATE UNIQUE INDEX "Trip_legacyKey_key" ON "Trip"("legacyKey");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_bookableId_fkey" FOREIGN KEY ("bookableId") REFERENCES "Bookable"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripLeg" ADD CONSTRAINT "TripLeg_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripChange" ADD CONSTRAINT "TripChange_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripChange" ADD CONSTRAINT "TripChange_proposedById_fkey" FOREIGN KEY ("proposedById") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingGuest" ADD CONSTRAINT "BookingGuest_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BookingGuest" ADD CONSTRAINT "BookingGuest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookable" ADD CONSTRAINT "Bookable_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookable" ADD CONSTRAINT "Bookable_experienceId_fkey" FOREIGN KEY ("experienceId") REFERENCES "Experience"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bookable" ADD CONSTRAINT "Bookable_transferServiceId_fkey" FOREIGN KEY ("transferServiceId") REFERENCES "TransferService"("id") ON DELETE CASCADE ON UPDATE CASCADE;

