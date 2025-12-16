-- CreateTable
CREATE TABLE "Tenant" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "contactEmail" TEXT,
    "planId" TEXT,
    "status" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Tenant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tenantId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLogin" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER,
    "features" TEXT,
    "limits" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Subscription" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "billingMethod" TEXT DEFAULT 'stripe',
    "billingCycleDays" INTEGER DEFAULT 30,
    "notes" TEXT,
    "trialEndDate" TIMESTAMP(3),
    "nextBillingDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Location" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT,
    "timezone" TEXT,
    "isActive" BOOLEAN DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Location_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Register" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT,
    "apiKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Register_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PosEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "registerId" TEXT NOT NULL,
    "cashierId" TEXT,
    "eventType" TEXT NOT NULL,
    "amount" DOUBLE PRECISION,
    "metadata" JSONB,
    "timestamp" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PosEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SuspiciousEvent" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "registerId" TEXT NOT NULL,
    "cameraId" TEXT,
    "cashierId" TEXT,
    "posEventId" TEXT,
    "type" TEXT NOT NULL,
    "confidenceScore" DOUBLE PRECISION,
    "videoClipUrl" TEXT,
    "thumbnailUrl" TEXT,
    "clipStorageKey" TEXT,
    "thumbnailStorageKey" TEXT,
    "status" TEXT,
    "notes" TEXT,
    "timestamp" TIMESTAMP(3) NOT NULL,
    "processingMs" INTEGER,
    "aiLabels" JSONB,
    "aiSummary" TEXT,
    "aiDemo" BOOLEAN,
    "aiLastUpdatedAt" TIMESTAMP(3),

    CONSTRAINT "SuspiciousEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAnalysis" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "suspiciousEventId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdByUserId" TEXT,
    "summaryText" TEXT,
    "highRiskCount" INTEGER NOT NULL DEFAULT 0,
    "mediumRiskCount" INTEGER NOT NULL DEFAULT 0,
    "lowRiskCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AiAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiAnalysisItem" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "aiAnalysisId" TEXT NOT NULL,
    "suspiciousEventId" TEXT NOT NULL,
    "cameraId" TEXT,
    "registerId" TEXT,
    "posEventId" TEXT,
    "behaviorType" TEXT NOT NULL,
    "riskCategory" TEXT NOT NULL,
    "riskScore" INTEGER,
    "eventTimestamp" TIMESTAMP(3) NOT NULL,
    "clipId" TEXT,
    "startOffsetSeconds" DOUBLE PRECISION,
    "endOffsetSeconds" DOUBLE PRECISION,
    "notes" TEXT,
    "visionCustomerPresent" BOOLEAN,
    "visionCashVisible" BOOLEAN,
    "visionDrawerOpenVisible" BOOLEAN,
    "visionHandToDrawerOrTill" BOOLEAN,
    "visionHandToPocketOrBody" BOOLEAN,
    "visionHandToCustomer" BOOLEAN,
    "visionNotes" TEXT,
    "visionStatus" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiAnalysisItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertRule" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "channels" JSONB,
    "isActive" BOOLEAN DEFAULT true,
    "severity" TEXT DEFAULT 'medium',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentRecord" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" TEXT,
    "status" TEXT,
    "type" TEXT,
    "method" TEXT DEFAULT 'stripe',
    "reference" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "severity" TEXT,
    "subject" TEXT,
    "body" TEXT,
    "providerReady" BOOLEAN,
    "result" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotificationLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationJob" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "alertRuleId" TEXT,
    "eventId" TEXT,
    "type" TEXT NOT NULL,
    "channels" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NotificationUsage" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "instantCount" INTEGER NOT NULL DEFAULT 0,
    "digestCount" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NotificationUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DigestLog" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "meta" JSONB,

    CONSTRAINT "DigestLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Clip12LabsMeta" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clipUrl" TEXT NOT NULL,
    "indexId" TEXT,
    "assetId" TEXT,
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Clip12LabsMeta_pkey" PRIMARY KEY ("id")
);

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

-- CreateTable
CREATE TABLE "Camera" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "registerId" TEXT,
    "name" TEXT NOT NULL,
    "ingestProtocol" TEXT,
    "ingestKey" TEXT,
    "streamUrl" TEXT,
    "preRollMs" INTEGER,
    "postRollMs" INTEGER,
    "status" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "lastHeartbeatAt" TIMESTAMP(3),

    CONSTRAINT "Camera_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CameraMapping" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "cameraId" TEXT NOT NULL,
    "registerId" TEXT NOT NULL,
    "registerLabel" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CameraMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Tenant_status_idx" ON "Tenant"("status");

