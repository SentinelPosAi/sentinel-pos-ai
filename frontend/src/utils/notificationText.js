// Format notification decisions into operator-friendly text.
// Input: { shouldNotify, urgency, reason, tierUsed }
// Output: { label, detail, tone }
// tone: "good" | "neutral" | "warn"
const REASON_MAP = {
  plan_no_notifications: { label: 'Alerts off', detail: 'Your plan doesn’t include notifications.', tone: 'warn' },
  notifications_not_enabled_on_plan: { label: 'Alerts off', detail: 'Your plan doesn’t include notifications.', tone: 'warn' },
  review_digest_disabled: { label: 'Digest off', detail: 'Review alerts are turned off for this plan.', tone: 'warn' },
  review_notifications_disabled: { label: 'Digest off', detail: 'Review alerts are turned off for this plan.', tone: 'warn' },
  suppressed: { label: 'Suppressed', detail: 'Suppressed due to repetition.', tone: 'warn' },
  muted_by_correlation: { label: 'Muted by correlation', detail: 'Covered by the correlated escalation.', tone: 'neutral' },
  mutedByCorrelation: { label: 'Muted by correlation', detail: 'Covered by the correlated escalation.', tone: 'neutral' },
  noise: { label: 'No alert', detail: 'Noise-level signal (no notifications).', tone: 'neutral' },
  noise_tier: { label: 'No alert', detail: 'Noise-level signal (no notifications).', tone: 'neutral' },
  missing_quality: { label: 'No alert', detail: 'No notification rule matched.', tone: 'neutral' },
  unknown_tier: { label: 'No alert', detail: 'No notification rule matched.', tone: 'neutral' },
};

export function formatNotificationDecision(decision = {}) {
  if (!decision || typeof decision !== 'object') {
    return { label: 'No alert', detail: 'No notification rule matched.', tone: 'neutral' };
  }
  const reasonKey = decision.reason || null;
  if (reasonKey && REASON_MAP[reasonKey]) {
    return REASON_MAP[reasonKey];
  }

  if (decision.shouldNotify && decision.urgency === 'IMMEDIATE') {
    return { label: 'Immediate alert', detail: 'Will notify immediately (if channels are enabled).', tone: 'good' };
  }
  if (decision.shouldNotify && decision.urgency === 'DIGEST') {
    return { label: 'Digest', detail: 'Will appear in your digest (if enabled).', tone: 'neutral' };
  }

  // Default fallback when nothing matches.
  return { label: 'No alert', detail: 'No notification rule matched.', tone: 'neutral' };
}

export default formatNotificationDecision;
