// Tenant security overview dashboard: KPIs + latest high-risk incidents.
import { useEffect, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, ErrorBanner, Pill, Spinner, StatGrid, Table } from '../components/Layout.jsx';
import IncidentDetailPanel from '../components/IncidentDetailPanel.jsx';

export default function SecurityOverview() {
  const { auth } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedIncidentId, setSelectedIncidentId] = useState('');
  const canView = Boolean(auth?.token);

  const load = async () => {
    if (!auth?.token || !canView) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/tenant/security-overview', { token: auth.token });
      setData(res);
    } catch (err) {
      if (err?.status === 403) {
        setError('Security overview is locked on your plan.');
      } else {
        setError(getErrorMessage(err, 'Unable to load security overview'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, canView]);

  const statItems = data ? [
    { label: 'Incidents (24h)', value: data.incidentsLast24h ?? 0 },
    { label: 'Incidents (7d)', value: data.incidentsLast7d ?? 0 },
    { label: 'High risk (7d)', value: data.highRiskLast7d ?? 0 },
    { label: 'Resolved rate (30d)', value: `${data.resolvedRateLast30d ?? 0}%` },
  ] : [];

  return (
    <div className="stack">
      <Card title="Security Overview" subtitle="Incidents and risk at a glance">
        {error && <ErrorBanner message={error} />}
        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Spinner />
            <p className="muted">Loading overview…</p>
          </div>
        )}
        {data && (
          <>
            <StatGrid items={statItems} />
            <Card title="Incidents by status">
              <div className="badge-row" style={{ gap: '0.5rem', flexWrap: 'wrap' }}>
                {Object.entries(data.incidentsByStatus || {}).map(([status, count]) => (
                  <Pill key={status} tone="contrast">{status}: {count}</Pill>
                ))}
                {!Object.keys(data.incidentsByStatus || {}).length && <p className="muted">No incident status data.</p>}
              </div>
            </Card>
            <Card title="Top cameras">
              <Table
                columns={[
                  { key: 'cameraName', label: 'Camera' },
                  { key: 'incidentCount', label: 'Incidents' },
                ]}
                data={(data.topCameras || []).map((c) => ({ ...c, id: c.cameraId }))}
              />
              {(data.topCameras || []).length === 0 && <p className="muted">No camera data.</p>}
            </Card>
            <Card title="Latest high-risk incidents">
              <Table
                columns={[
                  { key: 'summary', label: 'Summary' },
                  { key: 'riskLevel', label: 'Risk' },
                  { key: 'occurredAt', label: 'Occurred' },
                  { key: 'actions', label: 'Actions' },
                ]}
                data={(data.latestHighRisk || []).map((i) => ({
                  ...i,
                  id: i.id,
                  occurredAt: i.occurredAt ? new Date(i.occurredAt).toLocaleString() : '',
                  actions: (
                    <button className="btn btn-secondary" onClick={() => setSelectedIncidentId(i.id)}>
                      Review
                    </button>
                  ),
                }))}
              />
              {(data.latestHighRisk || []).length === 0 && <p className="muted">No recent high-risk incidents.</p>}
            </Card>
          </>
        )}
      </Card>
      {selectedIncidentId && (
        <IncidentDetailPanel
          incidentId={selectedIncidentId}
          onClose={() => setSelectedIncidentId('')}
          onStatusChange={() => load()}
        />
      )}
    </div>
  );
}