-- CreateIndex
CREATE INDEX "Tenant_planId_idx" ON "Tenant"("planId");

-- CreateIndex
CREATE INDEX "Tenant_createdAt_idx" ON "Tenant"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_tenantId_idx" ON "User"("tenantId");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX "User_createdAt_idx" ON "User"("createdAt");

-- CreateIndex
CREATE INDEX "Plan_createdAt_idx" ON "Plan"("createdAt");

-- CreateIndex
CREATE INDEX "Subscription_tenantId_idx" ON "Subscription"("tenantId");

-- CreateIndex
CREATE INDEX "Subscription_planId_idx" ON "Subscription"("planId");

-- CreateIndex
CREATE INDEX "Subscription_status_idx" ON "Subscription"("status");

-- CreateIndex
CREATE INDEX "Subscription_createdAt_idx" ON "Subscription"("createdAt");

-- CreateIndex
CREATE INDEX "Location_tenantId_idx" ON "Location"("tenantId");

-- CreateIndex
CREATE INDEX "Location_createdAt_idx" ON "Location"("createdAt");

-- CreateIndex
CREATE INDEX "Register_tenantId_idx" ON "Register"("tenantId");

-- CreateIndex
CREATE INDEX "Register_locationId_idx" ON "Register"("locationId");

-- CreateIndex
CREATE INDEX "Register_createdAt_idx" ON "Register"("createdAt");

-- CreateIndex
CREATE INDEX "PosEvent_tenantId_timestamp_idx" ON "PosEvent"("tenantId", "timestamp");

-- CreateIndex
CREATE INDEX "PosEvent_registerId_timestamp_idx" ON "PosEvent"("registerId", "timestamp");

-- CreateIndex
CREATE INDEX "SuspiciousEvent_tenantId_timestamp_idx" ON "SuspiciousEvent"("tenantId", "timestamp");

-- CreateIndex
CREATE INDEX "SuspiciousEvent_registerId_timestamp_idx" ON "SuspiciousEvent"("registerId", "timestamp");

-- CreateIndex
CREATE INDEX "SuspiciousEvent_status_idx" ON "SuspiciousEvent"("status");

-- CreateIndex
CREATE INDEX "SuspiciousEvent_cameraId_idx" ON "SuspiciousEvent"("cameraId");

-- CreateIndex
CREATE INDEX "AiAnalysis_tenantId_idx" ON "AiAnalysis"("tenantId");

-- CreateIndex
CREATE INDEX "AiAnalysis_tenantId_createdAt_idx" ON "AiAnalysis"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "AiAnalysis_suspiciousEventId_idx" ON "AiAnalysis"("suspiciousEventId");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_tenantId_eventTimestamp_idx" ON "AiAnalysisItem"("tenantId", "eventTimestamp");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_aiAnalysisId_idx" ON "AiAnalysisItem"("aiAnalysisId");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_suspiciousEventId_idx" ON "AiAnalysisItem"("suspiciousEventId");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_registerId_idx" ON "AiAnalysisItem"("registerId");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_cameraId_idx" ON "AiAnalysisItem"("cameraId");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_behaviorType_idx" ON "AiAnalysisItem"("behaviorType");

-- CreateIndex
CREATE INDEX "AiAnalysisItem_riskCategory_idx" ON "AiAnalysisItem"("riskCategory");

-- CreateIndex
CREATE INDEX "AlertRule_tenantId_idx" ON "AlertRule"("tenantId");

-- CreateIndex
CREATE INDEX "AlertRule_isActive_idx" ON "AlertRule"("isActive");

-- CreateIndex
CREATE INDEX "AlertRule_createdAt_idx" ON "AlertRule"("createdAt");

-- CreateIndex
CREATE INDEX "PaymentRecord_tenantId_createdAt_idx" ON "PaymentRecord"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentRecord_status_idx" ON "PaymentRecord"("status");

-- CreateIndex
CREATE INDEX "PaymentRecord_type_idx" ON "PaymentRecord"("type");

