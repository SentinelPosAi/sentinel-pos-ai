const { describe, it } = require('node:test');
const assert = require('assert');
const { evaluateSignalQuality } = require('../src/services/signalQualityEngine');
const { DEFAULT_POLICY } = require('../src/config/signalQualityPolicy');

function baseIncident(overrides = {}) {
  return {
    behaviorType: 'CASH_POCKETING',
    incidentStartSeconds: 0,
    incidentEndSeconds: 5,
    confidence: 0.8,
    riskScore: 90,
    tenantId: 't',
    cameraId: 'cam',
    eventTimestamp: new Date().toISOString(),
    ...overrides,
  };
}

describe('signalQualityEngine', () => {
  it('maps tier by thresholds', () => {
    const inc = baseIncident({ riskScore: 55, behaviorType: 'SUSPICIOUS_ACTIVITY', confidence: 0.5 });
    const result = evaluateSignalQuality({ incidents: [inc] });
    assert.strictEqual(result.incidents[0].evidence.quality.tier, 'NOISE');

    const inc2 = baseIncident({ riskScore: 70, confidence: 0.7, behaviorType: 'UNUSUAL_DRAWER_OPEN_PATTERN' });
    const result2 = evaluateSignalQuality({ incidents: [inc2] });
    assert.strictEqual(result2.incidents[0].evidence.quality.tier, 'REVIEW');

    const inc3 = baseIncident({ riskScore: 90, confidence: 0.9 });
    const result3 = evaluateSignalQuality({ incidents: [inc3] });
    assert.strictEqual(result3.incidents[0].evidence.quality.tier, 'CRITICAL');
  });

  it('applies plan override', () => {
    const inc = baseIncident({ riskScore: 65, behaviorType: 'SUSPICIOUS_ACTIVITY', confidence: 0.6 });
    const result = evaluateSignalQuality({ incidents: [inc], planCode: 'STARTER' });
    assert.strictEqual(result.incidents[0].evidence.quality.tier, 'NOISE');
  });

  it('alwaysNoise enforcement', () => {
    const inc = baseIncident({ behaviorType: 'LOITERING_AT_POS', riskScore: 95, confidence: 0.95 });
    const result = evaluateSignalQuality({ incidents: [inc] });
    assert.strictEqual(result.incidents[0].evidence.quality.tier, 'NOISE');
  });

  it('dedupe decay downgrades tier', () => {
    const recent = [
      baseIncident({ eventTimestamp: new Date().toISOString() }),
      baseIncident({ eventTimestamp: new Date().toISOString() }),
    ];
    const inc = baseIncident({ confidence: 0.65, riskScore: 82 });
    const result = evaluateSignalQuality({
      incidents: [inc],
      recentIncidents: recent,
      policy: { ...DEFAULT_POLICY, dedupe: { ...DEFAULT_POLICY.dedupe, decayPerRepeat: 0.2 } },
    });
    const effConf = result.incidents[0].evidence.quality.effectiveConfidence;
    assert.ok(effConf < inc.confidence);
    assert.ok(['REVIEW', 'NOISE'].includes(result.incidents[0].evidence.quality.tier));
  });

  it('duplicate decay math matches expected', () => {
    const inc = baseIncident({ confidence: 0.9, riskScore: 90 });
    const result = evaluateSignalQuality({
      incidents: [inc],
      recentIncidents: [
        baseIncident(),
        baseIncident(),
      ],
    });
    const eff = result.incidents[0].evidence.quality.effectiveConfidence;
    const expected = 0.9 * 0.88 * 0.88;
    assert.ok(Math.abs(eff - expected) < 0.01);
  });

  it('critical constraint survives decay for high-loss behaviors', () => {
    const inc = baseIncident({ behaviorType: 'CASH_POCKETING', confidence: 0.95, riskScore: 92 });
    const recent = [
      baseIncident({ behaviorType: 'CASH_POCKETING' }),
      baseIncident({ behaviorType: 'CASH_POCKETING' }),
      baseIncident({ behaviorType: 'CASH_POCKETING' }),
    ];
    const result = evaluateSignalQuality({
      incidents: [inc],
      recentIncidents: recent,
      policy: { ...DEFAULT_POLICY, dedupe: { ...DEFAULT_POLICY.dedupe, decayPerRepeat: 0.05 } },
    });
    const quality = result.incidents[0].evidence.quality;
    assert.ok(quality.effectiveConfidence < inc.confidence);
    assert.strictEqual(quality.tier, 'CRITICAL');
  });

  it('tier downgrade from decay thresholds', () => {
    const inc = baseIncident({ confidence: 0.6, riskScore: 85 });
    const result = evaluateSignalQuality({
      incidents: [inc],
      recentIncidents: [
        baseIncident({ riskScore: 85 }),
        baseIncident({ riskScore: 85 }),
      ],
      policy: { ...DEFAULT_POLICY, dedupe: { ...DEFAULT_POLICY.dedupe, decayPerRepeat: 0.3 } },
    });
    const tier = result.incidents[0].evidence.quality.tier;
    assert.ok(tier === 'REVIEW' || tier === 'NOISE');
  });

  it('no cross-type dedupe', () => {
    const recent = [
      baseIncident({ behaviorType: 'CASH_POCKETING' }),
      baseIncident({ behaviorType: 'SWEETHEARTING' }),
    ];
    const inc = baseIncident({ behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR', confidence: 0.8, riskScore: 80 });
    const result = evaluateSignalQuality({ incidents: [inc], recentIncidents: recent });
    assert.strictEqual(result.incidents[0].evidence.quality.repeatCount, 0);
  });

  it('suppression at confidence floor for duplicates', () => {
    const policy = {
      ...DEFAULT_POLICY,
      dedupe: { ...DEFAULT_POLICY.dedupe, minConfidenceFloor: 0.45 },
    };
    const inc = baseIncident({ confidence: 0.45, riskScore: 70, behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR' });
    const result = evaluateSignalQuality({
      incidents: [inc],
      recentIncidents: [
        baseIncident({ behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR' }),
        baseIncident({ behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR' }),
        baseIncident({ behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR' }),
      ],
      policy,
    });
    const quality = result.incidents[0].evidence.quality;
    assert.strictEqual(quality.suppressed, true);
    assert.strictEqual(quality.suppressionReason, 'duplicate_confidence_floor');
  });

  it('preserves bounds after quality evaluation', () => {
    const inc = baseIncident({ incidentStartSeconds: 2, incidentEndSeconds: 6 });
    const result = evaluateSignalQuality({ incidents: [inc] });
    const out = result.incidents[0];
    assert.strictEqual(out.incidentStartSeconds, 2);
    assert.strictEqual(out.incidentEndSeconds, 6);
  });

  it('correlates two review incidents into one critical', () => {
    const a = baseIncident({ id: 'a', behaviorType: 'SUSPICIOUS_REGISTER_ACTIVITY', incidentStartSeconds: 0, incidentEndSeconds: 3, confidence: 0.7, riskScore: 70 });
    const b = baseIncident({ id: 'b', behaviorType: 'UNUSUAL_DRAWER_OPEN_PATTERN', incidentStartSeconds: 4, incidentEndSeconds: 7, confidence: 0.72, riskScore: 72 });
    const result = evaluateSignalQuality({ incidents: [a, b], policy: DEFAULT_POLICY });
    const correlated = result.incidents.find((i) => i.behaviorType === 'CORRELATED_RISK');
    assert.ok(correlated, 'Expected correlated incident');
    assert.strictEqual(correlated.evidence.quality.tier, 'CRITICAL');
    const marked = result.incidents.filter((i) => ['a', 'b'].includes(i.id));
    marked.forEach((m) => {
      assert.ok(m.evidence.quality.correlated);
      assert.strictEqual(m.evidence.quality.suppressed, true);
    });
    assert.strictEqual(correlated.incidentStartSeconds, 0);
    assert.strictEqual(correlated.incidentEndSeconds, 7);
  });

  it('mix of noise and review can correlate', () => {
    const a = baseIncident({ id: 'c', behaviorType: 'LOITERING_AT_POS', incidentStartSeconds: 0, incidentEndSeconds: 2, confidence: 0.55, riskScore: 55 });
    const b = baseIncident({ id: 'd', behaviorType: 'UNUSUAL_DRAWER_OPEN_PATTERN', incidentStartSeconds: 3, incidentEndSeconds: 5, confidence: 0.65, riskScore: 70 });
    const result = evaluateSignalQuality({ incidents: [a, b], policy: DEFAULT_POLICY });
    const correlated = result.incidents.find((i) => i.behaviorType === 'CORRELATED_RISK');
    assert.ok(correlated, 'Expected correlated incident');
  });

  it('same behavior type twice does not correlate when diversity required', () => {
    const a = baseIncident({ id: 'e', behaviorType: 'SUSPICIOUS_REGISTER_ACTIVITY', incidentStartSeconds: 0, incidentEndSeconds: 2, confidence: 0.65, riskScore: 70 });
    const b = baseIncident({ id: 'f', behaviorType: 'SUSPICIOUS_REGISTER_ACTIVITY', incidentStartSeconds: 3, incidentEndSeconds: 5, confidence: 0.65, riskScore: 70 });
    const result = evaluateSignalQuality({ incidents: [a, b], policy: DEFAULT_POLICY });
    const correlated = result.incidents.find((i) => i.behaviorType === 'CORRELATED_RISK');
    assert.ok(!correlated);
  });

  it('suppressed incident prevents correlation', () => {
    const a = baseIncident({ id: 'g', behaviorType: 'SUSPICIOUS_REGISTER_ACTIVITY', incidentStartSeconds: 0, incidentEndSeconds: 2, confidence: 0.65, riskScore: 70, evidence: { quality: { suppressed: true, tier: 'REVIEW' } } });
    const b = baseIncident({ id: 'h', behaviorType: 'UNUSUAL_DRAWER_OPEN_PATTERN', incidentStartSeconds: 3, incidentEndSeconds: 5, confidence: 0.65, riskScore: 70 });
    const result = evaluateSignalQuality({ incidents: [a, b], policy: DEFAULT_POLICY });
    const correlated = result.incidents.find((i) => i.behaviorType === 'CORRELATED_RISK');
    assert.ok(!correlated);
  });

  it('suppresses fallback when overlapping higher priority', () => {
    const fallbackInc = baseIncident({ behaviorType: 'SUSPICIOUS_ACTIVITY', incidentStartSeconds: 0, incidentEndSeconds: 5, riskScore: 50, confidence: 0.5 });
    const otherInc = baseIncident({ behaviorType: 'CASH_POCKETING', incidentStartSeconds: 2, incidentEndSeconds: 6 });
    const result = evaluateSignalQuality({ incidents: [fallbackInc, otherInc] });
    const fbQuality = result.incidents.find((i) => i.behaviorType === 'SUSPICIOUS_ACTIVITY').evidence.quality;
    assert.strictEqual(fbQuality.suppressed, true);
    assert.strictEqual(fbQuality.suppressionReason, 'overlaps_higher_priority');
  });

  it('keeps bounds unchanged', () => {
    const inc = baseIncident({ incidentStartSeconds: 1, incidentEndSeconds: 4, behaviorType: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR' });
    const result = evaluateSignalQuality({ incidents: [inc] });
    const out = result.incidents[0];
    assert.strictEqual(out.incidentStartSeconds, 1);
    assert.strictEqual(out.incidentEndSeconds, 4);
  });
});
