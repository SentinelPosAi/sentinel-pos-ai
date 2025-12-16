import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from './auth.jsx';
import { AppShell } from './components/Layout.jsx';
import UpgradeModal from './components/UpgradeModal.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Overview from './pages/Overview.jsx';
import Onboarding from './pages/Onboarding.jsx';
import Locations from './pages/Locations.jsx';
import Live from './pages/Live.jsx';
import Suspicious from './pages/Suspicious.jsx';
import Alerts from './pages/Alerts.jsx';
import Reports from './pages/Reports.jsx';
import LocationReports from './pages/LocationReports.jsx';
import Integration from './pages/Integration.jsx';
import PosCameraSync from './pages/PosCameraSync.jsx';
import Billing from './pages/Billing.jsx';
import Account from './pages/Account.jsx';
import Clips from './pages/Clips.jsx';
import NotificationSettings from './pages/NotificationSettings.jsx';
import Docs from './pages/Docs.jsx';
import SmartSummaries from './pages/SmartSummaries.jsx';
import WhatsAppPage from './pages/WhatsApp.jsx';
import KnowledgeBase from './pages/KnowledgeBase.jsx';
import SecurityInsights from './pages/SecurityInsights.jsx';
import SecuritySignals from './pages/SecuritySignals.jsx';
import SecurityNotifications from './pages/SecurityNotifications.jsx';
import SecurityOverview from './pages/SecurityOverview.jsx';
import Timeline from './pages/Timeline.jsx';
import CameraHistory from './pages/CameraHistory.jsx';
import UsageAndPlan from './pages/UsageAndPlan.jsx';
import AdminProtocols from './pages/AdminProtocols.jsx';
import AdminTenants from './pages/AdminTenants.jsx';
import AdminTenantDetail from './pages/AdminTenantDetail.jsx';
import AdminPlans from './pages/AdminPlans.jsx';
import AdminAnalytics from './pages/AdminAnalytics.jsx';
import AdminPerformance from './pages/AdminPerformance.jsx';
import AdminNotifications from './pages/AdminNotifications.jsx';
import AdminAuditLogs from './pages/AdminAuditLogs.jsx';
import SuperAdminAnalyzeDiagnostics from './pages/SuperAdminAnalyzeDiagnostics.jsx';
import AdminInsights from './pages/AdminInsights.jsx';
import AdminPredictiveSignals from './pages/AdminPredictiveSignals.jsx';
import MarketingPricing from './pages/MarketingPricing.jsx';
import MarketingDemo from './pages/MarketingDemo.jsx';
import MarketingDocs from './pages/MarketingDocs.jsx';
import IncidentLibrary from './pages/IncidentLibrary.jsx';

function RequireAuth() {
  const { auth } = useAuth();
  const location = useLocation();
  if (!auth) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }
  return <Outlet />;
}

function RequireAdmin() {
  const { auth } = useAuth();
  const isAdmin = auth?.user && (auth.user.role === 'super_admin' || auth.user.isSuperAdmin);
  if (!auth) return <Navigate to="/login" replace />;
  if (!isAdmin) return <Navigate to="/app" replace />;
  return <Outlet />;
}

function BusinessLayout() {
  const { auth, logout, refresh } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const capabilities = auth?.capabilities || {};
  const [upgradeFeature, setUpgradeFeature] = useState(null);
  useEffect(() => {
    if (auth && !auth.tenant) {
      refresh();
    }
  }, [auth, refresh]);

  const nav = [
    { label: 'Overview', to: '/app' },
    { label: 'Onboarding', to: '/app/onboarding' },
    { label: 'Locations', to: '/app/locations' },
    { label: 'POS & Camera Sync', to: '/app/sync' },
    { label: 'Live Feed', to: '/app/live' },
    { label: 'Suspicious', to: '/app/suspicious' },
    { label: 'Clips', to: '/app/clips' },
    { label: 'Incidents', to: '/app/incidents' },
    { label: 'Timeline', to: '/app/timeline' },
    { label: 'Alerts', to: '/app/alerts' },
    ...(capabilities.canUseSecurityInsights ? [{ label: 'Security Overview', to: '/app/security-overview' }] : []),
    ...(capabilities.canUseSecurityInsights ? [{ label: 'Security Insights', to: '/app/security-insights' }] : []),
    ...(capabilities.canUseSecuritySignals ? [{ label: 'Security Signals', to: '/app/security-signals' }] : []),
    ...(capabilities.canUseTenantNotifications ? [{ label: 'Security Notifications', to: '/app/security-notifications' }] : []),
    { label: 'Notifications', to: '/app/notifications' },
    {
      label: 'WhatsApp Alerts',
      to: '/app/whatsapp',
      locked: !capabilities.canUseWhatsAppAlerts,
      onClick: () => setUpgradeFeature('whatsapp-alerts'),
    },
    {
      label: 'Security Protocols',
      to: '/app/knowledge',
      locked: !capabilities.canUseKnowledgeBase,
      onClick: () => setUpgradeFeature('knowledge-base-ai'),
    },
    {
      label: 'Reports',
      to: '/app/reports',
      locked: !capabilities.canUseReports,
      onClick: () => setUpgradeFeature('reports'),
    },
    {
      label: 'Location Reports',
      to: '/app/reports/locations',
      locked: !capabilities.canUseReports,
      onClick: () => setUpgradeFeature('reports'),
    },
    {
      label: 'AI Summaries',
      to: '/app/ai/summaries',
      locked: !capabilities.canUseAiSummaries,
      onClick: () => setUpgradeFeature('ai-summaries'),
    },
    { label: 'Integration', to: '/app/integration' },
    { label: 'Billing', to: '/app/billing' },
    { label: 'Account', to: '/app/account' },
    { label: 'Usage & Plan', to: '/app/usage' },
    { label: 'Help & Docs', to: '/app/docs' },
  ];
  const title = nav.find((n) => n.to === location.pathname)?.label || 'Workspace';
  return (
    <>
      <AppShell
        nav={nav}
        user={{ ...auth?.user, tenant: auth?.tenant }}
        title={title}
        onLogout={() => {
          logout();
          navigate('/login');
        }}
      >
        <Outlet />
      </AppShell>
      {upgradeFeature ? (
        <UpgradeModal
          featureKey={upgradeFeature}
          planId={capabilities.planId}
          onClose={() => setUpgradeFeature(null)}
        />
      ) : null}
    </>
  );
}

