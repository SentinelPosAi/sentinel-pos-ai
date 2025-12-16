const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { runBehaviorDetectors } = require('../src/detectors/runBehaviorDetectors');
const { app, resetStore, loginDemoUser } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 2 refund & void behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps refund + no customer cues to FALSE_REFUNDS with bounds', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'REFUND_FRAUD',
        label: 'cashier processes refund with no customer present at counter',
        startOffsetSeconds: 3,
        endOffsetSeconds: 9,
        confidence: 0.7,
      }],
    });
    const det = detections.find((d) => d.behaviorType === 'FALSE_REFUNDS');
    assert.ok(det, 'Expected FALSE_REFUNDS mapping');
    assert.strictEqual(det.incidentStartSeconds, 3);
    assert.strictEqual(det.incidentEndSeconds, 9);
  });

  it('creates bounded refund incidents from POS detectors', () => {
    const now = Date.now();
    const clip = {
      timestamp: new Date(now).toISOString(),
      clipPreRollMs: 2000,
      clipDurationSeconds: 40,
    };
    const posEvents = [
      { id: 'sale-1', eventType: 'sale', timestamp: new Date(now - 60000).toISOString() },
      { id: 'refund-1', eventType: 'refund', timestamp: new Date(now - 2000).toISOString(), metadata: { items: [] } },
    ];
    const detections = runBehaviorDetectors({ clip, posEvents });
    const refundDet = detections.find((d) => d.behaviorType === 'FALSE_REFUNDS' || d.behaviorType === 'REFUND_FRAUD');
    assert.ok(refundDet, 'Expected refund-related detection');
    assert.ok(typeof refundDet.incidentStartSeconds === 'number');
    assert.ok(typeof refundDet.incidentEndSeconds === 'number');
    assert.ok(refundDet.incidentEndSeconds > refundDet.incidentStartSeconds);
  });

  it('incident feed is base feature (ungated by plan)', async () => {
    const auth = await loginDemoUser();
    let res = await request(app)
      .get('/api/tenant/incidents')
      .set('Authorization', `Bearer ${auth.token}`);
    assert.strictEqual(res.statusCode, 200);

    store.db.tenants.forEach((t) => { t.planId = 'plan-trial'; });
    store.db.subscriptions.forEach((s) => { s.planId = 'plan-trial'; });

    res = await request(app)
      .get('/api/tenant/incidents')
      .set('Authorization', `Bearer ${auth.token}`);
    // Incidents feed is intentionally ungated (base feature). Security insights/notifications remain plan-gated.
    assert.strictEqual(res.statusCode, 200);
  });
});
