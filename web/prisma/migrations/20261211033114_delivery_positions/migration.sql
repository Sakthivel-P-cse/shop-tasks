-- CreateTable
CREATE TABLE "Position" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "lat" DOUBLE PRECISION NOT NULL,
    "lng" DOUBLE PRECISION NOT NULL,
    "accuracyM" DOUBLE PRECISION NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Position_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Position_runId_at_idx" ON "Position"("runId", "at");

-- CreateIndex
CREATE INDEX "Position_at_idx" ON "Position"("at");

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_runId_fkey" FOREIGN KEY ("runId") REFERENCES "TaskRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
