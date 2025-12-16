import { useEffect, useMemo, useState } from 'react';
import { apiRequest, formatCurrency, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';

const formatDate = (value) => {
  if (!value) return '—';
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? String(value) : dt.toLocaleString();
};

const normalizeFeatures = (features) => {
  if (Array.isArray(features)) return features.filter(Boolean);
  if (typeof features === 'string') {
    try {
      const parsed = JSON.parse(features);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch (err) {
      /* ignore parse errors */
    }
    return features.split(',').map((f) => f.trim()).filter(Boolean);
  }
  if (features && typeof features === 'object') {
    return Object.values(features).filter(Boolean);
  }
  return [];
};

const numberOrDash = (value) => (value === 0 || Number.isFinite(value) ? value : '—');

export default function Account() {
  const { auth, setAuth } = useAuth();
  const [profile, setProfile] = useState(null);
  const [billingHistory, setBillingHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!auth?.token) {
      setLoading(false);
      return;
    }
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const [p, historyResp] = await Promise.all([
          apiRequest('/api/account/profile', { token: auth.token }),
          apiRequest('/api/billing/history', { token: auth.token }).catch(() => null),
        ]);
        setProfile(p || {});
        const histArray = Array.isArray(historyResp?.history)
          ? historyResp.history
          : Array.isArray(historyResp)
            ? historyResp
            : Array.isArray(historyResp?.payments)
              ? historyResp.payments
              : [];
        setBillingHistory(histArray);
        if (p?.user?.name) {
          setAuth((prev) => (prev ? { ...prev, user: { ...prev.user, name: p.user.name }, capabilities: p.capabilities || prev.capabilities } : prev));
        }
      } catch (err) {
        setError(getErrorMessage(err, 'Unable to load account details'));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [auth?.token, setAuth]);

  const subscription = profile?.subscription || null;
  const plan = profile?.plan || subscription?.plan || null;
  const features = useMemo(() => normalizeFeatures(plan?.features), [plan?.features]);
  const limits = plan?.limits && typeof plan.limits === 'object' ? plan.limits : null;
  const caps = plan?.capabilities || {};
  const statusPill = subscription?.status
    ? <Pill tone={subscription.status === 'trial' ? 'warn' : 'contrast'}>{subscription.status}</Pill>
    : <Pill>—</Pill>;

  const safeHistory = Array.isArray(billingHistory) ? billingHistory : [];

  return (
    <div className="stack">
      {loading && <p className="muted">Loading account details...</p>}
      {error && <p className="pill pill-warn">{error}</p>}

      <Card title="Account" subtitle="Profile">
        <div className="form-grid">
          <div>
            <p className="eyebrow">User</p>
            <p>{profile?.user?.name || '—'}</p>
            <p className="muted">{profile?.user?.email || '—'}</p>
          </div>
          <div>
            <p className="eyebrow">Tenant</p>
            <p>{profile?.tenant?.name || '—'}</p>
            <p className="muted">Created: {formatDate(profile?.tenant?.createdAt)}</p>
            <p className="muted">Contact: {profile?.tenant?.contactEmail || '—'}</p>
          </div>
        </div>
      </Card>

      <Card title="Subscription" subtitle="Current plan">
        {!subscription ? (
          <p className="muted">No subscription found for this tenant.</p>
        ) : (
          <div className="form-grid">
            <div>
              <p className="eyebrow">Status</p>
              {statusPill}
              <p className="muted">Current period end: {formatDate(subscription?.currentPeriodEnd || subscription?.nextBillingDate)}</p>
            </div>
            <div>
              <p className="eyebrow">Plan</p>
              <p>{plan?.name || '—'}</p>
              <p className="muted">Price: {formatCurrency(plan?.price ?? 0)}</p>
            </div>
            <div>
              <p className="eyebrow">Features</p>
              {features.length === 0 ? (
                <p className="muted">No features listed.</p>
              ) : (
                <div className="badge-row">
                  {features.map((f) => (
                    <Pill key={f}>{f}</Pill>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Card>

      <Card title="Capabilities & Limits" subtitle="Plan allowances">
        {!plan ? (
          <p className="muted">Plan details are unavailable.</p>
        ) : (
          <div className="form-grid">
            <div>
              <p className="eyebrow">Analyze</p>
              <p>{caps.canUseAnalyze ? 'Enabled' : 'Locked'}</p>
            </div>
            <div>
              <p className="eyebrow">TwelveLabs/Vision</p>
              <p>{caps.canUseTwelveLabs ? 'Enabled' : 'Locked'}</p>
            </div>
            <div>
              <p className="eyebrow">Reports</p>
              <p>{caps.canUseReports ? 'Enabled' : 'Locked'}</p>
            </div>
            <div>
              <p className="eyebrow">Knowledge Base</p>
              <p>{caps.canUseKnowledgeBase ? 'Enabled' : 'Locked'}</p>
            </div>
            <div>
              <p className="eyebrow">WhatsApp Alerts</p>
              <p>{caps.canUseWhatsAppAlerts ? 'Enabled' : 'Locked'}</p>
            </div>
            <div>
              <p className="eyebrow">AI Summaries</p>
              <p>{caps.canUseAiSummaries ? 'Enabled' : 'Locked'}</p>
            </div>
            <div>
              <p className="eyebrow">Locations</p>
              <p>{numberOrDash(caps.maxLocations ?? plan.maxLocations)}</p>
            </div>
            <div>
              <p className="eyebrow">Registers per location</p>
              <p>{numberOrDash(caps.maxRegistersPerLocation ?? plan.maxRegistersPerLocation)}</p>
            </div>
            <div>
              <p className="eyebrow">Cameras per location</p>
              <p>{numberOrDash(caps.maxCamerasPerLocation ?? plan.maxCamerasPerLocation)}</p>
            </div>
            <div>
              <p className="eyebrow">Users</p>
              <p>{numberOrDash(caps.maxUsers ?? plan.maxUsers)}</p>
            </div>
            <div>
              <p className="eyebrow">Monthly Analyze Limit</p>
              <p>{numberOrDash(caps.monthlyAnalyzeLimit ?? plan.monthlyAnalyzeLimit)}</p>
            </div>
            <div>
              <p className="eyebrow">Monthly TwelveLabs Minutes</p>
              <p>{numberOrDash(caps.monthlyTwelveLabsMinutes ?? plan.monthlyTwelveLabsMinutes)}</p>
            </div>
          </div>
        )}
      </Card>

      <Card title="Billing history" subtitle="Statements">
        {safeHistory.length === 0 ? (
          <p className="muted">No billing history yet.</p>
        ) : (
          <Table
            columns={[
              { key: 'createdAt', label: 'Date' },
              { key: 'amount', label: 'Amount' },
              { key: 'status', label: 'Status' },
              { key: 'note', label: 'Note' },
            ]}
            data={safeHistory.map((h) => ({
              ...h,
              id: h?.id || h?.createdAt || Math.random().toString(16).slice(2),
              createdAt: formatDate(h?.createdAt || h?.date),
              amount: formatCurrency((h?.amountCents || 0) / 100),
              status: <Pill tone={h?.status === 'paid' ? 'contrast' : 'warn'}>{h?.status || 'pending'}</Pill>,
            }))}
          />
        )}
      </Card>
    </div>
  );
}
