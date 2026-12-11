-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TaskRepeat" ADD VALUE 'WEEKLY';
ALTER TYPE "TaskRepeat" ADD VALUE 'MONTHLY';

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "address" TEXT,
ADD COLUMN     "cashDue" DOUBLE PRECISION,
ADD COLUMN     "customerPhone" TEXT,
ADD COLUMN     "expectedCode" TEXT;

-- AlterTable
ALTER TABLE "TaskRun" ADD COLUMN     "flagReason" TEXT,
ADD COLUMN     "stepsDone" INTEGER NOT NULL DEFAULT 0;
