-- CreateEnum
CREATE TYPE "PointSource" AS ENUM ('KUDOS');

-- AlterTable
ALTER TABLE "PointEntry" ADD COLUMN     "source" "PointSource" NOT NULL DEFAULT 'KUDOS';
