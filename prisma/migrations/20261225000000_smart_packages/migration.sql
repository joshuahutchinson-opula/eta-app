-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "packageId" TEXT;

-- CreateTable
CREATE TABLE "TripPackage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "city" "City" NOT NULL,
    "day" TEXT NOT NULL,
    "partySize" INTEGER NOT NULL,
    "stops" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "tripId" TEXT,

    CONSTRAINT "TripPackage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TripPackage_userId_idx" ON "TripPackage"("userId");

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "TripPackage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TripPackage" ADD CONSTRAINT "TripPackage_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "Trip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

