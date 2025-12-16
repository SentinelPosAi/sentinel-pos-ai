/* eslint-disable no-console */
const path = require('path');
const fs = require('fs-extra');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

const pick = (obj = {}, keys = []) => keys.reduce((acc, key) => {
  if (obj[key] !== undefined) acc[key] = obj[key];
  return acc;
}, {});

function sanitizePlan(plan = {}) {
  const payload = pick(plan, ['id', 'name', 'price', 'features', 'limits', 'createdAt', 'updatedAt']);
  if (payload.price !== undefined && payload.price !== null) {
    const num = Number(payload.price);
    payload.price = Number.isNaN(num) ? null : num;
  }
  return payload;
}

function sanitizeTenant(tenant = {}) {
  return pick(tenant, ['id', 'name', 'contactEmail', 'planId', 'status', 'createdAt', 'updatedAt', 'deletedAt']);
}

function sanitizeUser(user = {}) {
  return pick(user, ['id', 'name', 'email', 'passwordHash', 'role', 'tenantId', 'createdAt', 'updatedAt', 'lastLogin']);
}

function sanitizeSubscription(sub = {}) {
  const payload = pick(sub, [
    'id',
    'tenantId',
    'planId',
    'status',
    'billingMethod',
    'billingCycleDays',
    'notes',
    'trialEndDate',
    'nextBillingDate',
    'createdAt',
    'updatedAt',
  ]);
  if (payload.billingCycleDays !== undefined && payload.billingCycleDays !== null) {
    const num = Number(payload.billingCycleDays);
    payload.billingCycleDays = Number.isNaN(num) ? null : num;
  }
  return payload;
}

async function main() {
  const dbPath = path.join(__dirname, '..', 'data', 'db.json');
  if (!fs.existsSync(dbPath)) {
    console.error('db.json not found at', dbPath);
    process.exit(1);
  }
  const data = fs.readJSONSync(dbPath);
  const summary = { plans: 0, tenants: 0, users: 0, subscriptions: 0 };

  console.log('[migrate] Plans');
  for (const plan of data.plans || []) {
    const payload = sanitizePlan(plan);
    await prisma.plan.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
    summary.plans += 1;
  }

  console.log('[migrate] Tenants');
  for (const tenant of data.tenants || []) {
    const payload = sanitizeTenant(tenant);
    await prisma.tenant.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
    summary.tenants += 1;
  }

  console.log('[migrate] Users');
  for (const user of data.users || []) {
    const payload = sanitizeUser(user);
    await prisma.user.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
    summary.users += 1;
  }

  console.log('[migrate] Subscriptions');
  for (const sub of data.subscriptions || []) {
    const payload = sanitizeSubscription(sub);
    await prisma.subscription.upsert({
      where: { id: payload.id },
      update: payload,
      create: payload,
    });
    summary.subscriptions += 1;
  }

  console.log('[migrate] Complete', summary);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
