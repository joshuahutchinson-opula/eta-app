-- CreateEnum
CREATE TYPE "TopUpStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DECLINED', 'FAILED_3DS', 'REVIEW');

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "amountCents" INTEGER,
ADD COLUMN     "currency" TEXT NOT NULL DEFAULT 'USD',
ADD COLUMN     "feeCents" INTEGER,
ADD COLUMN     "rateMicro" INTEGER,
ADD COLUMN     "requestKey" TEXT,
ADD COLUMN     "ticketId" TEXT,
ADD COLUMN     "tipCents" INTEGER,
ADD COLUMN     "topUpId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "creditCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "leftoverPending" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "topUpsPausedUntil" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Vendor" ADD COLUMN     "feeBps" INTEGER;

-- CreateTable
CREATE TABLE "MoneyLine" (
    "id" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "availableAt" TIMESTAMP(3),
    "transactionId" TEXT,
    "topUpId" TEXT,
    "payoutId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MoneyLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TopUp" (
    "id" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "status" "TopUpStatus" NOT NULL DEFAULT 'PENDING',
    "requestKey" TEXT NOT NULL,
    "wipayRef" TEXT,
    "confirmedCents" INTEGER,
    "threeDS" TEXT,
    "declineReason" TEXT,
    "refundedCents" INTEGER NOT NULL DEFAULT 0,
    "intent" JSONB,
    "intentResult" TEXT,
    "chargedBack" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),
    "userId" TEXT NOT NULL,

    CONSTRAINT "TopUp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CardRefund" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "wipayRef" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "topUpId" TEXT,

    CONSTRAINT "CardRefund_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payout" (
    "id" TEXT NOT NULL,
    "batchDay" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reference" TEXT,
    "statement" JSONB,
    "paidById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),
    "vendorId" TEXT NOT NULL,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Reconciliation" (
    "id" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "ourCents" INTEGER NOT NULL,
    "wipayCents" INTEGER NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "detail" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Reconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentProblem" (
    "id" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "vendorId" TEXT,
    "note" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "escalatedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "resolution" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentProblem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MoneyLine_account_createdAt_idx" ON "MoneyLine"("account", "createdAt");

-- CreateIndex
CREATE INDEX "MoneyLine_transactionId_idx" ON "MoneyLine"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "TopUp_wipayRef_key" ON "TopUp"("wipayRef");

-- CreateIndex
CREATE INDEX "TopUp_userId_status_createdAt_idx" ON "TopUp"("userId", "status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "TopUp_userId_requestKey_key" ON "TopUp"("userId", "requestKey");

-- CreateIndex
CREATE INDEX "CardRefund_userId_createdAt_idx" ON "CardRefund"("userId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_vendorId_batchDay_key" ON "Payout"("vendorId", "batchDay");

-- CreateIndex
CREATE UNIQUE INDEX "Reconciliation_day_key" ON "Reconciliation"("day");

-- CreateIndex
CREATE INDEX "PaymentProblem_userId_status_idx" ON "PaymentProblem"("userId", "status");

-- CreateIndex
CREATE INDEX "PaymentProblem_vendorId_status_idx" ON "PaymentProblem"("vendorId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_userId_requestKey_key" ON "Transaction"("userId", "requestKey");

-- AddForeignKey
ALTER TABLE "TopUp" ADD CONSTRAINT "TopUp_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CardRefund" ADD CONSTRAINT "CardRefund_topUpId_fkey" FOREIGN KEY ("topUpId") REFERENCES "TopUp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payout" ADD CONSTRAINT "Payout_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE CASCADE ON UPDATE CASCADE;



-- Opening lines: any balance from before the ledger, so every wallet is the sum of its lines.
INSERT INTO "MoneyLine" ("id", "account", "cents", "kind", "createdAt")
SELECT 'open-w-' || "id", 'wallet:' || "id", ROUND("walletBalance" * 100)::int, 'opening', CURRENT_TIMESTAMP FROM "User" WHERE ROUND("walletBalance" * 100) <> 0;
INSERT INTO "MoneyLine" ("id", "account", "cents", "kind", "createdAt")
SELECT 'open-a-' || "id", 'eta:adjust', -ROUND("walletBalance" * 100)::int, 'opening', CURRENT_TIMESTAMP FROM "User" WHERE ROUND("walletBalance" * 100) <> 0;
