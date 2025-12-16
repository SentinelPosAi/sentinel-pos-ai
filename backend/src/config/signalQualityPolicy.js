const DEFAULT_POLICY = {
  thresholds: {
    noiseMax: 59,
    reviewMax: 79,
  },
  planOverrides: {
    STARTER: { noiseMax: 69, reviewMax: 89 },
    PRO: { noiseMax: 64, reviewMax: 84 },
    ENTERPRISE: { noiseMax: 59, reviewMax: 79 },
  },
  alwaysNoise: new Set([
    'SUSPICIOUS_ACTIVITY',
    'LOITERING_AT_POS',
    'CROWDING_AT_POS',
    'SUSPICIOUS_BAG_SIZE_NEAR_POS',
  ]),
  minReview: new Set([
    'UNUSUAL_DRAWER_OPEN_PATTERN',
    'SUSPICIOUS_REGISTER_ACTIVITY',
    'MULTIPLE_PEOPLE_BEHIND_COUNTER',
  ]),
  criticalIfConfidenceGte: {
    CASH_POCKETING: 0.75,
    REFUND_FRAUD: 0.7,
    FALSE_REFUNDS: 0.7,
    SWEETHEARTING: 0.7,
    UNACCOUNTED_CASH_REMOVAL: 0.7,
  },
  dedupe: {
    windowSeconds: 600,
    decayPerRepeat: 0.12,
    minConfidenceFloor: 0.45,
  },
  fallback: {
    suppressIfAnyOtherIncidentOverlaps: true,
    suppressIfTierWouldBeNoise: true,
  },
  correlation: {
    windowSeconds: 600,
    minIncidents: 2,
    eligibleTiers: ['NOISE', 'REVIEW'],
    escalateTo: 'CRITICAL',
    requireDifferentBehaviorTypes: true,
    behaviorWeights: {
      LOITERING_AT_POS: 0.5,
      MULTIPLE_PEOPLE_BEHIND_COUNTER: 0.7,
      UNUSUAL_DRAWER_OPEN_PATTERN: 0.9,
      SUSPICIOUS_REGISTER_ACTIVITY: 0.8,
      CROWDING_AT_POS: 0.5,
    },
  },
};

module.exports = {
  DEFAULT_POLICY,
};
