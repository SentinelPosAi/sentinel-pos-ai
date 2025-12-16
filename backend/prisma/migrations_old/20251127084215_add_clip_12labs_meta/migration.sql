-- CreateTable
CREATE TABLE "Clip12LabsMeta" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clipUrl" TEXT NOT NULL,
    "indexId" TEXT,
    "assetId" TEXT,
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Clip12LabsMeta_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Clip12LabsMeta_tenantId_clipUrl_key" ON "Clip12LabsMeta"("tenantId", "clipUrl");

-- AddForeignKey
ALTER TABLE "Clip12LabsMeta" ADD CONSTRAINT "Clip12LabsMeta_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
