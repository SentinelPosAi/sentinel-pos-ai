export const RISK_LEVELS = [
  { value: 'HIGH', label: 'High', tone: 'critical' },
  { value: 'MEDIUM', label: 'Medium', tone: 'warn' },
  { value: 'LOW', label: 'Low', tone: 'contrast' },
];

export const BEHAVIOR_CATALOG = {
  CASH_POCKETING: { label: 'Cash pocketing (no customer)', defaultRisk: 'HIGH' },
  NO_SALE_CASH_REMOVAL: { label: 'No-sale cash removal', defaultRisk: 'HIGH' },
  REFUND_FRAUD: { label: 'Refund with no customer/items', defaultRisk: 'HIGH' },
  UNDER_RINGING: { label: 'Under-ringing / missed scans', defaultRisk: 'HIGH' },
  ITEM_CONCEALMENT_EMPLOYEE: { label: 'Employee conceals items', defaultRisk: 'HIGH' },
  ITEM_CONCEALMENT_CUSTOMER: { label: 'Customer conceals items', defaultRisk: 'HIGH' },
  PASS_AROUND_SCANNER: { label: 'Pass around scanner', defaultRisk: 'HIGH' },
  SWEETHEARTING: { label: 'Sweethearting / freebies', defaultRisk: 'HIGH' },
  VOID_AFTER_TAKE: { label: 'Void after items handed off', defaultRisk: 'HIGH' },
  MULTIPLE_DRAWER_OPEN: { label: 'Repeated drawer opens (no sale)', defaultRisk: 'HIGH' },
  ABANDONED_DRAWER_OPEN: { label: 'Drawer left open unattended', defaultRisk: 'MEDIUM' },
  BACKROOM_ITEMS_MOVEMENT: { label: 'High-value items to backroom/exit', defaultRisk: 'MEDIUM' },
  SUSPICIOUS_BAG_EXCHANGE: { label: 'Suspicious bag exchange', defaultRisk: 'MEDIUM' },
  MULTIPLE_PEOPLE_BEHIND_COUNTER: { label: 'Extra people behind counter', defaultRisk: 'MEDIUM' },
  UNAUTHORIZED_DEVICE_USE: { label: 'Unauthorized device filming POS', defaultRisk: 'MEDIUM' },
  SUSPICIOUS_REGISTER_ACTIVITY: { label: 'Suspicious register activity', defaultRisk: 'MEDIUM' },
  SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE: { label: 'Item passed employee to employee', defaultRisk: 'MEDIUM' },
  CUSTOMER_REACHING_INTO_DRAWER: { label: 'Customer reaches into drawer', defaultRisk: 'MEDIUM' },
  HIGH_VALUE_ITEM_NOT_SCANNED: { label: 'High-value item not scanned', defaultRisk: 'MEDIUM' },
  SUSPICIOUS_HAND_SIGNALING: { label: 'Suspicious hand signaling', defaultRisk: 'MEDIUM' },
  LOITERING_AT_POS: { label: 'Loitering at POS', defaultRisk: 'LOW' },
  CROWDING_AT_POS: { label: 'Crowding at POS', defaultRisk: 'LOW' },
  OBSTRUCTED_CAMERA_VIEW: { label: 'Camera view obstructed', defaultRisk: 'LOW' },
  CAMERA_TAMPERING: { label: 'Camera tampering', defaultRisk: 'LOW' },
  UNATTENDED_REGISTER: { label: 'Unattended register with customers', defaultRisk: 'LOW' },
  SUSPICIOUS_ENTRY_EXIT_PATTERN: { label: 'Suspicious entry/exit pattern', defaultRisk: 'LOW' },
  AFTER_HOURS_ACTIVITY: { label: 'After-hours POS activity', defaultRisk: 'LOW' },
  SUSPICIOUS_BAG_SIZE_NEAR_POS: { label: 'Oversized bag near POS', defaultRisk: 'LOW' },
  SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR: { label: 'Suspicious self-checkout behavior', defaultRisk: 'LOW' },
  NON_EMPLOYEE_BEHIND_COUNTER: { label: 'Non-employee behind counter', defaultRisk: 'LOW' },

  // POS + legacy behaviors (kept for compatibility)
  DRAWER_OPEN_NO_SALE: { label: 'Drawer opened with no sale', defaultRisk: 'MEDIUM' },
  EXCESSIVE_REFUNDS: { label: 'Excessive refunds', defaultRisk: 'HIGH' },
  FALSE_REFUNDS: { label: 'False or fake refunds', defaultRisk: 'HIGH' },
  VOID_AFTER_CUSTOMER_LEAVES: { label: 'Void after customer leaves', defaultRisk: 'HIGH' },
  MANUAL_PRICE_OVERRIDE_ABUSE: { label: 'Manual price override abuse', defaultRisk: 'MEDIUM' },
  SUSPICIOUS_REFUND_PATTERN: { label: 'Suspicious refund pattern', defaultRisk: 'HIGH' },
  UNUSUAL_DRAWER_OPEN_PATTERN: { label: 'Unusual drawer open pattern', defaultRisk: 'MEDIUM' },
  UNACCOUNTED_CASH_REMOVAL: { label: 'Unaccounted cash removal', defaultRisk: 'HIGH' },
  MISSING_RECEIPT: { label: 'Missing receipt while drawer open', defaultRisk: 'LOW' },
  SUSPICIOUS_ACTIVITY: { label: 'Suspicious activity', defaultRisk: 'MEDIUM' },
};

export const behaviorOptions = Object.entries(BEHAVIOR_CATALOG).map(([value, meta]) => ({
  value,
  label: meta.label,
  defaultRisk: meta.defaultRisk,
}));

export function behaviorLabel(behaviorType) {
  return BEHAVIOR_CATALOG[behaviorType]?.label || behaviorType || 'Behavior';
}

export function riskTone(riskCategory) {
  const match = RISK_LEVELS.find((r) => r.value === String(riskCategory || '').toUpperCase());
  return match?.tone || 'contrast';
}
