/*
  Warnings:

  - Added the required column `updatedAt` to the `AiAnalysisItem` table without a default value. This is not possible if the table is not empty.

*/
-- AlterTable
ALTER TABLE "AiAnalysis" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "notes" TEXT,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "providerJobId" TEXT,
ADD COLUMN     "providerTaskId" TEXT,
ADD COLUMN     "riskLevel" TEXT,
ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourceType" TEXT,
ADD COLUMN     "startedAt" TIMESTAMP(3),
ADD COLUMN     "status" TEXT,
ADD COLUMN     "summary" TEXT;

-- AlterTable
ALTER TABLE "AiAnalysisItem" ADD COLUMN     "confidence" DOUBLE PRECISION,
ADD COLUMN     "description" TEXT,
ADD COLUMN     "endOffsetSec" DOUBLE PRECISION,
ADD COLUMN     "frameEnd" INTEGER,
ADD COLUMN     "frameStart" INTEGER,
ADD COLUMN     "label" TEXT,
ADD COLUMN     "payload" JSONB,
ADD COLUMN     "riskLevel" TEXT,
ADD COLUMN     "startOffsetSec" DOUBLE PRECISION,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL;

-- CreateTable
CREATE TABLE "Cashier" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT,
    "registerId" TEXT,
    "name" TEXT NOT NULL,
    "employeeId" TEXT,
    "status" TEXT,
    "assignedRegisters" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Cashier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraHeartbeat" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "status" TEXT,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CameraHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraDetection" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "suspiciousEventId" TEXT,
    "posEventId" TEXT,
    "type" TEXT,
    "confidence" DOUBLE PRECISION,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "payload" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "registerId" TEXT,

    CONSTRAINT "CameraDetection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegisterPosMapping" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "cameraId" TEXT,
    "registerId" TEXT NOT NULL,
    "provider" TEXT,
    "externalRegisterId" TEXT,
    "registerLabel" TEXT,
    "config" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegisterPosMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Cashier_tenantId_idx" ON "Cashier"("tenantId");

-- CreateIndex
CREATE INDEX "Cashier_locationId_idx" ON "Cashier"("locationId");

-- CreateIndex
CREATE INDEX "Cashier_registerId_idx" ON "Cashier"("registerId");

-- CreateIndex
CREATE INDEX "Cashier_tenantId_employeeId_idx" ON "Cashier"("tenantId", "employeeId");

-- CreateIndex
CREATE INDEX "CameraHeartbeat_tenantId_cameraId_idx" ON "CameraHeartbeat"("tenantId", "cameraId");

-- CreateIndex
CREATE INDEX "CameraHeartbeat_cameraId_lastSeenAt_idx" ON "CameraHeartbeat"("cameraId", "lastSeenAt");

-- CreateIndex
CREATE INDEX "camera_heartbeat_latest_idx" ON "CameraHeartbeat"("tenantId", "cameraId", "lastSeenAt");

-- CreateIndex
CREATE INDEX "CameraDetection_tenantId_timestamp_idx" ON "CameraDetection"("tenantId", "timestamp");

-- CreateIndex
CREATE INDEX "CameraDetection_cameraId_timestamp_idx" ON "CameraDetection"("cameraId", "timestamp");

-- CreateIndex
CREATE INDEX "CameraDetection_suspiciousEventId_idx" ON "CameraDetection"("suspiciousEventId");

-- CreateIndex
CREATE INDEX "CameraDetection_posEventId_idx" ON "CameraDetection"("posEventId");

-- CreateIndex
CREATE INDEX "RegisterPosMapping_tenantId_idx" ON "RegisterPosMapping"("tenantId");

-- CreateIndex
CREATE INDEX "RegisterPosMapping_registerId_idx" ON "RegisterPosMapping"("registerId");

-- CreateIndex
CREATE INDEX "RegisterPosMapping_cameraId_idx" ON "RegisterPosMapping"("cameraId");

-- CreateIndex
CREATE UNIQUE INDEX "RegisterPosMapping_tenantId_registerId_provider_key" ON "RegisterPosMapping"("tenantId", "registerId", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "RegisterPosMapping_tenantId_cameraId_registerId_key" ON "RegisterPosMapping"("tenantId", "cameraId", "registerId");

-- CreateIndex
CREATE INDEX "ai_analysis_tenant_status_idx" ON "AiAnalysis"("tenantId", "status");

-- CreateIndex
CREATE INDEX "ai_analysis_source_idx" ON "AiAnalysis"("tenantId", "sourceType", "sourceId");

-- CreateIndex
CREATE INDEX "ai_analysis_item_analysis_idx" ON "AiAnalysisItem"("tenantId", "aiAnalysisId");

-- CreateIndex
CREATE INDEX "ai_analysis_item_risk_idx" ON "AiAnalysisItem"("tenantId", "riskLevel");

-- AddForeignKey
ALTER TABLE "Cashier" ADD CONSTRAINT "Cashier_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cashier" ADD CONSTRAINT "Cashier_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Cashier" ADD CONSTRAINT "Cashier_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraHeartbeat" ADD CONSTRAINT "CameraHeartbeat_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraHeartbeat" ADD CONSTRAINT "CameraHeartbeat_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraDetection" ADD CONSTRAINT "CameraDetection_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraDetection" ADD CONSTRAINT "CameraDetection_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraDetection" ADD CONSTRAINT "CameraDetection_suspiciousEventId_fkey" FOREIGN KEY ("suspiciousEventId") REFERENCES "SuspiciousEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraDetection" ADD CONSTRAINT "CameraDetection_posEventId_fkey" FOREIGN KEY ("posEventId") REFERENCES "PosEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraDetection" ADD CONSTRAINT "CameraDetection_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegisterPosMapping" ADD CONSTRAINT "RegisterPosMapping_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegisterPosMapping" ADD CONSTRAINT "RegisterPosMapping_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RegisterPosMapping" ADD CONSTRAINT "RegisterPosMapping_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
