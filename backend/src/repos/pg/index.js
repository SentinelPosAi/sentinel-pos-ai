const tenants = require('./tenantsRepo');
const users = require('./usersRepo');
const plans = require('./plansRepo');
const subscriptions = require('./subscriptionsRepo');
const locations = require('./locationsRepo');
const registers = require('./registersRepo');
const cameras = require('./camerasRepo');
const cameraMappings = require('./cameraMappingsRepo');
const posIntegrations = require('./posIntegrationsRepo');
const registerPosMappings = require('./registerPosMappingsRepo');
const posEvents = require('./posEventsRepo');
const suspiciousEvents = require('./suspiciousEventsRepo');
const aiAnalyses = require('./aiAnalysesRepo');
const aiAnalysisItems = require('./aiAnalysisItemsRepo');
const alertRules = require('./alertRulesRepo');
const cashiers = require('./cashiersRepo');
const paymentRecords = require('./paymentRecordsRepo');
const invoices = require('./invoicesRepo');
const toolUsage = require('./toolUsageRepo');
const notificationPreferences = require('./notificationPreferencesRepo');
const notificationLogs = require('./notificationLogsRepo');
const notificationJobs = require('./notificationJobsRepo');
const notificationUsage = require('./notificationUsageRepo');
const digestLogs = require('./digestLogsRepo');
const cameraHeartbeats = require('./cameraHeartbeatsRepo');
const cameraDetections = require('./cameraDetectionsRepo');
const planRequests = require('./planRequestsRepo');

function createPgRepos() {
  return {
    tenants,
    users,
    plans,
    subscriptions,
    locations,
    registers,
    cameras,
    cameraMappings,
    posIntegrations,
    registerPosMappings,
    posEvents,
    suspiciousEvents,
    aiAnalyses,
    aiAnalysisItems,
    alertRules,
    cashiers,
    paymentRecords,
    invoices,
    toolUsage,
    notificationPreferences,
    notificationLogs,
    notificationJobs,
    notificationUsage,
    digestLogs,
    cameraHeartbeats,
    cameraDetections,
    planRequests,
  };
}

module.exports = { createPgRepos };
