import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table, Spinner, StatGrid } from '../components/Layout.jsx';

export default function AdminInsights() {
  const { auth } = useAuth();
  const [data, setData] = useState(null);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const [insights, telemetry] = await Promise.all([
        apiRequest('/api/admin/analytics/insights', { token: auth.token }),
        apiRequest('/api/admin/analytics/telemetry-health', { token: auth.token }).catch(() => null),
      ]);
      setData(insights);
      setHealth(telemetry);
    } catch (err) {
      setError(err?.message || 'Unable to load insights');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token]);

  const telemetryStatus = useMemo(() => {
    if (!health?.subsystems) return { status: 'unknown', ok: false };
    const subs = Object.values(health.subsystems || {});
    const degraded = subs.some((s) => s.status !== 'ok');
    return { status: degraded ? 'Telemetry degraded' : 'Telemetry OK', ok: !degraded };
  }, [health]);

  const analyzeRate = useMemo(() => {
    if (!data?.analyzeStats) return 0;
    const total = data.analyzeStats.total || 1;
    return Math.round(((data.analyzeStats.success || 0) / total) * 100);
  }, [data]);

  const tlRate = useMemo(() => {
    if (!data?.twelveLabsStats) return 0;
    const total = data.twelveLabsStats.total || 1;
    return Math.round(((data.twelveLabsStats.success || 0) / total) * 100);
  }, [data]);

  const statItems = useMemo(() => {
    if (!data) return [];
    return [
      { label: 'Total alerts (top tenant sample)', value: data.topTenants?.reduce((sum, t) => sum + (t.alerts || 0), 0) || 0 },
      { label: 'Analyze success rate', value: `${analyzeRate}%` },
      { label: '12Labs success rate', value: `${tlRate}%` },
      { label: 'Correlations', value: data.correlations?.length || 0 },
    ];
  }, [data, analyzeRate, tlRate]);

  return (
    <div className="stack">
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Insights</h2>
        <Pill tone={telemetryStatus.ok ? 'success' : 'warn'}>{telemetryStatus.status}</Pill>
        {health?.version && <Pill tone="contrast">v{health.version.replace('telemetry-', '')}</Pill>}
      </div>
      {error && <Card><p className="muted" style={{ color: 'var(--warn)' }}>{error}</p></Card>}
      {loading && <Spinner />}
      {data && (
        <>
          <StatGrid items={statItems} />

          <Card title="Top tenants (alerts)" subtitle="Last 7 days">
            <Table
              columns={[
                { key: 'tenantName', label: 'Tenant' },
                { key: 'alerts', label: 'Alerts' },
              ]}
              data={(data.topTenants || []).map((t) => ({ ...t, id: t.tenantId }))}
            />
            {(data.topTenants || []).length === 0 && <p className="muted">No tenant data available.</p>}
          </Card>

          <Card title="Top alert types" subtitle="Severity distribution">
            <Table
              columns={[
                { key: 'severity', label: 'Type' },
                { key: 'count', label: 'Count' },
              ]}
              data={(data.topAlertTypes || []).map((t, idx) => ({ ...t, id: t.severity || idx }))}
            />
            {(data.topAlertTypes || []).length === 0 && <p className="muted">No alert type data.</p>}
          </Card>

          <Card title="Noisy cameras" subtitle="Highest incident frequency">
            <Table
              columns={[
                { key: 'cameraId', label: 'Camera' },
                { key: 'count', label: 'Incident count' },
              ]}
              data={(data.noisyCameras || []).map((c) => ({ ...c, id: c.cameraId }))}
            />
            {(data.noisyCameras || []).length === 0 && <p className="muted">No noisy cameras detected.</p>}
          </Card>

          <Card title="Correlations" subtitle="Recent patterns">
            {(data.correlations || []).length === 0 && <p className="muted">No significant correlations detected in the selected period.</p>}
            <div className="stack">
              {(data.correlations || []).map((c, idx) => (
                <div key={idx} className="card" style={{ padding: '0.75rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <Pill tone="contrast">{c.type}</Pill>
                    {c.score !== undefined && <Pill tone={c.score > 0.6 ? 'warn' : 'contrast'}>Score: {Math.round(c.score * 100) / 100}</Pill>}
                  </div>
                  <p className="muted">{c.explanation}</p>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
