const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { detectionToIncident } = require('../src/services/analysisService');
const { resetStore, loginDemoUser, app } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 5 access behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps drawer reach cues to CUSTOMER_REACHING_INTO_DRAWER with bounds', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'CUSTOMER_REACHING_INTO_DRAWER',
        label: 'customer reaches into cash drawer',
        startOffsetSeconds: 6,
        endOffsetSeconds: 12,
        confidence: 0.8,
      }],
    });
    const det = detections.find((d) => d.behaviorType === 'CUSTOMER_REACHING_INTO_DRAWER');
    assert.ok(det, 'Expected CUSTOMER_REACHING_INTO_DRAWER mapping');
    assert.strictEqual(det.incidentStartSeconds, 6);
    assert.strictEqual(det.incidentEndSeconds, 12);
  });

  it('creates incidents with bounded offsets from detection', () => {
    const det = {
      behaviorType: 'UNAUTHORIZED_DEVICE_USE',
      incidentStartSeconds: 1,
      incidentEndSeconds: 5,
      confidence: 0.7,
      source: '12LABS',
      evidence: { keywordsMatched: ['filming register'] },
    };
    const clip = {
      id: 'clip',
      tenantId: 'tenant',
      timestamp: new Date().toISOString(),
      clipDurationSeconds: 20,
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
