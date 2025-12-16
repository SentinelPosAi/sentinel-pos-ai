/* eslint-disable no-console */
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();
const TRIAL_IDS = ['plan-trial', 'plan-Trial'];

async function getTrialPlan() {
  const plan = await prisma.plan.findFirst({
    where: { id: { in: TRIAL_IDS } },
    orderBy: { id: 'asc' },
  });
  if (!plan) {
    throw new Error('Trial plan not found. Please run scripts/syncPlans.js first.');
  }
  return plan;
}

async function alignTenant(tenant, trialPlan) {
  const subs = await prisma.subscription.findMany({
    where: { tenantId: tenant.id },
    orderBy: { createdAt: 'desc' },
  });
  let subscription = subs[0] || null;

  // Normalize subscription planId
  if (subscription && !subscription.planId) {
    subscription = await prisma.subscription.update({
      where: { id: subscription.id },
      data: { planId: tenant.planId || trialPlan.id },
    });
  }

  // If no subscription, create one from tenant.planId or trial
  if (!subscription) {
    const now = new Date();
    subscription = await prisma.subscription.create({
      data: {
        id: `sub-${tenant.id}`,
        tenantId: tenant.id,
        planId: tenant.planId || trialPlan.id,
        status: tenant.status || 'trialing',
        billingMethod: 'stripe',
        billingCycleDays: 30,
        startsAt: now,
        createdAt: now,
        updatedAt: now,
      },
    });
  }

  // If tenant missing planId, adopt subscription.planId
  const desiredPlanId = subscription.planId || tenant.planId || trialPlan.id;
  if (!tenant.planId || tenant.planId !== desiredPlanId) {
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { planId: desiredPlanId, status: subscription.status || tenant.status || 'trialing' },
    });
  }

  // If subscription has lower-case trial, align to capitalized Trial plan
  if (TRIAL_IDS.includes(subscription.planId) && subscription.planId !== trialPlan.id) {
    await prisma.subscription.update({
      where: { id: subscription.id },
      data: { planId: trialPlan.id },
    });
    await prisma.tenant.update({
      where: { id: tenant.id },
      data: { planId: trialPlan.id },
    });
  }
}

async function main() {
  console.log('[align] starting tenant/subscription alignment...');
  const trialPlan = await getTrialPlan();
  const tenants = await prisma.tenant.findMany();
  let processed = 0;
  for (const tenant of tenants) {
    await alignTenant(tenant, trialPlan);
    processed += 1;
  }
  console.log(`[align] completed for ${processed} tenants`);
}

main()
  .catch((err) => {
    console.error('[align] failed', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
