const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { detectionToIncident } = require('../src/services/analysisService');
const { resetStore, loginDemoUser, app } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 3 scan behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps pass-around cues to PASS_AROUND_SCANNER with preserved bounds', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'PASS_AROUND_SCANNER',
        label: 'item passes around scanner without scanning',
        startOffsetSeconds: 5,
        endOffsetSeconds: 9,
        confidence: 0.8,
      }],
    });
    const det = detections.find((d) => d.behaviorType === 'PASS_AROUND_SCANNER');
    assert.ok(det, 'Expected PASS_AROUND_SCANNER mapping');
    assert.strictEqual(det.incidentStartSeconds, 5);
    assert.strictEqual(det.incidentEndSeconds, 9);
  });

  it('creates incidents with bounded offsets from detection', () => {
    const det = {
      behaviorType: 'PASS_AROUND_SCANNER',
      incidentStartSeconds: 2,
      incidentEndSeconds: 7,
      confidence: 0.75,
      source: '12LABS',
      evidence: { keywordsMatched: ['passes around scanner'] },
    };
    const clip = {
      id: 'demo',
      tenantId: 'tenant',
      timestamp: new Date().toISOString(),
      clipDurationSeconds: 30,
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
