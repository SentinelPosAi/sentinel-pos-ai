/* eslint-disable no-console */
// Tenant-scoped reset of analysis artifacts/incidents without deleting clips.
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const hasModel = (modelName, method = 'deleteMany') => (
  prisma[modelName] && typeof prisma[modelName][method] === 'function'
);

async function safeDelete(modelName, where) {
  if (!hasModel(modelName, 'deleteMany')) {
    console.log(`[reset] skip ${modelName} (model not present)`);
    return 0;
  }
  try {
    const result = await prisma[modelName].deleteMany({ where });
    const count = result?.count ?? 0;
    console.log(`[reset] deleted ${count} from ${modelName}`);
    return count;
  } catch (err) {
    console.warn(`[reset] failed deleting from ${modelName}: ${err.message}`);
    return 0;
  }
}

async function safeUpdate(modelName, where, data) {
  if (!hasModel(modelName, 'updateMany')) {
    console.log(`[reset] skip ${modelName} update (model not present)`);
    return 0;
  }
  try {
    const result = await prisma[modelName].updateMany({ where, data });
    const count = result?.count ?? 0;
    console.log(`[reset] updated ${count} rows in ${modelName}`);
    return count;
  } catch (err) {
    console.warn(`[reset] failed updating ${modelName}: ${err.message}`);
    return 0;
  }
}

async function main() {
  const tenantId = process.argv[2];
  if (!tenantId) {
    console.error('Usage: node scripts/resetTenantAnalysis.js <tenantId>');
    process.exit(1);
  }

  console.log(`[reset] starting tenant-scoped reset for tenantId=${tenantId}`);

  // Child-first deletions to respect FK ordering.
  await safeDelete('incidentNote', { tenantId });
  await safeDelete('securityNotification', { tenantId });
  await safeDelete('aiAnalysisItem', { tenantId });
  await safeDelete('aiAnalysis', { tenantId });
  await safeDelete('analyzeRunLog', { tenantId });
  await safeDelete('clip12LabsMeta', { tenantId });
  await safeDelete('cameraDetection', { tenantId });

  // Suspicious events are the clip records; keep them but strip analysis metadata / reset status.
  await safeUpdate('suspiciousEvent', { tenantId }, {
    aiLabels: null,
    aiSummary: null,
    aiLastUpdatedAt: null,
    aiDemo: false,
    status: 'new',
  });

  // Reset per-incident playback metadata on AiAnalysisItem is implicit because items are deleted.
  // If clips also carry derived fields, clear them here (additive / safe).
  await safeUpdate('aiAnalysisItem', { tenantId }, {
    startOffsetSeconds: null,
    endOffsetSeconds: null,
    startOffsetSec: null,
    endOffsetSec: null,
    confidence: null,
    notes: null,
    payload: null,
  });

  console.log('[reset] completed');
}

main()
  .catch((err) => {
    console.error('[reset] failed', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
