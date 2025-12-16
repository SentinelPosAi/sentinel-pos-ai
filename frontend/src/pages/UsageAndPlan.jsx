// Usage & plan overview now shows billing mode/status and offers manual or Stripe upgrade entry points.
import { useEffect, useState, useMemo } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Spinner, StatGrid, Pill } from '../components/Layout.jsx';

function Progress({ label, used, limit }) {
  if (!limit || limit <= 0) {
    return (
      <div>
        <p className="muted">{label}: {used} (no limit)</p>
      </div>
    );
  }
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div>
      <p className="muted">{label}: {used}/{limit}</p>
      <div style={{ background: 'rgba(255,255,255,0.1)', borderRadius: 6, overflow: 'hidden', height: 8 }}>
        <div style={{ width: `${pct}%`, background: 'var(--accent)', height: 8 }} />
      </div>
    </div>
  );
}

export default function UsageAndPlan() {
  const { auth } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [stripeLoading, setStripeLoading] = useState(false);

  const load = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/tenant/usage-and-plan', { token: auth.token });
      setData(res);
    } catch (err) {
      setError(err?.message || 'Unable to load usage & plan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token]);

  const startStripeUpgrade = async () => {
    if (!data?.stripeReady) return;
    setStripeLoading(true);
    setError('');
    try {
      const planId = data?.planId || 'plan-pro';
      const resp = await apiRequest('/api/billing/stripe/create-checkout-session', {
        method: 'POST',
        token: auth.token,
        body: { planId },
      });
      if (resp?.url) {
        window.location.href = resp.url;
      }
    } catch (err) {
      setError(err?.message || 'Unable to start Stripe checkout');
    } finally {
      setStripeLoading(false);
    }
  };

  const statItems = useMemo(() => {
    if (!data) return [];
    return [
      { label: 'Plan', value: data.planName || data.planId || 'Unknown' },
      { label: 'Analyze runs (this month)', value: data.currentUsage?.analyzeRunsThisMonth ?? 0 },
      { label: '12Labs queries (this month)', value: data.currentUsage?.twelveLabsQueriesThisMonth ?? 0 },
      { label: 'Alerts (this month)', value: data.currentUsage?.alertsThisMonth ?? 0 },
    ];
  }, [data]);

  return (
    <div className="stack">
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Usage & Plan</h2>
        {data?.planName && <Pill tone="contrast">{data.planName}</Pill>}
        {data?.billingMode && <Pill tone="contrast">{data.billingMode === 'stripe' ? 'Stripe Subscription' : 'Manual (Pilot)'}</Pill>}
        {data?.billingMode === 'stripe' && data?.billingStatus && (
          <Pill tone={['active', 'trialing', 'trial', 'grace'].includes(String(data.billingStatus).toLowerCase()) ? 'contrast' : 'warn'}>
            Billing: {data.billingStatus}
          </Pill>
        )}
      </div>
      {error && <Card><p className="muted" style={{ color: 'var(--warn)' }}>{error}</p></Card>}
      {loading && <Spinner />}
      {data && (
        <>
          <StatGrid items={statItems} />
          <Card title="Billing">
            <p className="muted">
              Mode: {data.billingMode === 'stripe' ? 'Stripe Subscription' : 'Manual (pilot)'}
              {data.billingMode === 'stripe' && data.billingStatus ? ` | Status: ${data.billingStatus}` : ''}
            </p>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button className="btn btn-secondary" onClick={() => window.location.href = '/app/billing'}>
                Request upgrade (manual)
              </button>
              {data.stripeReady && (
                <button className="btn" onClick={startStripeUpgrade} disabled={stripeLoading}>
                  {stripeLoading ? 'Redirecting…' : 'Upgrade via Stripe'}
                </button>
              )}
            </div>
            {data.billingMode === 'stripe' && !['active', 'trialing', 'trial', 'grace'].includes(String(data.billingStatus || '').toLowerCase()) && (
              <p className="muted" style={{ color: 'var(--warn)', marginTop: '0.5rem' }}>
                Your subscription is {data.billingStatus || 'inactive'}. Update payment in Stripe to restore access.
              </p>
            )}
          </Card>
          <Card title="Feature access">
            <p className="muted">
              Security Insights: {data.features?.securityInsights ? 'Enabled' : 'Not available on current plan'}
              {' | '}
              Security Signals: {data.features?.securitySignals ? 'Enabled' : 'Not available on current plan'}
              {' | '}
              Notifications: {data.features?.notifications ? 'Enabled' : 'Not available on current plan'}
            </p>
          </Card>
          <Card title="Usage">
            <div className="stack">
              <Progress label="Analyze runs" used={data.currentUsage?.analyzeRunsThisMonth || 0} limit={data.limits?.analyzeRunsPerMonth} />
              <Progress label="12Labs queries" used={data.currentUsage?.twelveLabsQueriesThisMonth || 0} limit={data.limits?.twelveLabsQueriesPerMonth} />
              <Progress label="Alerts" used={data.currentUsage?.alertsThisMonth || 0} limit={data.limits?.alertsPerMonth} />
            </div>
            <p className="muted" style={{ marginTop: '0.5rem' }}>Need more? Contact support to upgrade.</p>
          </Card>
        </>
      )}
    </div>
  );
}
