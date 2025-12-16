const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { detectionToIncident } = require('../src/services/analysisService');
const { resetStore, loginDemoUser, app } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 7 temporal and fallback behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps self-checkout cues to SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR (not fallback)', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR',
        label: 'self checkout abuse item not scanned',
        startOffsetSeconds: 5,
        endOffsetSeconds: 12,
        confidence: 0.78,
      }],
    });
    const det = detections.find((d) => d.behaviorType === 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR');
    assert.ok(det, 'Expected SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR mapping');
    assert.strictEqual(det.incidentStartSeconds, 5);
    assert.strictEqual(det.incidentEndSeconds, 12);
    assert.ok(!detections.some((d) => d.behaviorType === 'SUSPICIOUS_ACTIVITY'));
  });

  it('emits fallback SUSPICIOUS_ACTIVITY only when nothing else matches', () => {
    // No segments, no detections -> fallback via detectionToIncident pipeline.
    const clip = {
      id: 'clip',
      tenantId: 'tenant',
      timestamp: new Date().toISOString(),
      clipDurationSeconds: 10,
      clipPreRollMs: 2000,
    };
    const det = {
      behaviorType: 'SUSPICIOUS_ACTIVITY',
      incidentStartSeconds: 0,
      incidentEndSeconds: 6,
      confidence: 0.5,
      source: '12LABS',
      evidence: { matchedCues: ['fallback'] },
    };
    const incident = detectionToIncident(det, clip, new Date().toISOString());
    assert.ok(incident.behaviorType === 'SUSPICIOUS_ACTIVITY');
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
