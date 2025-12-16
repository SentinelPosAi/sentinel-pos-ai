// Tenant predictive security signals: only fetch when plan capability is enabled.
import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Spinner } from '../components/Layout.jsx';

function SignalBlock({ title, items, empty }) {
  return (
    <Card title={title}>
      {(!items || !items.length) && <p className="muted">{empty || 'None detected.'}</p>}
      <div className="stack">
        {(items || []).map((s, idx) => (
          <div key={idx} className="card" style={{ padding: '0.75rem' }}>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              {s.type && <Pill tone="contrast">{s.type}</Pill>}
              {s.current !== undefined && s.previous !== undefined && (
                <Pill tone={s.current > (s.previous || 0) ? 'warn' : 'contrast'}>
                  {s.current} vs {s.previous}
                </Pill>
              )}
            </div>
            <p className="muted">{s.message || s.explanation || 'Signal detected'}</p>
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function SecuritySignals() {
  const { auth } = useAuth();
  const [signals, setSignals] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const canViewSignals = auth?.capabilities?.canUseSecuritySignals;

  const load = async () => {
    if (!auth?.token) return;
    if (!canViewSignals) {
      setError('Upgrade your plan to view predictive security signals.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/tenant/analytics/predictive-signals', { token: auth.token });
      setSignals(data);
    } catch (err) {
      setError(err?.message || 'Unable to load security signals');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, canViewSignals]);

  return (
    <div className="stack">
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Security Signals</h2>
        <Pill tone="contrast">Early warnings</Pill>
      </div>
      {!canViewSignals && (
        <Card><p className="muted">Predictive security signals are locked on your current plan.</p></Card>
      )}
      {error && <Card><p className="muted" style={{ color: 'var(--warn)' }}>{error}</p></Card>}
      {error && error.toLowerCase().includes('feature') && (
        <Card><p className="muted">This feature is not available on your current plan. Contact support to upgrade.</p></Card>
      )}
      {loading && <Spinner />}
      {signals && (
        <>
          <SignalBlock title="Spikes" items={signals.spikes} empty="No spikes detected." />
          <SignalBlock title="Droughts" items={signals.droughts} empty="No droughts detected." />
          <SignalBlock title="Degradation" items={signals.degradation} empty="No degradation detected." />
          <SignalBlock title="Abnormal Patterns" items={signals.abnormalPatterns} empty="No abnormal patterns detected." />
        </>
      )}
    </div>
  );
}
