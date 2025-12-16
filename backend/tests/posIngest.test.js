const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { app, resetStore, loginDemoUser } = require('./helpers');

describe('POS ingest', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('ingests a valid POS event', async () => {
    const auth = await loginDemoUser();
    const registers = await request(app)
      .get('/api/registers')
      .set('Authorization', `Bearer ${auth.token}`);
    const registerId = registers.body[0]?.id;
    assert.ok(registerId, 'registerId should exist');

    const payload = {
      eventType: 'SALE',
      registerId,
      timestamp: '2025-01-01T00:00:00.000Z',
      amount: 42.5,
      items: [{ sku: 'SKU1', quantity: 1, price: 42.5 }],
    };

    const res = await request(app)
      .post('/api/pos-events')
      .set('Authorization', `Bearer ${auth.token}`)
      .send(payload);

    assert.strictEqual(res.statusCode === 200 || res.statusCode === 201, true);
    assert.ok(res.body.id || res.body.eventType, 'response should include event');
  });

  it('rejects invalid payload', async () => {
    const auth = await loginDemoUser();
    const res = await request(app)
      .post('/api/pos-events')
      .set('Authorization', `Bearer ${auth.token}`)
      .send({ registerId: 'reg-1' }); // missing eventType/timestamp

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.error, 'VALIDATION_ERROR');
  });

  it('requires auth', async () => {
    const res = await request(app)
      .post('/api/pos-events')
      .send({ eventType: 'SALE', registerId: 'reg-1', timestamp: new Date().toISOString(), amount: 1 });
    assert.strictEqual(res.statusCode, 401);
  });
});
