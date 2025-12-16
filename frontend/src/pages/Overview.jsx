import { useEffect, useState } from 'react';
import { apiRequest, formatCurrency } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, StatGrid, Table } from '../components/Layout.jsx';

export default function Overview() {
  const { auth } = useAuth();
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!auth?.token) return;
    apiRequest('/api/tenant/overview', { token: auth.token })
      .then(setOverview)
      .catch(() => setError('Could not load overview'));
  }, [auth]);

  const stats = overview
    ? [
        { label: 'Total sales', value: formatCurrency(overview.summary.totalSales), sub: 'Placeholder sales feed' },
        { label: 'POS events', value: overview.summary.totalEvents, sub: 'From all registers' },
        { label: 'Suspicious flagged', value: overview.summary.suspiciousEvents, sub: 'AI review queue' },
        { label: 'Active registers', value: overview.summary.registers, sub: `${overview.summary.locations} locations` },
      ]
    : [];

  return (
    <div className="stack">
      {error && <p className="pill pill-critical">{error}</p>}
      <StatGrid items={stats} />

      <div className="form-grid">
        <Card title={overview?.tenant?.name || 'Tenant'} subtitle="Account">
          <p>Status: <Pill tone={overview?.subscription?.status === 'trial' ? 'warn' : 'contrast'}>{overview?.subscription?.status || overview?.tenant?.status}</Pill></p>
          <p className="muted">Plan: {overview?.plan?.name || overview?.subscription?.planId || overview?.tenant?.planId || 'Unknown'}</p>
          <p className="muted">Capabilities: {(overview?.capabilities ? Object.keys(overview.capabilities).filter((k) => overview.capabilities[k] === true) : []).join(', ') || 'None listed'}</p>
          <p className="muted">Last updated: {overview?.tenant?.updatedAt}</p>
        </Card>
        <Card title="Integration health" subtitle="Ingress">
          <p>Latest suspicious events feed:</p>
          <p className="muted">Connect your agent to POST `/api/pos-events` and `/api/suspicious-events` using the register API key.</p>
          <div className="badge-row" style={{ marginTop: '0.5rem' }}>
            <Pill>POS ingest</Pill>
            <Pill>Camera webhook</Pill>
            <Pill>Alerts</Pill>
          </div>
        </Card>
      </div>

      <Card title="Latest suspicious events" subtitle="Review queue">
        <Table
          columns={[
            { key: 'type', label: 'Type' },
            { key: 'timestamp', label: 'Timestamp' },
            { key: 'confidenceScore', label: 'Confidence' },
            { key: 'status', label: 'Status' },
          ]}
          data={(overview?.summary?.latestSuspicious || []).map((e) => ({
            ...e,
            confidenceScore: `${Math.round(e.confidenceScore * 100)}%`,
            status: <Pill tone="warn">{e.status}</Pill>,
          }))}
        />
      </Card>
    </div>
  );
}
