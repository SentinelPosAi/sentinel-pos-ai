-- CreateEnum
CREATE TYPE "DeletionTargetType" AS ENUM ('CLIP', 'INCIDENT_FOLDER');

-- CreateEnum
CREATE TYPE "DeletionRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable: SuspiciousEvent add deletedAt
ALTER TABLE "SuspiciousEvent" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- AlterTable: IncidentFolder add deletedAt
ALTER TABLE "IncidentFolder" ADD COLUMN "deletedAt" TIMESTAMP(3);

-- CreateTable: DeletionRequest
CREATE TABLE "DeletionRequest" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "requesterUserId" TEXT NOT NULL,
    "targetType" "DeletionTargetType" NOT NULL,
    "targetId" TEXT NOT NULL,
    "reason" TEXT,
    "status" "DeletionRequestStatus" NOT NULL DEFAULT 'PENDING',
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedByUserId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    CONSTRAINT "DeletionRequest_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "DeletionRequest" ADD CONSTRAINT "DeletionRequest_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Indexes
CREATE INDEX "DeletionRequest_tenantId_idx" ON "DeletionRequest"("tenantId");
CREATE INDEX "DeletionRequest_tenantId_status_idx" ON "DeletionRequest"("tenantId", "status");

