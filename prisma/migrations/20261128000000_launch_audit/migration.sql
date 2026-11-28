-- Launch audit: vendors mark reservations completed; rewards carry a
-- per-person limit (once per day by default, or once per trip).

-- AlterEnum
ALTER TYPE "ReservationStatus" ADD VALUE 'COMPLETED';

-- AlterTable
ALTER TABLE "Reward" ADD COLUMN     "perPersonLimit" TEXT NOT NULL DEFAULT 'day';
