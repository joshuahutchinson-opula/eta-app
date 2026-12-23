-- AlterTable
ALTER TABLE "Bill" ADD COLUMN     "serviceCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "taxCents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Booking" ADD COLUMN     "splitDueAt" TIMESTAMP(3),
ADD COLUMN     "splitState" TEXT;

-- CreateTable
CREATE TABLE "BookingShare" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DUE',
    "kind" TEXT NOT NULL DEFAULT 'SHARE',
    "transactionId" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableSplit" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "billId" TEXT,
    "startedById" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "totalCents" INTEGER NOT NULL,
    "people" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TableSplit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableSplitPart" (
    "id" TEXT NOT NULL,
    "splitId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "cents" INTEGER NOT NULL,
    "tipCents" INTEGER NOT NULL DEFAULT 0,
    "kind" TEXT NOT NULL DEFAULT 'PART',
    "transactionId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TableSplitPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TableSplitClaim" (
    "splitId" TEXT NOT NULL,
    "line" INTEGER NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TableSplitClaim_pkey" PRIMARY KEY ("splitId","line","userId")
);

-- CreateTable
CREATE TABLE "VendorStatement" (
    "id" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "csv" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VendorStatement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BookingShare_transactionId_key" ON "BookingShare"("transactionId");

-- CreateIndex
CREATE INDEX "BookingShare_userId_status_idx" ON "BookingShare"("userId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "BookingShare_bookingId_userId_kind_key" ON "BookingShare"("bookingId", "userId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "TableSplit_billId_key" ON "TableSplit"("billId");

-- CreateIndex
CREATE INDEX "TableSplit_status_expiresAt_idx" ON "TableSplit"("status", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "TableSplitPart_transactionId_key" ON "TableSplitPart"("transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "TableSplitPart_splitId_userId_kind_key" ON "TableSplitPart"("splitId", "userId", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "VendorStatement_vendorId_month_key" ON "VendorStatement"("vendorId", "month");

-- AddForeignKey
ALTER TABLE "BookingShare" ADD CONSTRAINT "BookingShare_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableSplitPart" ADD CONSTRAINT "TableSplitPart_splitId_fkey" FOREIGN KEY ("splitId") REFERENCES "TableSplit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TableSplitClaim" ADD CONSTRAINT "TableSplitClaim_splitId_fkey" FOREIGN KEY ("splitId") REFERENCES "TableSplit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

