const BASE_RISK = {
  CASH_POCKETING: 92,
  NO_SALE_CASH_REMOVAL: 90,
  UNACCOUNTED_CASH_REMOVAL: 88,
  MULTIPLE_DRAWER_OPEN: 80,
  DRAWER_OPEN_NO_SALE: 70,
  FALSE_REFUNDS: 92,
  REFUND_FRAUD: 90,
  SUSPICIOUS_REFUND_PATTERN: 88,
  VOID_AFTER_CUSTOMER_LEAVES: 90,
  VOID_AFTER_TAKE: 90,
  EXCESSIVE_REFUNDS: 85,
  UNDER_RINGING: 90,
  SWEETHEARTING: 93,
  PASS_AROUND_SCANNER: 92,
  HIGH_VALUE_ITEM_NOT_SCANNED: 80,
  ITEM_CONCEALMENT_EMPLOYEE: 92,
  ITEM_CONCEALMENT_CUSTOMER: 90,
  SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE: 78,
  SUSPICIOUS_BAG_EXCHANGE: 75,
  SUSPICIOUS_BAG_SIZE_NEAR_POS: 60,
  CUSTOMER_REACHING_INTO_DRAWER: 75,
  MULTIPLE_PEOPLE_BEHIND_COUNTER: 70,
  UNAUTHORIZED_DEVICE_USE: 72,
  NON_EMPLOYEE_BEHIND_COUNTER: 60,
  UNATTENDED_REGISTER: 55,
  CAMERA_TAMPERING: 65,
  OBSTRUCTED_CAMERA_VIEW: 60,
  CROWDING_AT_POS: 55,
  LOITERING_AT_POS: 52,
  SUSPICIOUS_ENTRY_EXIT_PATTERN: 58,
  AFTER_HOURS_ACTIVITY: 70,
  SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR: 75,
  SUSPICIOUS_REGISTER_ACTIVITY: 65,
  UNUSUAL_DRAWER_OPEN_PATTERN: 68,
  SUSPICIOUS_ACTIVITY: 50,
};

function clamp(val, min = 1, max = 100) {
  return Math.max(min, Math.min(max, val));
}

function getRiskScoreForBehavior(behaviorType, confidence = null, source = null) {
  const base = BASE_RISK[behaviorType];
  if (!base) return null;
  let score = base;
  if (Number.isFinite(Number(confidence)) && Number(confidence) >= 0.85) {
    score += 5;
  }
  if (Number.isFinite(Number(confidence)) && Number(confidence) < 0.6) {
    score -= 10;
  }
  if (String(source || '').toUpperCase() === 'HYBRID') {
    score += 5;
  }
  return clamp(Math.round(score));
}

module.exports = {
  BASE_RISK,
  getRiskScoreForBehavior,
};
