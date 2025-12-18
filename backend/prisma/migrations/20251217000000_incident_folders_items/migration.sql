-- CreateEnums
CREATE TYPE "IncidentRiskLevel" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');
CREATE TYPE "IncidentFolderReviewStatus" AS ENUM ('NEW', 'PARTIALLY_REVIEWED', 'REVIEWED');
CREATE TYPE "IncidentItemStatus" AS ENUM ('NEW', 'REVIEWED', 'DISMISSED');

-- CreateTable
CREATE TABLE "IncidentFolder" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clipId" TEXT NOT NULL,
    "analysisRunId" TEXT,
    "thumbnailUrl" TEXT,
    "cameraId" TEXT,
    "cameraName" TEXT,
    "registerId" TEXT,
    "registerName" TEXT,
    "locationId" TEXT,
    "locationName" TEXT,
    "incidentCount" INTEGER NOT NULL DEFAULT 0,
    "highestRiskLevel" "IncidentRiskLevel",
    "behaviorSummary" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "reviewStatus" "IncidentFolderReviewStatus" NOT NULL DEFAULT 'NEW',
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "flagNote" TEXT,
    "flaggedAt" TIMESTAMP(3),
    "flaggedByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IncidentFolder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IncidentItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "incidentFolderId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "confidencePercent" DOUBLE PRECISION,
    "riskLevel" "IncidentRiskLevel" NOT NULL DEFAULT 'LOW',
    "startTimeSeconds" DOUBLE PRECISION,
    "endTimeSeconds" DOUBLE PRECISION,
    "aiReasoningSummary" TEXT,
    "status" "IncidentItemStatus" NOT NULL DEFAULT 'NEW',
    "isFlagged" BOOLEAN NOT NULL DEFAULT false,
    "flagNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IncidentItem_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "IncidentFolder" ADD CONSTRAINT "IncidentFolder_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IncidentFolder" ADD CONSTRAINT "IncidentFolder_clipId_fkey" FOREIGN KEY ("clipId") REFERENCES "SuspiciousEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IncidentFolder" ADD CONSTRAINT "IncidentFolder_analysisRunId_fkey" FOREIGN KEY ("analysisRunId") REFERENCES "AiAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "IncidentItem" ADD CONSTRAINT "IncidentItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "IncidentItem" ADD CONSTRAINT "IncidentItem_incidentFolderId_fkey" FOREIGN KEY ("incidentFolderId") REFERENCES "IncidentFolder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "IncidentFolder_tenantId_idx" ON "IncidentFolder"("tenantId");
CREATE INDEX "IncidentFolder_clipId_idx" ON "IncidentFolder"("clipId");
CREATE INDEX "IncidentFolder_isFlagged_idx" ON "IncidentFolder"("isFlagged");
CREATE INDEX "IncidentFolder_createdAt_idx" ON "IncidentFolder"("createdAt");

CREATE INDEX "IncidentItem_tenantId_idx" ON "IncidentItem"("tenantId");
CREATE INDEX "IncidentItem_incidentFolderId_idx" ON "IncidentItem"("incidentFolderId");
CREATE INDEX "IncidentItem_isFlagged_idx" ON "IncidentItem"("isFlagged");
CREATE INDEX "IncidentItem_createdAt_idx" ON "IncidentItem"("createdAt");
