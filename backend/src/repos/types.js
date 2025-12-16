// Basic interfaces for data access. Implementations live under json/ and pg/

/**
 * @typedef {{ id: string, name: string, contactEmail?: string, planId?: string, status?: string }} Tenant
 */

/**
 * @typedef {object} TenantRepo
 * @property {(tenant: Tenant) => Promise<Tenant>} create
 * @property {(id: string) => Promise<Tenant|null>} findById
 * @property {() => Promise<Tenant[]>} list
 */

/**
 * @typedef {object} EventsRepo
 * @property {(event: any) => Promise<any>} addPosEvent
 * @property {(event: any) => Promise<any>} addSuspiciousEvent
 * @property {(tenantId: string, filters?: any) => Promise<any[]>} listSuspiciousEvents
 */

/**
 * @typedef {object} AlertRepo
 * @property {(tenantId: string) => Promise<any[]>} listByTenant
 * @property {(rule: any) => Promise<any>} create
 * @property {(id: string, updates: any) => Promise<any>} update
 */

/**
 * @typedef {object} NotificationsRepo
 * @property {(job: any) => Promise<any>} enqueueNotificationJob
 * @property {(limit: number) => Promise<any[]>} getPendingNotificationJobs
 * @property {(id: string, status: string, error?: string) => Promise<void>} updateNotificationJobStatus
 */

module.exports = {};
