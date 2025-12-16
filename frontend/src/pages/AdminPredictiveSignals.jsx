import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Spinner } from '../components/Layout.jsx';

function SignalsList({ title, items = [], emptyLabel }) {
  return (
    <Card title={title}>
      {items.length === 0 && <p className="muted">{emptyLabel || 'None detected.'}</p>}
      <div className="stack">
        {items.map((item, idx) => (
          <div key={idx} className="card" style={{ padding: '0.75rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              {item.type && <Pill tone="contrast">{item.type}</Pill>}
              {item.current !== undefined && item.previous !== undefined && (
                <Pill tone={item.current > (item.previous || 0) ? 'warn' : 'contrast'}>
                  {item.previous ? `${item.current} vs ${item.previous}` : item.current}
                </Pill>
              )}
            </div>
            <p className="muted">{item.message || item.explanation || 'Signal detected'}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function AdminPredictiveSignals() {
  const { auth } = useAuth();
  const [signals, setSignals] = useState(null);
  const [health, setHealth] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const [sig, telemetry] = await Promise.all([
        apiRequest('/api/admin/analytics/predictive-signals', { token: auth.token }),
        apiRequest('/api/admin/analytics/telemetry-health', { token: auth.token }).catch(() => null),
      ]);
      setSignals(sig);
      setHealth(telemetry);
    } catch (err) {
      setError(err?.message || 'Unable to load predictive signals');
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

  return (
    <div className="stack">
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Predictive Signals</h2>
        <Pill tone={telemetryStatus.ok ? 'success' : 'warn'}>{telemetryStatus.status}</Pill>
        {health?.version && <Pill tone="contrast">v{health.version.replace('telemetry-', '')}</Pill>}
      </div>
      {error && <Card><p className="muted" style={{ color: 'var(--warn)' }}>{error}</p></Card>}
      {loading && <Spinner />}
      {signals && (
        <>
          <SignalsList title="Spikes" items={signals.spikes || []} emptyLabel="No spikes detected." />
          <SignalsList title="Droughts" items={signals.droughts || []} emptyLabel="No droughts detected." />
          <SignalsList title="Degradation" items={signals.degradation || []} emptyLabel="No degradation patterns detected." />
          <SignalsList title="Abnormal Patterns" items={signals.abnormalPatterns || []} emptyLabel="No abnormal patterns detected." />
        </>
      )}
    </div>
  );
}