function AdminLayout() {
  const { auth, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const nav = [
    { label: 'Tenants', to: '/admin' },
    { label: 'Plans', to: '/admin/plans' },
    { label: 'Analytics', to: '/admin/analytics' },
    { label: 'Analyze Diagnostics', to: '/admin/analyze-diagnostics' },
    { label: 'Performance', to: '/admin/performance' },
    { label: 'Insights', to: '/admin/insights' },
    { label: 'Predictive Signals', to: '/admin/predictive-signals' },
    { label: 'Notifications', to: '/admin/notifications' },
    { label: 'Audit Logs', to: '/admin/audit-logs' },
    { label: 'Protocols', to: '/admin/protocols' },
  ];
  const title = nav.find((n) => n.to === location.pathname)?.label || 'Super Admin';
  return (
    <AppShell
      nav={nav}
      user={auth?.user}
      title={title}
      onLogout={() => {
        logout();
        navigate('/login');
      }}
    >
      <Outlet />
    </AppShell>
  );
}

function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/pricing" element={<MarketingPricing />} />
      <Route path="/demo" element={<MarketingDemo />} />
      <Route path="/docs" element={<MarketingDocs />} />
      <Route path="/login" element={<Login />} />
      <Route path="/signup" element={<Signup />} />

      <Route element={<RequireAuth />}>
        <Route path="/app" element={<BusinessLayout />}>
          <Route index element={<Overview />} />
          <Route path="onboarding" element={<Onboarding />} />
          <Route path="locations" element={<Locations />} />
          <Route path="sync" element={<PosCameraSync />} />
          <Route path="live" element={<Live />} />
          <Route path="suspicious" element={<Suspicious />} />
          <Route path="clips" element={<Clips />} />
          <Route path="incidents" element={<IncidentLibrary />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="timeline" element={<Timeline />} />
          <Route path="camera-history/:cameraId" element={<CameraHistory />} />
          <Route path="security-overview" element={<SecurityOverview />} />
          <Route path="security-insights" element={<SecurityInsights />} />
          <Route path="security-signals" element={<SecuritySignals />} />
          <Route path="security-notifications" element={<SecurityNotifications />} />
          <Route path="notifications" element={<NotificationSettings />} />
          <Route path="usage" element={<UsageAndPlan />} />
          <Route path="whatsapp" element={<WhatsAppPage />} />
          <Route path="knowledge" element={<KnowledgeBase />} />
          <Route path="reports" element={<Reports />} />
          <Route path="reports/locations" element={<LocationReports />} />
          <Route path="ai/summaries" element={<SmartSummaries />} />
          <Route path="integration" element={<Integration />} />
          <Route path="billing" element={<Billing />} />
          <Route path="account" element={<Account />} />
          <Route path="docs" element={<Docs />} />
        </Route>
      </Route>

      <Route element={<RequireAdmin />}>
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<AdminTenants />} />
          <Route path="plans" element={<AdminPlans />} />
          <Route path="analytics" element={<AdminAnalytics />} />
          <Route path="analyze-diagnostics" element={<SuperAdminAnalyzeDiagnostics />} />
          <Route path="performance" element={<AdminPerformance />} />
          <Route path="insights" element={<AdminInsights />} />
          <Route path="predictive-signals" element={<AdminPredictiveSignals />} />
          <Route path="notifications" element={<AdminNotifications />} />
          <Route path="audit-logs" element={<AdminAuditLogs />} />
          <Route path="protocols" element={<AdminProtocols />} />
          <Route path="tenants/:id" element={<AdminTenantDetail />} />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
