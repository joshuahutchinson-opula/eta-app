-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'LIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EventRefundRule" AS ENUM ('NONE', 'DAYS_7', 'HOURS_24');

-- CreateEnum
CREATE TYPE "QrMode" AS ENUM ('FIXED', 'LIVE');

-- CreateEnum
CREATE TYPE "TicketKind" AS ENUM ('FREE', 'PAID', 'EARLY_BIRD', 'VIP', 'TABLE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TicketStatus" ADD VALUE 'HELD';
ALTER TYPE "TicketStatus" ADD VALUE 'RELEASED';
ALTER TYPE "TicketStatus" ADD VALUE 'REFUNDED';
ALTER TYPE "TicketStatus" ADD VALUE 'UNUSED';

-- DropForeignKey
ALTER TABLE "Ticket" DROP CONSTRAINT "Ticket_userId_fkey";

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "cancelledAt" TIMESTAMP(3),
ADD COLUMN     "noTicket" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "qrMode" "QrMode" NOT NULL DEFAULT 'FIXED',
ADD COLUMN     "reentry" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "refundRule" "EventRefundRule" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "sellBack" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "status" "EventStatus" NOT NULL DEFAULT 'LIVE',
ADD COLUMN     "submittedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "checkedOutAt" TIMESTAMP(3),
ADD COLUMN     "discountCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "guestList" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "guestName" TEXT,
ADD COLUMN     "guestPhone" TEXT,
ADD COLUMN     "holdUntil" TIMESTAMP(3),
ADD COLUMN     "paidCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "priceCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "promoCodeId" TEXT,
ADD COLUMN     "qrSecret" TEXT,
ADD COLUMN     "refundCents" INTEGER,
ADD COLUMN     "refundedAt" TIMESTAMP(3),
ADD COLUMN     "releasedAt" TIMESTAMP(3),
ADD COLUMN     "replacesId" TEXT,
ADD COLUMN     "sellBackAt" TIMESTAMP(3),
ADD COLUMN     "sellBackHeldBy" TEXT,
ADD COLUMN     "sellBackOfferTo" TEXT,
ADD COLUMN     "source" TEXT,
ADD COLUMN     "typeId" TEXT,
ALTER COLUMN "quantity" SET DEFAULT 1,
ALTER COLUMN "userId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "TicketType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "TicketKind" NOT NULL DEFAULT 'PAID',
    "description" TEXT,
    "priceCents" INTEGER NOT NULL DEFAULT 0,
    "quantity" INTEGER NOT NULL,
    "taken" INTEGER NOT NULL DEFAULT 0,
    "reserved" INTEGER NOT NULL DEFAULT 0,
    "salesStart" TIMESTAMP(3),
    "salesEnd" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "tableSize" INTEGER,
    "rank" INTEGER NOT NULL DEFAULT 0,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "TicketType_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromoCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "amountCents" INTEGER,
    "percentBps" INTEGER,
    "typeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "maxUses" INTEGER,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "PromoCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventTable" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "members" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "paidCents" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "transactionId" TEXT,
    "refundedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,

    CONSTRAINT "EventTable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventWaitlist" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "offerTypeId" TEXT,
    "offerSellBackId" TEXT,
    "offerUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "EventWaitlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventChange" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "refundUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "EventChange_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoorScan" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT,
    "code" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "direction" TEXT NOT NULL DEFAULT 'IN',
    "result" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "staffId" TEXT,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "DoorScan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EarlyPayout" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'REQUESTED',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "EarlyPayout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TicketType_eventId_idx" ON "TicketType"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "PromoCode_eventId_code_key" ON "PromoCode"("eventId", "code");

-- CreateIndex
CREATE INDEX "EventTable_eventId_idx" ON "EventTable"("eventId");

-- CreateIndex
CREATE INDEX "EventWaitlist_eventId_status_createdAt_idx" ON "EventWaitlist"("eventId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "EventWaitlist_eventId_userId_key" ON "EventWaitlist"("eventId", "userId");

-- CreateIndex
CREATE INDEX "DoorScan_eventId_idx" ON "DoorScan"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "DoorScan_deviceId_code_scannedAt_key" ON "DoorScan"("deviceId", "code", "scannedAt");

-- CreateIndex
CREATE INDEX "Ticket_eventId_status_idx" ON "Ticket"("eventId", "status");

-- AddForeignKey
ALTER TABLE "TicketType" ADD CONSTRAINT "TicketType_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromoCode" ADD CONSTRAINT "PromoCode_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventTable" ADD CONSTRAINT "EventTable_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventTable" ADD CONSTRAINT "EventTable_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "TicketType"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventWaitlist" ADD CONSTRAINT "EventWaitlist_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventChange" ADD CONSTRAINT "EventChange_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorScan" ADD CONSTRAINT "DoorScan_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EarlyPayout" ADD CONSTRAINT "EarlyPayout_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_typeId_fkey" FOREIGN KEY ("typeId") REFERENCES "TicketType"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Events already selling in the app get one "General" type at their price,
-- with the tickets already sold counted as taken.
INSERT INTO "TicketType" ("id", "name", "kind", "priceCents", "quantity", "taken", "eventId")
SELECT 'tg' || substr(e."id", 3),
       CASE WHEN e."isFree" THEN 'Free entry' ELSE 'General' END,
       (CASE WHEN e."isFree" THEN 'FREE' ELSE 'PAID' END)::"TicketKind",
       CASE WHEN e."isFree" THEN 0 ELSE ROUND(COALESCE(e."price", 0) * 100)::int END,
       GREATEST(COALESCE(e."ticketCapacity", 1000), COALESCE(sold.n, 0)),
       COALESCE(sold.n, 0),
       e."id"
FROM "Event" e
LEFT JOIN (SELECT "eventId", SUM("quantity")::int AS n FROM "Ticket" WHERE "status" <> 'CANCELLED' GROUP BY "eventId") sold ON sold."eventId" = e."id"
WHERE e."inAppTickets" = true;