-- CreateIndex
CREATE INDEX "NotificationLog_tenantId_createdAt_idx" ON "NotificationLog"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationLog_channel_idx" ON "NotificationLog"("channel");

-- CreateIndex
CREATE INDEX "NotificationLog_result_idx" ON "NotificationLog"("result");

-- CreateIndex
CREATE INDEX "NotificationJob_tenantId_createdAt_idx" ON "NotificationJob"("tenantId", "createdAt");

-- CreateIndex
CREATE INDEX "NotificationJob_status_idx" ON "NotificationJob"("status");

-- CreateIndex
CREATE INDEX "NotificationUsage_tenantId_date_idx" ON "NotificationUsage"("tenantId", "date");

-- CreateIndex
CREATE INDEX "DigestLog_tenantId_sentAt_idx" ON "DigestLog"("tenantId", "sentAt");

-- CreateIndex
CREATE INDEX "DigestLog_type_idx" ON "DigestLog"("type");

-- CreateIndex
CREATE UNIQUE INDEX "Clip12LabsMeta_tenantId_clipUrl_key" ON "Clip12LabsMeta"("tenantId", "clipUrl");

-- CreateIndex
CREATE UNIQUE INDEX "Camera_ingestKey_key" ON "Camera"("ingestKey");

-- CreateIndex
CREATE INDEX "Camera_tenantId_idx" ON "Camera"("tenantId");

-- CreateIndex
CREATE INDEX "Camera_locationId_idx" ON "Camera"("locationId");

-- CreateIndex
CREATE INDEX "Camera_registerId_idx" ON "Camera"("registerId");

-- CreateIndex
CREATE INDEX "Camera_status_idx" ON "Camera"("status");

-- CreateIndex
CREATE INDEX "CameraMapping_cameraId_idx" ON "CameraMapping"("cameraId");

-- CreateIndex
CREATE INDEX "CameraMapping_registerId_idx" ON "CameraMapping"("registerId");

-- CreateIndex
CREATE UNIQUE INDEX "CameraMapping_tenantId_cameraId_registerId_key" ON "CameraMapping"("tenantId", "cameraId", "registerId");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Location" ADD CONSTRAINT "Location_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Register" ADD CONSTRAINT "Register_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Register" ADD CONSTRAINT "Register_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosEvent" ADD CONSTRAINT "PosEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PosEvent" ADD CONSTRAINT "PosEvent_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuspiciousEvent" ADD CONSTRAINT "SuspiciousEvent_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuspiciousEvent" ADD CONSTRAINT "SuspiciousEvent_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SuspiciousEvent" ADD CONSTRAINT "SuspiciousEvent_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysis" ADD CONSTRAINT "AiAnalysis_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysis" ADD CONSTRAINT "AiAnalysis_suspiciousEventId_fkey" FOREIGN KEY ("suspiciousEventId") REFERENCES "SuspiciousEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysisItem" ADD CONSTRAINT "AiAnalysisItem_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysisItem" ADD CONSTRAINT "AiAnalysisItem_aiAnalysisId_fkey" FOREIGN KEY ("aiAnalysisId") REFERENCES "AiAnalysis"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysisItem" ADD CONSTRAINT "AiAnalysisItem_suspiciousEventId_fkey" FOREIGN KEY ("suspiciousEventId") REFERENCES "SuspiciousEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysisItem" ADD CONSTRAINT "AiAnalysisItem_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiAnalysisItem" ADD CONSTRAINT "AiAnalysisItem_posEventId_fkey" FOREIGN KEY ("posEventId") REFERENCES "PosEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AlertRule" ADD CONSTRAINT "AlertRule_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Clip12LabsMeta" ADD CONSTRAINT "Clip12LabsMeta_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyzeRunLog" ADD CONSTRAINT "AnalyzeRunLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TwelveLabsUsageLog" ADD CONSTRAINT "TwelveLabsUsageLog_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Camera" ADD CONSTRAINT "Camera_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Camera" ADD CONSTRAINT "Camera_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Camera" ADD CONSTRAINT "Camera_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraMapping" ADD CONSTRAINT "CameraMapping_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraMapping" ADD CONSTRAINT "CameraMapping_cameraId_fkey" FOREIGN KEY ("cameraId") REFERENCES "Camera"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CameraMapping" ADD CONSTRAINT "CameraMapping_registerId_fkey" FOREIGN KEY ("registerId") REFERENCES "Register"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
