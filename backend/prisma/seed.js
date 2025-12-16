/* eslint-disable no-console */ 
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const { v4: uuid } = require('uuid');

const prisma = new PrismaClient();

async function seedPlans() {
  const definitions = require('../scripts/planDefinitions');
  const now = new Date();
  const results = {};
  for (const def of definitions) {
    const payload = {
      ...def,
      features: JSON.stringify(def.features || []),
      limits: def.limits || {},
      updatedAt: now,
      createdAt: def.createdAt || now,
    };
    results[def.id] = await prisma.plan.upsert({
      where: { id: def.id },
      update: payload,
      create: payload,
    });
  }
  return results;
}

async function seedAdminUser() {
  const passwordHash = await bcrypt.hash('admin123', 10);
  return prisma.user.upsert({
    where: { email: 'admin@sentinel.local' },
    update: { passwordHash, updatedAt: new Date() },
    create: {
      id: uuid(),
      name: 'Sentinel Admin',
      email: 'admin@sentinel.local',
      passwordHash,
      role: 'super_admin',
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
}

async function seedDemoOwner(tenant) {
  if (!tenant) return null;
  const passwordHash = await bcrypt.hash('owner123', 10);
  return prisma.user.upsert({
    where: { email: 'owner@demomart.test' },
    update: {
      name: 'Demo Owner',
      passwordHash,
      tenantId: tenant.id,
      role: 'business_user',
      updatedAt: new Date(),
    },
    create: {
      id: 'user-demo-owner',
      name: 'Demo Owner',
      email: 'owner@demomart.test',
      passwordHash,
      role: 'business_user',
      tenantId: tenant.id,
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  });
}

async function seedDemoTenant(plans) {
  const now = new Date();
  const tenantId = 'tenant-demo';

  const defaultPlanId = plans['plan-pro']?.id || plans['plan-pro-vision']?.id || plans['plan-starter']?.id;
  const tenant = await prisma.tenant.upsert({
    where: { id: tenantId },
    update: {
      name: 'Sentinel Demo Retailer',
      contactEmail: 'owner@demomart.test',
      planId: defaultPlanId,
      status: 'active',
      billingMode: 'manual',
      billingStatus: 'active',
      updatedAt: now,
    },
    create: {
      id: tenantId,
      name: 'Sentinel Demo Retailer',
      contactEmail: 'owner@demomart.test',
      planId: defaultPlanId,
      status: 'active',
      billingMode: 'manual',
      billingStatus: 'active',
      createdAt: now,
      updatedAt: now,
    },
  });

  const location = await prisma.location.upsert({
    where: { id: 'loc-demo-main' },
    update: { name: 'Main Store', updatedAt: now },
    create: {
      id: 'loc-demo-main',
      tenantId: tenant.id,
      name: 'Main Store',
      address: '123 Demo Street',
      timezone: 'America/New_York',
      isActive: true,
      createdAt: now,
      updatedAt: now,
    },
  });

  // ✅ UPDATED REGISTER — FIXED RELATIONS
  const register = await prisma.register.upsert({
    where: { id: 'reg-demo-1' },
    update: {
      updatedAt: new Date(),
    },
    create: {
      id: 'reg-demo-1',
      name: 'Register 1',
      status: 'online',
      apiKey: 'demo-register-api-key',
      createdAt: new Date(),
      updatedAt: new Date(),

      // Connect to tenant
      tenant: {
        connect: { id: tenantId },
      },

      // Connect to location (required relation)
      location: {
        connect: { id: location.id },
      },
    },
  });

  const camera = await prisma.camera.upsert({
    where: { id: 'cam-demo-1' },
    update: { name: 'Front Counter Camera', updatedAt: now },
    create: {
      id: 'cam-demo-1',
      tenantId: tenant.id,
      locationId: location.id,
      registerId: register.id,
      name: 'Front Counter Camera',
      ingestProtocol: 'rtsp',
      ingestKey: 'demo-ingest-key',
      streamUrl: 'rtsp://demo-stream',
      preRollMs: 2500,
      postRollMs: 6500,
      status: 'online',
      lastHeartbeatAt: now,
      createdAt: now,
      updatedAt: now,
    },
  });

  await prisma.cameraMapping.upsert({
    where: {
      tenantId_cameraId_registerId: {
        tenantId: tenant.id,
        cameraId: camera.id,
        registerId: register.id,
      },
    },
    update: { updatedAt: now },
    create: {
      id: 'map-demo-1',
      tenantId: tenant.id,
      cameraId: camera.id,
      registerId: register.id,
      registerLabel: 'Register 1',
      notes: 'Default demo mapping',
      createdAt: now,
      updatedAt: now,
    },
  });

  await prisma.subscription.upsert({
    where: { id: 'sub-demo-1' },
    update: {
      planId: defaultPlanId,
      status: 'active',
      updatedAt: now,
    },
    create: {
      id: 'sub-demo-1',
      tenantId: tenant.id,
      planId: defaultPlanId,
      status: 'active',
      billingMethod: 'stripe',
      billingCycleDays: 30,
      trialEndDate: null,
      nextBillingDate: new Date(now.getTime() + 1000 * 60 * 60 * 24 * 30),
      createdAt: now,
      updatedAt: now,
    },
  });

  return { tenant, location, register, camera };
}

async function seedDemoClips({ tenant, location, register, camera }) {
  if (!tenant || !camera || !location || !register) return;
  const clips = [
    {
      id: 'clip-demo-1',
      url: 'https://www.dropbox.com/scl/fi/rbt9vi9oq4myi1ej71590/odbhvc1Kq0MH6PkiZRwA4CJDO39I7D-U-Uot6oYwhak.mp4?dl=0',
    },
    {
      id: 'clip-demo-2',
      url: 'https://www.dropbox.com/scl/fi/2c3gqrjg81pqgygcnz57x/Screen_Recording_20251127_110659_YouTube.mp4?dl=0',
    },
    {
      id: 'clip-demo-3',
      url: 'https://www.dropbox.com/scl/fi/87b2y0sqcgwyqguzy769b/Crooked-Cashier-Steals-money-from-register-Santosh-720p-h264.mp4?dl=0',
    },
  ];
  const now = new Date();
  const timestamps = [
    new Date(now.getTime() - 5 * 60 * 1000),
    new Date(now.getTime() - 3 * 60 * 1000),
    new Date(now.getTime() - 1 * 60 * 1000),
  ];

  for (let i = 0; i < clips.length; i += 1) {
    const clip = clips[i];
    const ts = timestamps[i] || now;
    await prisma.suspiciousEvent.upsert({
      where: { id: clip.id },
      update: {
        videoClipUrl: clip.url,
        clipStorageKey: clip.url,
        thumbnailUrl: null,
        thumbnailStorageKey: null,
        status: 'ready',
        notes: 'Seeded demo clip for analysis validation',
        aiDemo: true,
      },
      create: {
        id: clip.id,
        tenantId: tenant.id,
        locationId: location.id,
        registerId: register.id,
        cameraId: camera.id,
        type: 'DEMO_CLIP',
        confidenceScore: 0.8,
        videoClipUrl: clip.url,
        clipStorageKey: clip.url,
        thumbnailUrl: null,
        thumbnailStorageKey: null,
        status: 'ready',
        timestamp: ts,
        processingMs: 0,
        aiDemo: true,
        aiLabels: { seeded: true },
        notes: 'Seeded demo clip for analysis validation',
      },
    });
  }
}

async function main() {
  const plans = await seedPlans();
  await seedAdminUser();
  const demo = await seedDemoTenant(plans);
  await seedDemoOwner(demo?.tenant);
  await seedDemoClips(demo);
}

main()
  .then(async () => {
    await prisma.$disconnect();
    console.log('Seed data applied. Demo owner: owner@demomart.test (tenant-demo)');
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
