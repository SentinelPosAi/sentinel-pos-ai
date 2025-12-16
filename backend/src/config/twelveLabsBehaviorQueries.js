// 12Labs behavior catalog aligned to loss-prevention use cases
const TWELVE_LABS_BEHAVIOR_QUERIES = [
  {
    behaviorKey: 'CASH_POCKETING',
    risk: 'HIGH',
    queryText:
      'employee takes cash from the register or counter and puts it into their pocket or clothing instead of back into the drawer or safe, no customer receiving cash',
    maxSegments: 3,
  },
  {
    behaviorKey: 'NO_SALE_CASH_REMOVAL',
    risk: 'HIGH',
    queryText:
      'cash is removed from the register or cash drawer when there is no customer paying and no items being scanned, drawer opened without sale',
    maxSegments: 3,
  },
  {
    behaviorKey: 'REFUND_FRAUD',
    risk: 'HIGH',
    queryText:
      'refund or return is processed with no customer present or no items on the counter, cashier handles cash or till without a shopper',
    maxSegments: 3,
  },
  {
    behaviorKey: 'UNDER_RINGING',
    risk: 'HIGH',
    queryText:
      'multiple items are passed but only one is scanned, or items go past the scanner without the typical scanning motion or beep',
    maxSegments: 3,
  },
  {
    behaviorKey: 'ITEM_CONCEALMENT_EMPLOYEE',
    risk: 'HIGH',
    queryText:
      'employee hides merchandise in pockets, under clothing, or under the counter instead of scanning or bagging for the customer',
    maxSegments: 3,
  },
  {
    behaviorKey: 'ITEM_CONCEALMENT_CUSTOMER',
    risk: 'HIGH',
    queryText:
      'customer hides merchandise in a bag or clothing without paying or scanning, near the point of sale area',
    maxSegments: 3,
  },
  {
    behaviorKey: 'PASS_AROUND_SCANNER',
    risk: 'HIGH',
    queryText:
      'items are passed around or over the scanner without a scan motion or beep, appearing to bypass the register',
    maxSegments: 3,
  },
  {
    behaviorKey: 'SWEETHEARTING',
    risk: 'HIGH',
    queryText:
      'employee gives items for free or heavy discount to a friend or familiar customer without scanning or collecting payment',
    maxSegments: 3,
  },
  {
    behaviorKey: 'VOID_AFTER_TAKE',
    risk: 'HIGH',
    queryText:
      'items are handed to the customer and then a void or discount happens on the register immediately after',
    maxSegments: 3,
  },
  {
    behaviorKey: 'MULTIPLE_DRAWER_OPEN',
    risk: 'HIGH',
    queryText:
      'cash drawer is opened repeatedly in a short time window without visible customers completing transactions',
    maxSegments: 3,
  },
  {
    behaviorKey: 'ABANDONED_DRAWER_OPEN',
    risk: 'MEDIUM',
    queryText:
      'cash drawer is left open while no one is actively handling cash, register unattended or idle',
    maxSegments: 2,
  },
  {
    behaviorKey: 'BACKROOM_ITEMS_MOVEMENT',
    risk: 'MEDIUM',
    queryText:
      'employee carries high-value items away from the POS area toward a backroom or exit instead of to customers',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_BAG_EXCHANGE',
    risk: 'MEDIUM',
    queryText:
      'covert bag handoff or exchange between employees or customers near the register, not a normal shopping bag',
    maxSegments: 2,
  },
  {
    behaviorKey: 'MULTIPLE_PEOPLE_BEHIND_COUNTER',
    risk: 'MEDIUM',
    queryText:
      'unauthorized person or too many people behind the counter or inside the employee-only POS area',
    maxSegments: 2,
  },
  {
    behaviorKey: 'UNAUTHORIZED_DEVICE_USE',
    risk: 'MEDIUM',
    queryText:
      'someone uses a phone, tablet, or camera aimed at the register screen or PIN pad in a suspicious way',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_REGISTER_ACTIVITY',
    risk: 'MEDIUM',
    queryText:
      'cashier typing excessively or rechecking the screen with drawer activity while no customers are present',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_ITEM_TRANSFER_EMPLOYEE_TO_EMPLOYEE',
    risk: 'MEDIUM',
    queryText:
      'items passed between employees around the POS with no obvious reason such as stocking or customer service',
    maxSegments: 2,
  },
  {
    behaviorKey: 'CUSTOMER_REACHING_INTO_DRAWER',
    risk: 'MEDIUM',
    queryText:
      'non-employee or customer reaches into the cash drawer or till area, hand inside register',
    maxSegments: 2,
  },
  {
    behaviorKey: 'HIGH_VALUE_ITEM_NOT_SCANNED',
    risk: 'MEDIUM',
    queryText:
      'high-value item is bagged or handed to customer without scanning or payment at the register',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_HAND_SIGNALING',
    risk: 'MEDIUM',
    queryText:
      'repeated hand signals or gestures between employees around POS when a customer arrives or leaves',
    maxSegments: 2,
  },
  {
    behaviorKey: 'LOITERING_AT_POS',
    risk: 'LOW',
    queryText:
      'person lingering near the POS area for an unusually long time without transacting',
    maxSegments: 2,
  },
  {
    behaviorKey: 'CROWDING_AT_POS',
    risk: 'LOW',
    queryText:
      'too many people clustered tightly around the register area, blocking normal view of transactions',
    maxSegments: 2,
  },
  {
    behaviorKey: 'OBSTRUCTED_CAMERA_VIEW',
    risk: 'LOW',
    queryText:
      'camera view blocked by hands, objects, or body intentionally covering the lens near the POS',
    maxSegments: 2,
  },
  {
    behaviorKey: 'CAMERA_TAMPERING',
    risk: 'LOW',
    queryText:
      'someone touches, turns, or covers the CCTV camera around the register',
    maxSegments: 2,
  },
  {
    behaviorKey: 'UNATTENDED_REGISTER',
    risk: 'LOW',
    queryText:
      'register is left unattended while customers are standing in front of it',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_ENTRY_EXIT_PATTERN',
    risk: 'LOW',
    queryText:
      'person repeatedly enters and exits near the POS without making purchases, pacing behavior',
    maxSegments: 2,
  },
  {
    behaviorKey: 'AFTER_HOURS_ACTIVITY',
    risk: 'LOW',
    queryText:
      'activity at the POS during apparent closed hours such as low lighting, gate down, or no other shoppers',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_BAG_SIZE_NEAR_POS',
    risk: 'LOW',
    queryText:
      'oversized bag or backpack brought very close to merchandise or POS and the person leaves quickly',
    maxSegments: 2,
  },
  {
    behaviorKey: 'SUSPICIOUS_SELF_CHECKOUT_BEHAVIOR',
    risk: 'LOW',
    queryText:
      'self-checkout: items placed directly in bag or basket without scanning at the kiosk',
    maxSegments: 2,
  },
  {
    behaviorKey: 'NON_EMPLOYEE_BEHIND_COUNTER',
    risk: 'LOW',
    queryText:
      'customer or unknown person stands behind the counter in the employee-only area where they should not be',
    maxSegments: 2,
  },
];

module.exports = { TWELVE_LABS_BEHAVIOR_QUERIES };
