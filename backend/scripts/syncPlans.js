/* eslint-disable no-console */
const { PrismaClient } = require('@prisma/client');
const definitions = require('./planDefinitions');

const prisma = new PrismaClient();

function normalizeFeatures(features) {
  if (Array.isArray(features)) return features;
  if (typeof features === 'string') {
    try {
      const parsed = JSON.parse(features);
      if (Array.isArray(parsed)) return parsed;
    } catch (err) {
      // fall through
    }
    return features
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);
  }
  return [];
}

async function upsertPlan(def) {
  const now = new Date();
  const payload = {
    ...def,
    features: JSON.stringify(normalizeFeatures(def.features || [])),
    limits: def.limits || {},
    maxCameraPerLocation: def.maxCameraPerLocation ?? def.maxCamerasPerLocation ?? null,
    maxCamerasPerLocation: def.maxCamerasPerLocation ?? def.maxCameraPerLocation ?? null,
    updatedAt: now,
  };
  if (!payload.createdAt) payload.createdAt = now;
  await prisma.plan.upsert({
    where: { id: payload.id },
    update: payload,
    create: payload,
  });
}

async function deactivateLegacyPlans(canonicalIds) {
  const all = await prisma.plan.findMany();
  const legacy = all.filter((p) => !canonicalIds.includes(p.id));
  for (const plan of legacy) {
    if (plan.isActive !== false) {
      await prisma.plan.update({ where: { id: plan.id }, data: { isActive: false } });
    }
  }
  if (legacy.length) {
    console.log(`[plans] deactivated ${legacy.length} non-canonical plan(s)`);
  }
}

async function main() {
  console.log('[plans] syncing required plans...');
  const canonicalIds = definitions.map((d) => d.id);
  for (const def of definitions) {
    await upsertPlan(def);
    console.log(`- upserted ${def.id}`);
  }
  await deactivateLegacyPlans(canonicalIds);
  console.log('[plans] sync complete');
}

main()
  .catch((err) => {
    console.error('[plans] sync failed', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
