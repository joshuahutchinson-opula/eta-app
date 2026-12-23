-- AlterEnum
ALTER TYPE "RedemptionStatus" ADD VALUE 'CANCELLED';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "ReferralStatus" ADD VALUE 'JOINED';
ALTER TYPE "ReferralStatus" ADD VALUE 'QUALIFIED';
ALTER TYPE "ReferralStatus" ADD VALUE 'EXPIRED';
ALTER TYPE "ReferralStatus" ADD VALUE 'HELD';
ALTER TYPE "ReferralStatus" ADD VALUE 'CANCELLED';
ALTER TYPE "ReferralStatus" ADD VALUE 'REJECTED';

-- AlterTable
ALTER TABLE "PointsLedger" ADD COLUMN     "availableAt" TIMESTAMP(3),
ADD COLUMN     "referralId" TEXT,
ADD COLUMN     "transactionId" TEXT;

-- AlterTable
ALTER TABLE "Referral" ADD COLUMN     "availableAt" TIMESTAMP(3),
ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "friendPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "inviterCapped" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "inviterPoints" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "qualifiedAt" TIMESTAMP(3),
ADD COLUMN     "reason" TEXT,
ADD COLUMN     "spentCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "TopUp" ADD COLUMN     "cardRef" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "redeemPausedAt" TIMESTAMP(3),
ADD COLUMN     "redeemPausedReason" TEXT;

-- CreateIndex
CREATE INDEX "PointsLedger_transactionId_idx" ON "PointsLedger"("transactionId");

-- CreateIndex
CREATE INDEX "PointsLedger_referralId_idx" ON "PointsLedger"("referralId");

