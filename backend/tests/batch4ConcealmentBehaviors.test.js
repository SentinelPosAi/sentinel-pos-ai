const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { detectionToIncident } = require('../src/services/analysisService');
const { resetStore, loginDemoUser, app } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 4 concealment & transfer behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps concealment cues to ITEM_CONCEALMENT_CUSTOMER with bounds', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'ITEM_CONCEALMENT_CUSTOMER',
        label: 'customer conceals item in bag',
        startOffsetSeconds: 4,
        endOffsetSeconds: 11,
        confidence: 0.8,
      }],
    });
    const det = detections.find((d) => d.behaviorType === 'ITEM_CONCEALMENT_CUSTOMER');
    assert.ok(det, 'Expected ITEM_CONCEALMENT_CUSTOMER mapping');
    assert.strictEqual(det.incidentStartSeconds, 4);
    assert.strictEqual(det.incidentEndSeconds, 11);
  });

  it('creates incident bounds from detection', () => {
    const det = {
      behaviorType: 'SUSPICIOUS_BAG_EXCHANGE',
      incidentStartSeconds: 3,
      incidentEndSeconds: 8,
      confidence: 0.7,
      source: '12LABS',
      evidence: { keywordsMatched: ['bag exchange'] },
    };
    const clip = {
      id: 'clip',
      tenantId: 'tenant',
      timestamp: new Date().toISOString(),
      clipDurationSeconds: 25,
      clipPreRollMs: 2000,
    };
    const incident = detectionToIncident(det, clip, new Date().toISOString());
    assert.ok(typeof incident.incidentStartSeconds === 'number');
    assert.ok(typeof incident.incidentEndSeconds === 'number');
    assert.ok(incident.incidentEndSeconds > incident.incidentStartSeconds);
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
