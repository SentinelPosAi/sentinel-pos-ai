-- CreateTable
CREATE TABLE "IncidentAuditLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "actorUserId" TEXT,
    "actorRole" TEXT,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "actionType" TEXT NOT NULL,
    "previousValue" JSONB,
    "newValue" JSONB,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IncidentAuditLog_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "IncidentAuditLog" ADD CONSTRAINT "IncidentAuditLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Indexes
CREATE INDEX "IncidentAuditLog_tenantId_idx" ON "IncidentAuditLog"("tenantId");
CREATE INDEX "IncidentAuditLog_entityType_idx" ON "IncidentAuditLog"("entityType");
CREATE INDEX "IncidentAuditLog_entityId_idx" ON "IncidentAuditLog"("entityId");
CREATE INDEX "IncidentAuditLog_createdAt_idx" ON "IncidentAuditLog"("createdAt");
