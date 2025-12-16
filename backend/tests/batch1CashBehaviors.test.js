const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { runBehaviorDetectors } = require('../src/detectors/runBehaviorDetectors');
const { app, resetStore, loginDemoUser } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 1 cash behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps 12Labs pocketing cues to CASH_POCKETING with bounds', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'CASH_POCKETING',
        label: 'cashier puts cash into pocket with no customer',
        startOffsetSeconds: 4,
        endOffsetSeconds: 10,
        confidence: 0.74,
      }],
    });
    assert.ok(Array.isArray(detections));
    const det = detections.find((d) => d.behaviorType === 'CASH_POCKETING');
    assert.ok(det, 'Expected CASH_POCKETING detection');
    assert.ok(det.incidentEndSeconds > det.incidentStartSeconds);
  });

  it('creates bounded incidents for repeated drawer opens', () => {
    const now = Date.now();
    const clip = {
      timestamp: new Date(now).toISOString(),
      clipPreRollMs: 2000,
      clipDurationSeconds: 30,
    };
    const posEvents = [
      { id: 'drawer-1', eventType: 'drawer_open', timestamp: new Date(now - 1000).toISOString() },
      { id: 'drawer-2', eventType: 'drawer_open', timestamp: new Date(now + 2000).toISOString() },
    ];
    const detections = runBehaviorDetectors({ clip, posEvents });
    const multi = detections.find((d) => d.behaviorType === 'MULTIPLE_DRAWER_OPEN');
    assert.ok(multi, 'Expected MULTIPLE_DRAWER_OPEN detection');
    assert.ok(typeof multi.incidentStartSeconds === 'number');
    assert.ok(multi.incidentEndSeconds > multi.incidentStartSeconds);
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
