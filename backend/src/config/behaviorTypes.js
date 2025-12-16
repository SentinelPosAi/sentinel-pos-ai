const RISK_CATEGORIES = ['HIGH', 'MEDIUM', 'LOW'];

const BEHAVIOR_CONFIG = {
  CASH_POCKETING: { label: 'Cash pocketing (no customer)', riskCategory: 'HIGH' },
  NO_SALE_CASH_REMOVAL: { label: 'No-sale cash removal', riskCategory: 'HIGH' },
  REFUND_FRAUD: { label: 'Refund with no customer/items', riskCategory: 'HIGH' },
  UNDER_RINGING: { label: 'Under-ringing / missed scans', riskCategory: 'HIGH' },
  ITEM_CONCEALMENT_EMPLOYEE: { label: 'Employee conceals items', riskCategory: 'HIGH' },
  ITEM_CONCEALMENT_CUSTOMER: { label: 'Customer conceals items', riskCategory: 'HIGH' },
  PASS_AROUND_SCANNER: { label: 'Pass around scanner', riskCategory: 'HIGH' },
  SWEETHEARTING: { label: 'Sweethearting / freebies', riskCategory: 'HIGH' },
  VOID_AFTER_TAKE: { label: 'Void after items handed off', riskCategory: 'HIGH' },
  MULTIPLE_DRAWER_OPEN: { label: 'Repeated drawer opens (no sale)', riskCategory: 'HIGH' },
  ABANDONED_DRAWER_OPEN: { label: 'Drawer left open unattended', riskCategory: 'MEDIUM' },
  BACKROOM_ITEMS_MOVEMENT: { label: 'High-value items to backroom/exit', riskCategory: 'MEDIUM' },
  SUSPICIOUS_BAG_EXCHANGE: { label: 'Suspicious bag exchange', riskCategory: 'MEDIUM' },
  MULTIPLE_PEOPLE_BEHIND_COUNTER: { label: 'Extra people behind counter', riskCategory: 'MEDIUM' },
  UNAUTHORIZED_DEVICE_USE: { label: 'Unauthorized device filming POS', riskCategory: 'MEDIUM' },
  SUSPICIOUS_REGISTER_ACTIVITY: { label: 'Suspicious register activity', riskCategory: 'MEDIUM' },
  SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE: { label: 'Item passed employee to employee', riskCategory: 'MEDIUM' },
  CUSTOMER_REACHING_INTO_DRAWER: { label: 'Customer reaches into drawer', riskCategory: 'MEDIUM' },
  HIGH_VALUE_ITEM_NOT_SCANNED: { label: 'High-value item not scanned', riskCategory: 'MEDIUM' },
  SUSPICIOUS_HAND_SIGNALING: { label: 'Suspicious hand signaling', riskCategory: 'MEDIUM' },
  LOITERING_AT_POS: { label: 'Loitering at POS', riskCategory: 'LOW' },
  CROWDING_AT_POS: { label: 'Crowding at POS', riskCategory: 'LOW' },
  OBSTRUCTED_CAMERA_VIEW: { label: 'Camera view obstructed', riskCategory: 'LOW' },
  CAMERA_TAMPERING: { label: 'Camera tampering', riskCategory: 'LOW' },
  UNATTENDED_REGISTER: { label: 'Unattended register with customers', riskCategory: 'LOW' },
  SUSPICIOUS_ENTRY_EXIT_PATTERN: { label: 'Suspicious entry/exit pattern', riskCategory: 'LOW' },
  AFTER_HOURS_ACTIVITY: { label: 'After-hours POS activity', riskCategory: 'LOW' },
  SUSPICIOUS_BAG_SIZE_NEAR_POS: { label: 'Oversized bag near POS', riskCategory: 'LOW' },
  SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR: { label: 'Suspicious self-checkout behavior', riskCategory: 'LOW' },
  NON_EMPLOYEE_BEHIND_COUNTER: { label: 'Non-employee behind counter', riskCategory: 'LOW' },

  // POS-driven and legacy behaviors (kept for compatibility and rule-based detections)
  DRAWER_OPEN_NO_SALE: { label: 'Drawer opened with no sale', riskCategory: 'MEDIUM' },
  EXCESSIVE_REFUNDS: { label: 'Excessive refunds', riskCategory: 'HIGH' },
  FALSE_REFUNDS: { label: 'False or fake refunds', riskCategory: 'HIGH' },
  VOID_AFTER_CUSTOMER_LEAVES: { label: 'Void after customer leaves', riskCategory: 'HIGH' },
  MANUAL_PRICE_OVERRIDE_ABUSE: { label: 'Manual price override abuse', riskCategory: 'MEDIUM' },
  SUSPICIOUS_REFUND_PATTERN: { label: 'Suspicious refund pattern', riskCategory: 'HIGH' },
  UNUSUAL_DRAWER_OPEN_PATTERN: { label: 'Unusual drawer open pattern', riskCategory: 'MEDIUM' },
  UNACCOUNTED_CASH_REMOVAL: { label: 'Unaccounted cash removal', riskCategory: 'HIGH' },
  MISSING_RECEIPT: { label: 'Missing receipt while drawer open', riskCategory: 'LOW' },
  SUSPICIOUS_ACTIVITY: { label: 'Suspicious activity', riskCategory: 'MEDIUM' },
};

const BEHAVIOR_RISK_MAP = Object.fromEntries(Object.entries(BEHAVIOR_CONFIG).map(([key, value]) => [key, value.riskCategory]));
const BEHAVIOR_LABELS = Object.fromEntries(Object.entries(BEHAVIOR_CONFIG).map(([key, value]) => [key, value.label]));

function getBehaviorTypes() {
  return Object.keys(BEHAVIOR_CONFIG);
}

function normalizeRiskCategory(value, fallback = 'LOW') {
  if (!value) return fallback;
  const upper = String(value).toUpperCase();
  return RISK_CATEGORIES.includes(upper) ? upper : fallback;
}

function behaviorLabelFor(behaviorType) {
  return BEHAVIOR_LABELS[behaviorType] || behaviorType || 'Behavior';
}

module.exports = {
  RISK_CATEGORIES,
  BEHAVIOR_CONFIG,
  BEHAVIOR_RISK_MAP,
  BEHAVIOR_LABELS,
  getBehaviorTypes,
  normalizeRiskCategory,
  behaviorLabelFor,
};
