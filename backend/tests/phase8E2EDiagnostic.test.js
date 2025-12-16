const { describe, it } = require('node:test');
const assert = require('assert');
const { evaluateSignalQuality } = require('../src/services/signalQualityEngine');
const { decideNotification } = require('../src/services/notificationPolicy');

const tenantId = 'tenant-test';
const cameraId = 'camera-1';

function buildIncident({
  id,
  behaviorType,
  start = 0,
  end = 6,
  riskScore = 70,
  confidence = 0.8,
  source = '12LABS',
}) {
  return {
    id,
    tenantId,
    cameraId,
    behaviorType,
    incidentStartSeconds: start,
    incidentEndSeconds: end,
    startOffsetSeconds: start,
    endOffsetSeconds: end,
    riskScore,
    riskLevel: riskScore >= 85 ? 'HIGH' : riskScore >= 65 ? 'MEDIUM' : 'LOW',
    confidence,
    source,
    evidence: {},
  };
}

describe('Phase 8 end-to-end diagnostic', () => {
  it('enriches incidents with quality metadata and correlation, and supports notification decisions', async () => {
    const incidents = [
      buildIncident({ id: 'inc-critical', behaviorType: 'CASH_POCKETING', start: 10, end: 16, riskScore: 92, confidence: 0.9 }),
      buildIncident({ id: 'inc-review-a', behaviorType: 'SUSPICIOUS_REGISTER_ACTIVITY', start: 30, end: 36, riskScore: 72, confidence: 0.7 }),
      buildIncident({ id: 'inc-review-b', behaviorType: 'MULTIPLE_PEOPLE_BEHIND_COUNTER', start: 35, end: 42, riskScore: 73, confidence: 0.72 }),
      buildIncident({ id: 'inc-noise', behaviorType: 'LOITERING_AT_POS', start: 50, end: 56, riskScore: 50, confidence: 0.5 }),
    ];

    const result = await evaluateSignalQuality({
      tenantId,
      planCode: 'ENTERPRISE',
      cameraId,
      incidents,
      recentIncidents: [],
    });

    assert.ok(Array.isArray(result.incidents));
    // Expect original incidents plus one correlated synthetic.
    assert.ok(result.incidents.length >= incidents.length);

    const byId = Object.fromEntries(result.incidents.filter((i) => i.id).map((i) => [i.id, i]));
    const correlated = result.incidents.find((i) => i.behaviorType === 'CORRELATED_RISK');

    // Bounds and quality enrichment
    result.incidents.forEach((inc) => {
      assert.ok(typeof inc.incidentStartSeconds === 'number');
      assert.ok(typeof inc.incidentEndSeconds === 'number');
      assert.ok(inc.incidentEndSeconds > inc.incidentStartSeconds);
      assert.ok(inc.confidence === null || (inc.confidence >= 0 && inc.confidence <= 1));
      assert.ok(inc.evidence?.quality);
      assert.ok(inc.evidence.quality.tier);
    });

    // Critical stays critical
    const crit = byId['inc-critical'];
    assert.strictEqual(crit.evidence.quality.tier, 'CRITICAL');

    // Noise stays noise
    const noise = byId['inc-noise'];
    assert.strictEqual(noise.evidence.quality.tier, 'NOISE');

    // Correlation created and members muted
    assert.ok(correlated, 'correlated incident should be created');
    assert.strictEqual(correlated.evidence?.quality?.tier, 'CRITICAL');
    assert.ok(correlated.evidence?.correlation?.correlatedIncidentIds?.length >= 2);
    const memberMutedFlags = result.incidents
      .filter((i) => ['inc-review-a', 'inc-review-b'].includes(i.id))
      .map((i) => i.evidence?.quality?.mutedByCorrelation === true);
    assert.ok(memberMutedFlags.every(Boolean), 'correlation members should be muted');

    // Notification decisions
    const planWithNotifications = { capabilities: { canUseTenantNotifications: true, canUseReviewNotifications: true } };
    const critDecision = decideNotification({ incident: crit, plan: planWithNotifications });
    assert.strictEqual(critDecision.shouldNotify, true);
    assert.strictEqual(critDecision.urgency, 'IMMEDIATE');

    const correlatedDecision = decideNotification({ incident: correlated, plan: planWithNotifications });
    assert.strictEqual(correlatedDecision.shouldNotify, true);

    const noiseDecision = decideNotification({ incident: noise, plan: planWithNotifications });
    assert.strictEqual(noiseDecision.shouldNotify, false);
  });
});
