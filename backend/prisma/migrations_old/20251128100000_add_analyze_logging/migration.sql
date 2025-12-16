-- CreateTable
CREATE TABLE "AnalyzeRunLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "suspiciousEventId" TEXT NOT NULL,
    "clipUrl" TEXT,
    "mode" TEXT NOT NULL,
    "usedPos" BOOLEAN NOT NULL,
    "usedVision" BOOLEAN NOT NULL,
    "usedTwelveLabs" BOOLEAN NOT NULL,
    "posIncidentCount" INTEGER NOT NULL,
    "visionIncidentCount" INTEGER NOT NULL,
    "twelveLabsIncidentCount" INTEGER NOT NULL,
    "totalIncidentCount" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "totalDurationMs" INTEGER,
    "posPhaseDurationMs" INTEGER,
    "visionPhaseDurationMs" INTEGER,
    "twelveLabsPhaseDurationMs" INTEGER,
    CONSTRAINT "AnalyzeRunLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TwelveLabsUsageLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "suspiciousEventId" TEXT NOT NULL,
    "clipUrl" TEXT,
    "behaviorKey" TEXT NOT NULL,
    "risk" TEXT NOT NULL,
    "segmentCount" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "mode" TEXT NOT NULL,
    "indexId" TEXT,
    "assetId" TEXT,
    "taskId" TEXT,
    CONSTRAINT "TwelveLabsUsageLog_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "AnalyzeRunLog" ADD CONSTRAINT "AnalyzeRunLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TwelveLabsUsageLog" ADD CONSTRAINT "TwelveLabsUsageLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
