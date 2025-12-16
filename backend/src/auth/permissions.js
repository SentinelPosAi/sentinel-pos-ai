const ROLE_PERMISSIONS = {
  super_admin: {
    canViewAuditLogs: true,
    canRunCleanup: true,
    canExportData: true,
    canManageBilling: true,
    canManageRules: true,
    canManageCameras: true,
    canRunAnalyze: true,
    canViewIncidents: true,
    canViewTimeline: true,
  },
  tenant_admin: {
    canViewAuditLogs: true,
    canRunCleanup: false,
    canExportData: true,
    canManageBilling: true,
    canManageRules: true,
    canManageCameras: true,
    canRunAnalyze: true,
    canViewIncidents: true,
    canViewTimeline: true,
  },
  tenant_manager: {
    canViewAuditLogs: false,
    canRunCleanup: false,
    canExportData: true,
    canManageBilling: false,
    canManageRules: true,
    canManageCameras: true,
    canRunAnalyze: true,
    canViewIncidents: true,
    canViewTimeline: true,
  },
  tenant_analyst: {
    canViewAuditLogs: false,
    canRunCleanup: false,
    canExportData: false,
    canManageBilling: false,
    canManageRules: false,
    canManageCameras: false,
    canRunAnalyze: true,
    canViewIncidents: true,
    canViewTimeline: true,
  },
  tenant_auditor: {
    canViewAuditLogs: true,
    canRunCleanup: false,
    canExportData: true,
    canManageBilling: false,
    canManageRules: false,
    canManageCameras: false,
    canRunAnalyze: false,
    canViewIncidents: true,
    canViewTimeline: true,
  },
  tenant_staff: {
    canViewAuditLogs: false,
    canRunCleanup: false,
    canExportData: false,
    canManageBilling: false,
    canManageRules: false,
    canManageCameras: false,
    canRunAnalyze: false,
    canViewIncidents: true,
    canViewTimeline: true,
  },
  business_user: {
    canViewAuditLogs: false,
    canRunCleanup: false,
    canExportData: true,
    canManageBilling: true,
    canManageRules: true,
    canManageCameras: true,
    canRunAnalyze: true,
    canViewIncidents: true,
    canViewTimeline: true,
  },
};

function getPermissionsForRole(role) {
  return ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.business_user || {};
}

function hasPermission(role, permission) {
  const perms = getPermissionsForRole(role);
  return Boolean(perms[permission]);
}

module.exports = {
  ROLE_PERMISSIONS,
  getPermissionsForRole,
  hasPermission,
};
