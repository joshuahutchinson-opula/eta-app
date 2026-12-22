-- CreateEnum
CREATE TYPE "BusinessState" AS ENUM ('APPLIED', 'APPROVED', 'LIVE', 'DECLINED', 'PAUSED', 'REMOVED');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "billId" TEXT,
ADD COLUMN     "refundOfId" TEXT,
ADD COLUMN     "staffId" TEXT;

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "appliedAt" TIMESTAMP(3),
ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "bankAccountLast4" TEXT,
ADD COLUMN     "bankAccountName" TEXT,
ADD COLUMN     "bankAccountRef" TEXT,
ADD COLUMN     "bankBranch" TEXT,
ADD COLUMN     "bankChangedAt" TIMESTAMP(3),
ADD COLUMN     "bankName" TEXT,
ADD COLUMN     "bestTimes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "broughtBy" TEXT,
ADD COLUMN     "businessTypes" TEXT[] DEFAULT ARRAY['VENDOR']::TEXT[],
ADD COLUMN     "closedOn" TEXT,
ADD COLUMN     "fraudReview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "licenceCheckedAt" TIMESTAMP(3),
ADD COLUMN     "licenceUrl" TEXT,
ADD COLUMN     "payoutHoldUntil" TIMESTAMP(3),
ADD COLUMN     "pendingChanges" JSONB,
ADD COLUMN     "registrationNo" TEXT,
ADD COLUMN     "removedAt" TIMESTAMP(3),
ADD COLUMN     "state" "BusinessState" NOT NULL DEFAULT 'APPLIED',
ADD COLUMN     "stateChangedAt" TIMESTAMP(3),
ADD COLUMN     "stateReason" TEXT,
ADD COLUMN     "trn" TEXT,
ADD COLUMN     "visitMinutes" INTEGER;

-- AlterTable
ALTER TABLE "VendorAgreementAcceptance" ADD COLUMN     "typedName" TEXT;

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "items" JSONB,
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT NOT NULL,
    "paidById" TEXT,
    "transactionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AdminAction" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "reason" TEXT NOT NULL,
    "data" JSONB,
    "status" TEXT NOT NULL DEFAULT 'DONE',
    "secondAdminId" TEXT,
    "secondReason" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AdminAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Bill_vendorId_status_idx" ON "Bill"("vendorId", "status");

-- CreateIndex
CREATE INDEX "AdminAction_status_createdAt_idx" ON "AdminAction"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AdminAction_targetType_targetId_idx" ON "AdminAction"("targetType", "targetId");

-- CreateIndex
CREATE INDEX "Transaction_vendorId_createdAt_idx" ON "Transaction"("vendorId", "createdAt");

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Every business already listed on ETA is live (Spec 7 states start here).
UPDATE "Vendor" SET "state" = 'LIVE', "appliedAt" = "createdAt", "approvedAt" = "createdAt", "stateChangedAt" = now();
-- Partner properties' own businesses and promoters' venues keep their types.
UPDATE "Vendor" v SET "businessTypes" = ARRAY['VENDOR','PROMOTER'] WHERE EXISTS (SELECT 1 FROM "Event" e WHERE e."vendorId" = v."id");
