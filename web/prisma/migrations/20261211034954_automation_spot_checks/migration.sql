-- CreateTable
CREATE TABLE "SpotCheckSetting" (
    "id" TEXT NOT NULL,
    "siteId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "perWeek" INTEGER NOT NULL DEFAULT 2,
    "minutes" INTEGER NOT NULL DEFAULT 15,

    CONSTRAINT "SpotCheckSetting_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SpotCheckSetting_siteId_key" ON "SpotCheckSetting"("siteId");

-- AddForeignKey
ALTER TABLE "SpotCheckSetting" ADD CONSTRAINT "SpotCheckSetting_siteId_fkey" FOREIGN KEY ("siteId") REFERENCES "Site"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
