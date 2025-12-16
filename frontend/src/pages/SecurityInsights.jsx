// Tenant security insights page: gated by plan capabilities before hitting analytics endpoints.
import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, StatGrid, Table, Spinner } from '../components/Layout.jsx';

export default function SecurityInsights() {
  const { auth } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const canViewInsights = auth?.capabilities?.canUseSecurityInsights;

  const load = async () => {
    if (!auth?.token) return;
    if (!canViewInsights) {
      setError('Upgrade your plan to view security insights.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const insights = await apiRequest('/api/tenant/analytics/insights', { token: auth.token });
      setData(insights);
    } catch (err) {
      setError(err?.message || 'Unable to load security insights');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, canViewInsights]);

  const statItems = useMemo(() => {
    if (!data) return [];
    const totalAlerts = data.totalAlerts || 0;
    const totalIncidents = data.totalIncidents || 0;
    const analyzeRate = Math.round((data.analyzeStats?.successRate || 0));
    const tlRate = Math.round((data.twelveLabsStats?.successRate || 0));
    return [
      { label: 'Alerts (recent)', value: totalAlerts },
      { label: 'Incidents (recent)', value: totalIncidents },
      { label: 'Analyze success rate', value: `${analyzeRate}%` },
      { label: '12Labs success rate', value: `${tlRate}%` },
    ];
  }, [data]);

  return (
    <div className="stack">
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Security Insights</h2>
        <Pill tone="contrast">Tenant scoped</Pill>
      </div>
      {!canViewInsights && (
        <Card><p className="muted">This feature is locked on your current plan. Upgrade to unlock tenant security insights.</p></Card>
      )}
      {error && <Card><p className="muted" style={{ color: 'var(--warn)' }}>{error}</p></Card>}
      {error && error.toLowerCase().includes('feature') && (
        <Card><p className="muted">This feature is not available on your current plan. Contact support to upgrade.</p></Card>
      )}
      {loading && <Spinner />}
      {data && (
        <>
          <StatGrid items={statItems} />

          <Card title="Top alert types">
            <Table
              columns={[
                { key: 'severity', label: 'Type' },
                { key: 'count', label: 'Count' },
              ]}
              data={(data.topAlertTypes || []).map((t, idx) => ({ ...t, id: t.severity || idx }))}
            />
            {(data.topAlertTypes || []).length === 0 && <p className="muted">No alert type data.</p>}
          </Card>

          <Card title="Noisy cameras">
            <Table
              columns={[
                { key: 'cameraId', label: 'Camera' },
                { key: 'count', label: 'Incident count' },
              ]}
              data={(data.noisyCameras || []).map((c) => ({ ...c, id: c.cameraId }))}
            />
            {(data.noisyCameras || []).length === 0 && <p className="muted">No noisy cameras detected.</p>}
          </Card>

          <Card title="Analyze stats">
            <p className="muted">Success: {data.analyzeStats?.success || 0} | Failed: {data.analyzeStats?.failed || 0} | Skipped: {data.analyzeStats?.skipped || 0}</p>
          </Card>

          <Card title="12Labs stats">
            <p className="muted">Success: {data.twelveLabsStats?.success || 0} | Failed: {data.twelveLabsStats?.failed || 0} | Skipped: {data.twelveLabsStats?.skipped || 0}</p>
          </Card>
        </>
      )}
    </div>
  );
}
