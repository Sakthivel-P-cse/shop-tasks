-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "pushToken" TEXT,
ADD COLUMN     "receiptCheckedAt" TIMESTAMP(3),
ADD COLUMN     "ticketId" TEXT;
