// Stripe subscription helpers: create checkout sessions, customers, and ingest webhooks.
const { v4: uuid } = require('uuid');
const plansConfig = require('../config/stripePlans');
const { logger } = require('../utils/logger');
const { getPlanCapabilities } = require('../utils/plans');

const STRIPE_SECRET = process.env.STRIPE_SECRET_KEY;
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;

function getStripe() {
  if (!STRIPE_SECRET) return null;
  try {
    // Lazy require to avoid dependency errors when Stripe is not installed
    // eslint-disable-next-line global-require
    const Stripe = require('stripe');
    return Stripe(STRIPE_SECRET);
  } catch (err) {
    logger.warn('[stripe] SDK not available, staying in demo mode');
    return null;
  }
}

function mapPlanToPrice(planId) {
  const priceId = plansConfig[planId]?.priceId;
  return priceId || null;
}

function mapPriceToPlan(priceId) {
  if (!priceId) return null;
  const entry = Object.entries(plansConfig).find(([, cfg]) => cfg.priceId === priceId);
  return entry ? entry[0] : null;
}

async function ensureCustomer({ stripe, tenant }) {
  if (!stripe) {
    return { id: tenant.stripeCustomerId || `demo-${tenant.id}` };
  }
  if (tenant.stripeCustomerId) {
    return await stripe.customers.retrieve(tenant.stripeCustomerId);
  }
  const customer = await stripe.customers.create({
    email: tenant.contactEmail || undefined,
    name: tenant.name || undefined,
    metadata: { tenantId: tenant.id },
  });
  return customer;
}

async function createCheckoutSession({ tenant, planId, successUrl, cancelUrl, repos }) {
  const stripe = getStripe();
  const priceId = mapPlanToPrice(planId);
  if (!priceId) {
    const err = new Error('STRIPE_PRICE_NOT_CONFIGURED');
    err.code = 'STRIPE_PRICE_NOT_CONFIGURED';
    throw err;
  }

  if (!stripe) {
    return {
      demo: true,
      url: `${successUrl || 'http://localhost:5173/app/usage'}?demoCheckout=1&plan=${planId}`,
    };
  }

  const customer = await ensureCustomer({ stripe, tenant });
  if (!tenant.stripeCustomerId && repos?.tenants?.update) {
    await repos.tenants.update(tenant.id, { stripeCustomerId: customer.id });
  }

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customer.id,
    success_url: successUrl || 'http://localhost:5173/app/usage?status=success',
    cancel_url: cancelUrl || 'http://localhost:5173/app/usage?status=cancel',
    metadata: { tenantId: tenant.id, planId },
    line_items: [{ price: priceId, quantity: 1 }],
  });
  return session;
}

function normalizeBillingStatus(status) {
  const norm = String(status || '').toLowerCase();
  if (['active', 'trialing', 'trial'].includes(norm)) return 'active';
  if (norm === 'past_due') return 'past_due';
  if (norm === 'canceled' || norm === 'cancelled') return 'canceled';
  if (norm === 'unpaid' || norm === 'incomplete_expired') return 'inactive';
  return norm || 'inactive';
}

async function applyBillingUpdate({
  repos,
  tenantId,
  planId,
  stripeCustomerId = null,
  stripeSubscriptionId = null,
  billingStatus = 'active',
}) {
  if (!repos?.tenants?.update) return null;
  const tenant = await repos.tenants.getById(tenantId);
  if (!tenant) return null;
  const updates = {
    billingMode: 'stripe',
    billingStatus: normalizeBillingStatus(billingStatus),
    stripeCustomerId: stripeCustomerId || tenant.stripeCustomerId || null,
    stripeSubscriptionId: stripeSubscriptionId || tenant.stripeSubscriptionId || null,
  };
  if (planId) updates.planId = planId;
  await repos.tenants.update(tenantId, updates);
  if (repos.subscriptions?.upsert) {
    await repos.subscriptions.upsert(tenantId, {
      planId: planId || tenant.planId,
      status: billingStatus,
      billingMethod: 'stripe',
      nextBillingDate: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString(),
    });
  }
  if (repos.paymentRecords?.create) {
    await repos.paymentRecords.create(tenantId, {
      id: uuid(),
      planId: planId || tenant.planId,
      amountCents: 0,
      currency: 'usd',
      status: billingStatus === 'active' ? 'paid' : 'pending',
      type: 'activation',
      method: 'stripe',
      createdAt: new Date().toISOString(),
    });
  }
  return updates;
}

async function handleWebhookEvent(req, { repos }) {
  const stripe = getStripe();
  if (!stripe || !STRIPE_WEBHOOK_SECRET) {
    return { ok: true, mode: 'demo' };
  }
  const raw = req.rawBody || req.body;
  let event;
  try {
    event = stripe.webhooks.constructEvent(raw, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    logger.error('[stripe] webhook signature failed', { error: err.message });
    return { ok: false, error: 'INVALID_SIGNATURE' };
  }

  const type = event.type || '';
  const data = event.data?.object || {};
  const stripeCustomerId = data.customer || data.customerId || data.customer_id || null;
  const stripeSubscriptionId = data.id || data.subscription || null;
  const metadataTenantId = data.metadata?.tenantId || null;
  const status = normalizeBillingStatus(data.status || data.subscription?.status);

  // Resolve tenantId
  let tenantId = metadataTenantId;
  if (!tenantId && stripeCustomerId && repos?.tenants?.list) {
    const allTenants = await repos.tenants.list();
    const match = (allTenants || []).find((t) => t.stripeCustomerId === stripeCustomerId);
    if (match) tenantId = match.id;
  }

  // Map planId from price if present
  let planId = null;
  const items = data.items?.data || data.lines?.data || [];
  const priceId = items[0]?.price?.id || data.price?.id || null;
  if (priceId) {
    planId = mapPriceToPlan(priceId);
  } else if (data.metadata?.planId) {
    planId = data.metadata.planId;
  }

  if (tenantId) {
    await applyBillingUpdate({
      repos,
      tenantId,
      planId,
      stripeCustomerId,
      stripeSubscriptionId,
      billingStatus: status,
    });
  }

  if (type === 'invoice.payment_failed' && tenantId) {
    logger.warn('[stripe] payment failed', { tenantId, stripeSubscriptionId, status });
  }

  return { ok: true, type, tenantId, planId, status };
}

function isStripeReady() {
  return Boolean(STRIPE_SECRET);
}

function isBillingActive(tenant = {}) {
  if (!tenant || tenant.billingMode !== 'stripe') return true;
  const status = normalizeBillingStatus(tenant.billingStatus || 'inactive');
  return ['active', 'trialing', 'trial', 'grace'].includes(status);
}

module.exports = {
  getStripe,
  createCheckoutSession,
  handleWebhookEvent,
  mapPlanToPrice,
  mapPriceToPlan,
  normalizeBillingStatus,
  isBillingActive,
  stripeReady: isStripeReady(),
};
