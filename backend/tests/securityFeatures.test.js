// Security feature gating: ensures tenant analytics respect plan capabilities.
const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { app, resetStore, loginDemoUser } = require('./helpers');
const aggregationCache = require('../src/utils/aggregationCache');
const store = require('../src/data/store');

describe('Security feature gating', () => {
  beforeEach(async () => {
    await resetStore();
    aggregationCache.clear();
  });

  it('allows security insights when plan capability is enabled', async () => {
    const auth = await loginDemoUser();
    const res = await request(app)
      .get('/api/tenant/analytics/insights')
      .set('Authorization', `Bearer ${auth.token}`);

    assert.strictEqual(res.statusCode, 200);
    assert.ok(res.body);
  });

  it('blocks security insights when plan capability is disabled', async () => {
    const auth = await loginDemoUser();
    // Flip the demo tenant to the trial plan which does not include security insights.
    store.db.subscriptions.forEach((sub) => { sub.planId = 'plan-trial'; });
    store.db.tenants.forEach((tenant) => { tenant.planId = 'plan-trial'; });
    aggregationCache.clear();

    const res = await request(app)
      .get('/api/tenant/analytics/insights')
      .set('Authorization', `Bearer ${auth.token}`);

    assert.strictEqual(res.statusCode, 403);
    assert.strictEqual(res.body.error, 'FEATURE_NOT_AVAILABLE');
  });

  it('blocks when billing mode is stripe and status is past_due', async () => {
    const auth = await loginDemoUser();
    // Simulate Stripe-managed tenant with past_due status.
    store.db.tenants.forEach((tenant) => {
      tenant.billingMode = 'stripe';
      tenant.billingStatus = 'past_due';
    });
    aggregationCache.clear();

    const res = await request(app)
      .get('/api/tenant/analytics/insights')
      .set('Authorization', `Bearer ${auth.token}`);

    assert.strictEqual(res.statusCode, 402);
    assert.strictEqual(res.body.error, 'BILLING_STATUS_BLOCK');
  });

  it('allows incidents regardless of plan capability (no 403)', async () => {
    const auth = await loginDemoUser();
    // Force a plan without security/insights capabilities.
    store.db.subscriptions.forEach((sub) => { sub.planId = 'plan-trial'; });
    store.db.tenants.forEach((tenant) => { tenant.planId = 'plan-trial'; });

    const res = await request(app)
      .get('/api/tenant/incidents')
      .set('Authorization', `Bearer ${auth.token}`);

    assert.strictEqual(res.statusCode, 200);
    const items = Array.isArray(res.body?.items) ? res.body.items : [];
    assert.ok(Array.isArray(items));
  });
});
