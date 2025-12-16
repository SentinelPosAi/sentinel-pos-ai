// Phase 8 integration smoke: ensure quality metadata survives enrichment -> persistence -> serialization.
const { describe, it, beforeEach } = require('node:test');
const assert = require('assert');
const request = require('supertest');
const { evaluateSignalQuality } = require('../src/services/signalQualityEngine');
const { app, resetStore, loginDemoUser } = require('./helpers');
const store = require('../src/data/store');

describe('Phase 8 integration smoke', () => {
  beforeEach(async () => {
    await resetStore();
  });

  it('persists and serializes evidence.quality for enriched incidents', async () => {
    const auth = await loginDemoUser();
    const tenantId = auth.tenantId || auth.tenant?.id;
    assert.ok(tenantId, 'tenantId required for smoke test');

    const incident = {
      id: 'phase8-smoke-1',
      tenantId,
      cameraId: 'cam-smoke',
      behaviorType: 'CASH_POCKETING',
      riskScore: 90,
      confidence: 0.8,
      source: 'HYBRID',
      incidentStartSeconds: 5,
      incidentEndSeconds: 12,
      startOffsetSeconds: 5,
      endOffsetSeconds: 12,
      eventTimestamp: new Date().toISOString(),
      evidence: {},
    };

    const enriched = await evaluateSignalQuality({
      tenantId,
      cameraId: incident.cameraId,
      incidents: [incident],
      recentIncidents: [],
    });
    const enrichedInc = enriched.incidents[0];
    assert.ok(enrichedInc?.evidence?.quality, 'enrichment should produce evidence.quality');

    // Persist into in-memory store and serialize through the same formatter used by the incidents endpoint.
    const db = store.db;
    db.aiAnalysisItems = [enrichedInc];
    store.save();

    const res = await request(app)
      .get('/api/tenant/incidents')
      .set('Authorization', `Bearer ${auth.token}`);

    assert.strictEqual(res.statusCode, 200);
    const items = res.body?.items || [];
    const found = items.find((i) => i.id === incident.id);
    assert.ok(found, 'incident should be returned by incidents endpoint');
    assert.ok(found.evidence, 'evidence should be present');
    assert.ok(found.evidence.quality, 'evidence.quality should be present');
    assert.strictEqual(found.evidence.quality.tier, 'CRITICAL');
    assert.ok(found.evidence.quality.effectiveConfidence <= incident.confidence);
    assert.ok(found.evidence.quality.dedupeKey);
  });
});
