-- CreateEnum
CREATE TYPE "AssignMode" AS ENUM ('PERSON', 'SITE_OPEN', 'AUTO');

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "assignMode" "AssignMode" NOT NULL DEFAULT 'PERSON';

-- AlterTable
ALTER TABLE "TaskRun" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "assignedAt" TIMESTAMP(3),
ADD COLUMN     "tries" INTEGER NOT NULL DEFAULT 0;
