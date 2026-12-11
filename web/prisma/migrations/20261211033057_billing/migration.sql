-- CreateEnum
CREATE TYPE "BillType" AS ENUM ('SALE', 'CANCELLED', 'REFUND');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "billingUserId" TEXT;

-- CreateTable
CREATE TABLE "BillRecord" (
    "id" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "billingUserId" TEXT NOT NULL,
    "userId" TEXT,
    "amountPaise" INTEGER NOT NULL,
    "discountPaise" INTEGER NOT NULL,
    "type" "BillType" NOT NULL,
    "billedAt" TIMESTAMP(3) NOT NULL,
    "flags" TEXT[],
    "reviewedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BillRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BillRecord_externalId_key" ON "BillRecord"("externalId");

-- CreateIndex
CREATE INDEX "BillRecord_billingUserId_userId_idx" ON "BillRecord"("billingUserId", "userId");

-- CreateIndex
CREATE INDEX "BillRecord_billedAt_idx" ON "BillRecord"("billedAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_billingUserId_key" ON "User"("billingUserId");

-- AddForeignKey
ALTER TABLE "BillRecord" ADD CONSTRAINT "BillRecord_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRecord" ADD CONSTRAINT "BillRecord_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillRecord" ADD CONSTRAINT "BillRecord_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
