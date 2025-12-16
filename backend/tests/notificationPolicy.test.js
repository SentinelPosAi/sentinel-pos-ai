const { describe, it } = require('node:test');
const assert = require('assert');
const { decideNotification } = require('../src/services/notificationPolicy');

const planWithNotifications = { capabilities: { canUseTenantNotifications: true, canUseReviewNotifications: true } };
const planWithoutReview = { capabilities: { canUseTenantNotifications: true, canUseReviewNotifications: false } };
const planNoNotifications = { capabilities: { canUseTenantNotifications: false } };

describe('notificationPolicy.decideNotification', () => {
  it('never notifies for noise', () => {
    const res = decideNotification({ incident: { evidence: { quality: { tier: 'NOISE' } } }, plan: planWithNotifications });
    assert.strictEqual(res.shouldNotify, false);
    assert.strictEqual(res.urgency, 'NONE');
  });

  it('review tier requires review capability', () => {
    const res1 = decideNotification({ incident: { evidence: { quality: { tier: 'REVIEW' } } }, plan: planWithNotifications });
    assert.strictEqual(res1.shouldNotify, true);
    assert.strictEqual(res1.urgency, 'DIGEST');

    const res2 = decideNotification({ incident: { evidence: { quality: { tier: 'REVIEW' } } }, plan: planWithoutReview });
    assert.strictEqual(res2.shouldNotify, false);
  });

  it('critical tier notifies only when notifications enabled', () => {
    const res1 = decideNotification({ incident: { evidence: { quality: { tier: 'CRITICAL' } } }, plan: planWithNotifications });
    assert.strictEqual(res1.shouldNotify, true);
    assert.strictEqual(res1.urgency, 'IMMEDIATE');

    const res2 = decideNotification({ incident: { evidence: { quality: { tier: 'CRITICAL' } } }, plan: planNoNotifications });
    assert.strictEqual(res2.shouldNotify, false);
  });

  it('correlated synthetic notifies when notifications enabled', () => {
    const res = decideNotification({ incident: { behaviorType: 'CORRELATED_RISK', evidence: { quality: { tier: 'CRITICAL', correlated: true } } }, plan: planWithNotifications });
    assert.strictEqual(res.shouldNotify, true);
    assert.strictEqual(res.isCorrelatedSynthetic, true);
  });

  it('suppressed or muted incidents never notify', () => {
    const res1 = decideNotification({ incident: { evidence: { quality: { tier: 'CRITICAL', suppressed: true } } }, plan: planWithNotifications });
    assert.strictEqual(res1.shouldNotify, false);

    const res2 = decideNotification({ incident: { evidence: { quality: { tier: 'CRITICAL', mutedByCorrelation: true } } }, plan: planWithNotifications });
    assert.strictEqual(res2.shouldNotify, false);
  });
});
