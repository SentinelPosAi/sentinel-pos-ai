const drawerOpenNoSale = require('./drawerOpenNoSale');
const multipleDrawerOpen = require('./multipleDrawerOpen');
const noSaleCashRemoval = require('./noSaleCashRemoval');
const cashPocketing = require('./cashPocketing');
const unaccountedCashRemoval = require('./unaccountedCashRemoval');
const refundFraud = require('./refundFraud');
const falseRefunds = require('./falseRefunds');
const excessiveRefunds = require('./excessiveRefunds');
const suspiciousRefundPattern = require('./suspiciousRefundPattern');
const voidAfterCustomerLeaves = require('./voidAfterCustomerLeaves');
const underRinging = require('./underRinging');
const sweethearting = require('./sweethearting');
const passAroundScanner = require('./passAroundScanner');
const highValueItemNotScanned = require('./highValueItemNotScanned');
const voidAfterTake = require('./voidAfterTake');
const itemConcealmentEmployee = require('./itemConcealmentEmployee');
const itemConcealmentCustomer = require('./itemConcealmentCustomer');
const suspiciousItemTransferEmployeeToEmployee = require('./suspiciousItemTransferEmployeeToEmployee');
const suspiciousBagExchange = require('./suspiciousBagExchange');
const suspiciousBagSizeNearPos = require('./suspiciousBagSizeNearPos');
const customerReachingIntoDrawer = require('./customerReachingIntoDrawer');
const nonEmployeeBehindCounter = require('./nonEmployeeBehindCounter');
const multiplePeopleBehindCounter = require('./multiplePeopleBehindCounter');
const unattendedRegister = require('./unattendedRegister');
const unauthorizedDeviceUse = require('./unauthorizedDeviceUse');
const obstructedCameraView = require('./obstructedCameraView');
const cameraTampering = require('./cameraTampering');
const loiteringAtPos = require('./loiteringAtPos');
const crowdingAtPos = require('./crowdingAtPos');
const suspiciousEntryExitPattern = require('./suspiciousEntryExitPattern');
const afterHoursActivity = require('./afterHoursActivity');
const suspiciousSelfCheckoutBehavior = require('./suspiciousSelfCheckoutBehavior');
const suspiciousRegisterActivity = require('./suspiciousRegisterActivity');
const unusualDrawerOpenPattern = require('./unusualDrawerOpenPattern');
const suspiciousActivityFallback = require('./suspiciousActivityFallback');

// Batch 1 cash drawer + money theft behaviors.
// Batch 2 refund/void fraud behaviors (POS_RULE + 12LABS + HYBRID).
// Batch 3 under-scanning / sweethearting behaviors (POS_RULE + 12LABS + HYBRID).
// Batch 4 concealment / transfer behaviors (12LABS primary with optional POS hybrid).
// Batch 5 access violations / counter intrusions (12LABS primary with optional POS hints).
// Batch 6 environment / camera integrity / pattern signals (12LABS primary, low risk).
// Batch 7 time-based / self-checkout / catch-all (POS_RULE + 12LABS, fallback last resort).
module.exports = [
  drawerOpenNoSale,
  multipleDrawerOpen,
  noSaleCashRemoval,
  cashPocketing,
  unaccountedCashRemoval,
  refundFraud,
  falseRefunds,
  excessiveRefunds,
  suspiciousRefundPattern,
  voidAfterCustomerLeaves,
  underRinging,
  sweethearting,
  passAroundScanner,
  highValueItemNotScanned,
  voidAfterTake,
  itemConcealmentEmployee,
  itemConcealmentCustomer,
  suspiciousItemTransferEmployeeToEmployee,
  suspiciousBagExchange,
  suspiciousBagSizeNearPos,
  customerReachingIntoDrawer,
  nonEmployeeBehindCounter,
  multiplePeopleBehindCounter,
  unattendedRegister,
  unauthorizedDeviceUse,
  obstructedCameraView,
  cameraTampering,
  loiteringAtPos,
  crowdingAtPos,
  suspiciousEntryExitPattern,
  afterHoursActivity,
  suspiciousSelfCheckoutBehavior,
  suspiciousRegisterActivity,
  unusualDrawerOpenPattern,
  // Keep fallback LAST; runBehaviorDetectors ensures it only fires when nothing else matched.
  suspiciousActivityFallback,
];
