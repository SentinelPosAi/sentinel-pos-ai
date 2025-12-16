const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { classify12LabsEventsToBehaviorTypes } = require('../src/detectors/classify12LabsEvents');
const { detectionToIncident } = require('../src/services/analysisService');
const { resetStore, loginDemoUser, app } = require('./helpers');
const store = require('../src/data/store');

describe('Batch 6 environment behaviors', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('maps obstruction cues to OBSTRUCTED_CAMERA_VIEW with bounds', () => {
    const detections = classify12LabsEventsToBehaviorTypes({
      segments: [{
        behaviorKey: 'OBSTRUCTED_CAMERA_VIEW',
        label: 'camera view obstructed by an object',
        startOffsetSeconds: 2,
        endOffsetSeconds: 8,
        confidence: 0.7,
      }],
    });
    const det = detections.find((d) => d.behaviorType === 'OBSTRUCTED_CAMERA_VIEW');
    assert.ok(det, 'Expected OBSTRUCTED_CAMERA_VIEW mapping');
    assert.strictEqual(det.incidentStartSeconds, 2);
    assert.strictEqual(det.incidentEndSeconds, 8);
  });

  it('creates incidents with bounded offsets', () => {
    const det = {
      behaviorType: 'CAMERA_TAMPERING',
      incidentStartSeconds: 1,
      incidentEndSeconds: 5,
      confidence: 0.7,
      source: '12LABS',
      evidence: { keywordsMatched: ['camera tampering'] },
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
