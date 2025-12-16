import { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatCurrency } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, StatGrid, Table, Spinner } from '../components/Layout.jsx';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';

export default function AdminAnalytics() {
  const { auth } = useAuth();
  const [stats, setStats] = useState(null);
  const [health, setHealth] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [toolUsage, setToolUsage] = useState(null);
  const [subs, setSubs] = useState(null);
  const [top, setTop] = useState(null);
  const [docsUsage, setDocsUsage] = useState(null);
  const [aiUsage, setAiUsage] = useState(null);
  const [locationsAnalytics, setLocationsAnalytics] = useState(null);
  const [aiLogs, setAiLogs] = useState({ total: 0, items: [] });
  const [aiFilters, setAiFilters] = useState({ tenantId: '', tool: '' });
  const [loadingAiLogs, setLoadingAiLogs] = useState(false);
  const [aiPage, setAiPage] = useState(0);
  const aiPageSize = 25;

  const load = async () => {
    const [a, h, r, tu, ss, tt, du, ai, la] = await Promise.all([
      apiRequest('/api/admin/analytics', { token: auth.token }),
      apiRequest('/api/admin/system-health', { token: auth.token }),
      apiRequest('/api/admin/analytics/revenue', { token: auth.token }),
      apiRequest('/api/admin/analytics/tool-usage', { token: auth.token }),
      apiRequest('/api/admin/analytics/subscription-summary', { token: auth.token }),
      apiRequest('/api/admin/analytics/top-tenants', { token: auth.token }),
      apiRequest('/api/admin/analytics/docs-usage', { token: auth.token }),
      apiRequest('/api/admin/analytics/ai-usage', { token: auth.token }),
      apiRequest('/api/admin/analytics/locations', { token: auth.token }),
    ]);
    setStats(a);
    setHealth(h);
    setRevenue(r);
    setToolUsage(tu);
    setSubs(ss);
    setTop(tt);
    setDocsUsage(du);
    setAiUsage(ai);
    setLocationsAnalytics(la);
  };

  useEffect(() => {
    if (auth?.token) load();
  }, [auth]);

  useEffect(() => {
    const loadAi = async () => {
      if (!auth?.token) return;
      setLoadingAiLogs(true);
      try {
        const params = new URLSearchParams();
        params.set('limit', aiPageSize);
        params.set('offset', aiPage * aiPageSize);
        if (aiFilters.tenantId) params.set('tenantId', aiFilters.tenantId);
        if (aiFilters.tool) params.set('tool', aiFilters.tool);
        const resp = await apiRequest(`/api/logs/ai?${params.toString()}`, { token: auth.token });
        setAiLogs(resp || { total: 0, items: [] });
      } catch (err) {
        // silent fail; avoid breaking dashboard
      } finally {
        setLoadingAiLogs(false);
      }
    };
    loadAi();
  }, [auth, aiFilters, aiPage]);

  const statItems = stats
    ? [
        { label: 'Tenants', value: stats.tenants, sub: 'Total' },
        { label: 'Active', value: stats.active, sub: 'Paying' },
        { label: 'Trials', value: stats.trial, sub: 'In onboarding' },
        { label: 'POS events', value: stats.totalEvents, sub: 'Ingested' },
        { label: 'Suspicious', value: stats.totalSuspicious, sub: 'Flagged' },
      ]
    : [];

  const revenueCards = revenue
    ? (() => {
        const mom = revenue.monthOverMonth;
        const momText = mom === null || mom === undefined ? 'n/a' : `${Math.round(mom * 100)}%`;
        return [
          { label: 'Revenue (this month)', value: formatCurrency((revenue.totalRevenueThisMonth || 0) / 100), sub: revenue.currency || 'USD' },
          { label: 'Revenue (last month)', value: formatCurrency((revenue.totalRevenueLastMonth || 0) / 100), sub: revenue.currency || 'USD' },
          { label: 'MoM change', value: momText, sub: 'vs last month' },
          { label: 'Activations (this month)', value: revenue.activationsThisMonth || 0, sub: 'Paid signups' },
          { label: 'Active paid tenants', value: revenue.paidTenants ?? 0, sub: 'Billing' },
          { label: 'Active trials', value: revenue.trialTenants ?? 0, sub: 'Onboarding' },
        ];
      })()
    : [];

  const timelineData = useMemo(() => {
    if (!revenue?.revenueTimeline) return [];
    return Object.entries(revenue.revenueTimeline).map(([day, amount]) => ({ day, amount: amount / 100 }));
  }, [revenue]);

  const planBreakdown = useMemo(() => {
    if (!revenue?.revenueByPlanThisMonth) return [];
    return Object.entries(revenue.revenueByPlanThisMonth).map(([plan, amount]) => ({
      plan,
      amount: amount / 100,
    }));
  }, [revenue]);

  const aiLogRows = useMemo(() => (aiLogs?.items || []).map((l) => ({
    ...l,
    id: l.id,
    success: l.success ? <Pill tone="contrast">Yes</Pill> : <Pill tone="warn">No</Pill>,
    errorCode: l.errorCode || '—',
  })), [aiLogs]);

  return (
    <div className="stack">
      <StatGrid items={statItems} />

      <Card title="Revenue Overview" subtitle="Business health">
        <StatGrid items={revenueCards} />
        <div style={{ height: 240, marginTop: '1rem' }}>
          <ResponsiveContainer>
            <BarChart data={timelineData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
              <XAxis dataKey="day" stroke="#9ca5ba" />
              <YAxis stroke="#9ca5ba" />
              <Tooltip />
              <Bar dataKey="amount" fill="#7cf3c6" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className="divider" />
        <p className="eyebrow">Plan breakdown (this month)</p>
        <Table
          columns={[
            { key: 'plan', label: 'Plan' },
            { key: 'amount', label: 'Revenue' },
          ]}
          data={planBreakdown.map((p) => ({
            ...p,
            key: p.plan,
            amount: formatCurrency(p.amount),
          }))}
        />
      </Card>

      <Card title="Recent Sales Activity" subtitle="Latest payments">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'planName', label: 'Plan' },
            { key: 'amount', label: 'Amount' },
            { key: 'status', label: 'Status' },
            { key: 'createdAt', label: 'Date' },
          ]}
          data={(revenue?.recentPayments || []).map((p) => ({
            ...p,
            amount: formatCurrency((p.amountCents || 0) / 100),
            status: <Pill tone={p.status === 'paid' ? 'contrast' : 'warn'}>{p.status}</Pill>,
          }))}
        />
        {(!revenue?.recentPayments || revenue.recentPayments.length === 0) && <p className="muted">No payments yet.</p>}
      </Card>

      <Card title="Tool Usage" subtitle="Feature adoption">
        <Table
          columns={[
            { key: 'label', label: 'Feature' },
            { key: 'tenantCount', label: 'Tenants' },
            { key: 'percentOfActive', label: '% Active tenants' },
            { key: 'totalCount', label: 'Usage count' },
          ]}
          data={(toolUsage?.tools || []).map((t) => ({
            ...t,
            key: t.toolKey,
            percentOfActive: `${t.percentOfActive}%`,
          }))}
        />
        {(!toolUsage?.tools || toolUsage.tools.length === 0) && <p className="muted">Usage will appear as tenants adopt features.</p>}
      </Card>

      <Card title="Trials vs Paid" subtitle="Conversion snapshot">
        <div className="form-grid">
          <div>
            <p className="eyebrow">Active trials</p>
            <p>{subs?.statusCounts?.trial || 0}</p>
          </div>
          <div>
            <p className="eyebrow">Active paid</p>
            <p>{subs?.statusCounts?.active || 0}</p>
          </div>
          <div>
            <p className="eyebrow">Conversion this month</p>
            <p>{subs ? `${subs.conversionRate}%` : '—'}</p>
          </div>
        </div>
        <p className="muted" style={{ marginTop: '0.5rem' }}>
          Trials started this month: {subs?.trialsStartedThisMonth || 0} · Converted: {subs?.conversionsThisMonth || 0}
        </p>
      </Card>

      <Card title="Top Tenants" subtitle="Revenue & activity">
        <p className="eyebrow">By revenue</p>
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'planName', label: 'Plan' },
            { key: 'amount', label: 'Amount' },
          ]}
          data={(top?.byRevenue || []).map((t) => ({
            ...t,
            id: t.tenantId,
            amount: formatCurrency((t.amountCents || 0) / 100),
          }))}
        />
        <div className="divider" />
        <p className="eyebrow">By activity (POS events this month)</p>
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'planName', label: 'Plan' },
            { key: 'eventCount', label: 'Events' },
          ]}
          data={(top?.byActivity || []).map((t) => ({ ...t, id: t.tenantId }))}
        />
      </Card>

      <Card title="Docs usage" subtitle="Self-serve help">
        <Table
          columns={[
            { key: 'toolKey', label: 'Doc' },
            { key: 'count', label: 'Views' },
          ]}
          data={(docsUsage?.perDoc || []).map((d) => ({ ...d, id: d.toolKey }))}
        />
        <div className="divider" />
        <p className="eyebrow">Tenants relying on docs</p>
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'count', label: 'Views' },
          ]}
          data={(docsUsage?.topTenants || []).map((t) => ({ ...t, id: t.tenantId }))}
        />
      </Card>

      <Card title="AI usage" subtitle="Feature adoption">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'clipAnnotations', label: 'Clip annotations' },
            { key: 'summaries', label: 'Summaries' },
          ]}
          data={(aiUsage?.tenants || []).map((t) => ({ ...t, id: t.tenantId }))}
        />
      </Card>

      <Card title="AI logs" subtitle="Recent AI requests">
        <div className="form-grid" style={{ marginBottom: '0.5rem' }}>
          <input
            placeholder="Filter tenantId"
            value={aiFilters.tenantId}
            onChange={(e) => setAiFilters((f) => ({ ...f, tenantId: e.target.value }))}
          />
          <input
            placeholder="Filter tool (e.g., protocols)"
            value={aiFilters.tool}
            onChange={(e) => setAiFilters((f) => ({ ...f, tool: e.target.value }))}
          />
        </div>
        {loadingAiLogs && <Spinner />}
        <Table
          columns={[
            { key: 'createdAt', label: 'Time' },
            { key: 'tenantId', label: 'Tenant' },
            { key: 'tool', label: 'Tool' },
            { key: 'success', label: 'OK' },
            { key: 'latencyMs', label: 'Latency (ms)' },
            { key: 'errorCode', label: 'Error' },
          ]}
          data={aiLogRows}
        />
        {!loadingAiLogs && !aiLogRows.length && <p className="muted">No AI logs yet.</p>}
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.75rem' }}>
          <button className="btn btn-secondary" onClick={() => setAiPage((p) => Math.max(0, p - 1))} disabled={aiPage === 0}>Prev</button>
          <span className="muted">Page {aiPage + 1} / {Math.max(1, Math.ceil((aiLogs.total || 0) / aiPageSize))}</span>
          <button className="btn btn-secondary" onClick={() => setAiPage((p) => ((p + 1) * aiPageSize < (aiLogs.total || 0) ? p + 1 : p))} disabled={(aiPage + 1) * aiPageSize >= (aiLogs.total || 0)}>Next</button>
        </div>
      </Card>

      <Card title="Multi-location overview" subtitle="Top suspicious rates">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'locationName', label: 'Location' },
            { key: 'suspiciousRate', label: 'Suspicious rate' },
            { key: 'eventCount', label: 'Events' },
          ]}
          data={(locationsAnalytics?.topLocations || []).map((l) => ({
            ...l,
            id: l.locationId,
            suspiciousRate: `${l.suspiciousRate}%`,
          }))}
        />
        {(!locationsAnalytics?.topLocations || locationsAnalytics.topLocations.length === 0) && <p className="muted">No location analytics yet.</p>}
      </Card>

      <Card title="Feature usage (legacy summary)" subtitle="Platform">
        <p>Alerts configured: {stats?.featureUsage?.alerts}</p>
        <p>Locations tracked: {stats?.featureUsage?.locations}</p>
        <p>Registers onboarded: {stats?.featureUsage?.registers}</p>
      </Card>

      <Card title="System health" subtitle="Heartbeat">
        <p>Status: <Pill tone={health?.status === 'ok' ? 'contrast' : 'warn'}>{health?.status}</Pill></p>
        <p>Last event received: {health?.lastEventReceivedAt || '—'}</p>
        <p className="muted">Issues: {(health?.issues || []).join(', ') || 'None'}</p>
      </Card>
    </div>
  );
}
