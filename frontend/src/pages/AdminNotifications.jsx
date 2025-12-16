import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table, StatGrid } from '../components/Layout.jsx';
import { useToolUsage } from '../useToolUsage.js';

export default function AdminNotifications() {
  const { auth } = useAuth();
  const [overview, setOverview] = useState(null);
  const [logs, setLogs] = useState([]);
  const [usage, setUsage] = useState([]);
  useToolUsage('admin_notifications');

  const load = async () => {
    const [o, l, u] = await Promise.all([
      apiRequest('/api/admin/notifications/overview', { token: auth.token }),
      apiRequest('/api/admin/notifications/logs', { token: auth.token }),
      apiRequest('/api/admin/notifications/usage', { token: auth.token }),
    ]);
    setOverview(o);
    setLogs(l);
    setUsage(u);
  };

  useEffect(() => {
    if (auth?.token) load();
  }, [auth]);

  const statItems = overview
    ? [
        { label: 'Email ready', value: overview.providersReady?.email ? 'Yes' : 'No', sub: 'Provider status' },
        { label: 'SMS ready', value: overview.providersReady?.sms ? 'Yes' : 'No', sub: 'Provider status' },
        { label: 'WhatsApp alerts ready', value: overview.providersReady?.whatsapp ? 'Yes' : 'No', sub: 'Provider status' },
        { label: 'WhatsApp alert tenants', value: overview.whatsappAlertTenants ?? 0, sub: 'Vision tiers' },
      ]
    : [];

  return (
    <div className="stack">
      <StatGrid items={statItems} />

      <Card title="Channel activity" subtitle="Totals">
        <Table
          columns={[
            { key: 'channel', label: 'Channel' },
            { key: 'count', label: 'Count' },
          ]}
          data={Object.entries(overview?.byChannel || {}).map(([channel, count]) => ({ id: channel, channel, count }))}
        />
        <div className="divider" />
        <p className="eyebrow">By severity</p>
        <Table
          columns={[
            { key: 'severity', label: 'Severity' },
            { key: 'count', label: 'Count' },
          ]}
          data={Object.entries(overview?.bySeverity || {}).map(([severity, count]) => ({ id: severity, severity, count }))}
        />
      </Card>

      <Card title="Recent notifications" subtitle="Last 200">
        <Table
          columns={[
            { key: 'createdAt', label: 'Time' },
            { key: 'tenantId', label: 'Tenant' },
            { key: 'channel', label: 'Channel' },
            { key: 'severity', label: 'Severity' },
            { key: 'subject', label: 'Subject' },
            { key: 'result', label: 'Result' },
          ]}
          data={(logs || []).map((l) => ({
            ...l,
            id: l.id,
            result: <Pill tone={l.result === 'sent' || l.result === 'queued' ? 'contrast' : 'warn'}>{l.result}</Pill>,
          }))}
        />
      </Card>

      <Card title="Per-tenant limits" subtitle="Sent vs allowed">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'sent', label: 'Sent' },
            { key: 'suppressed', label: 'Suppressed' },
            { key: 'failed', label: 'Failed' },
            { key: 'whatsappAllowed', label: 'WhatsApp alerts' },
            { key: 'limit', label: 'Plan limit/day' },
          ]}
          data={(usage || []).map((u) => ({
            ...u,
            id: u.tenantId,
            whatsappAllowed: <Pill tone={u.whatsappAllowed ? 'contrast' : 'warn'}>{u.whatsappAllowed ? 'Yes' : 'No'}</Pill>,
          }))}
        />
        {usage.length === 0 && <p className="muted">No notifications recorded yet.</p>}
      </Card>
    </div>
  );
}
