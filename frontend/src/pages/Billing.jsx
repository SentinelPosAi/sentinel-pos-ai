import React, { useEffect, useState } from 'react';
import { apiRequest, formatCurrency, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';

class BillingBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // eslint-disable-next-line no-console
    console.error('[Billing] render error', error, info);
  }

  render() {
    const { error } = this.state;
    const { children } = this.props;
    if (error) {
      return (
        <Card title="Billing unavailable" subtitle="Safety fallback">
          <p className="muted">We hit a hiccup rendering billing. Try refreshing. If this persists, please contact support.</p>
          <p className="muted">{error?.message}</p>
        </Card>
      );
    }
    return children;
  }
}

const UNKNOWN = 'N/A';

const formatDate = (value) => {
  if (!value) return UNKNOWN;
  const dt = new Date(value);
  return Number.isNaN(dt.getTime()) ? String(value) : dt.toLocaleString();
};

const normalizeFeatures = (features) => {
  const normalizeList = (list) => list.map((f) => (typeof f === 'string' ? f : String(f || ''))).map((f) => f.trim()).filter(Boolean);
  if (Array.isArray(features)) return normalizeList(features);
  if (typeof features === 'string') {
    try {
      const parsed = JSON.parse(features);
      if (Array.isArray(parsed)) return normalizeList(parsed);
    } catch (err) {
      /* ignore */
    }
    return normalizeList(features.split(','));
  }
  if (features && typeof features === 'object') {
    return normalizeList(Object.values(features));
  }
  return [];
};

const normalizeCollection = (value, altKey = '') => {
  if (Array.isArray(value)) return value.filter(Boolean);
  if (altKey && Array.isArray(value?.[altKey])) return value[altKey].filter(Boolean);
  return [];
};

const resolvePlanPrice = (plan) => {
  if (!plan) return null;
  const numericPrice = Number(plan.price);
  if (Number.isFinite(numericPrice)) return numericPrice;
  const cents = Number(plan.priceCents);
  if (Number.isFinite(cents)) return cents / 100;
  return null;
};

function BillingContent() {
  const { auth } = useAuth();
  const [profile, setProfile] = useState(null);
  const [billing, setBilling] = useState({});
  const [plans, setPlans] = useState([]);
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState('');
  const [payments, setPayments] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [planRequests, setPlanRequests] = useState([]);
  const [receipt, setReceipt] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const formatFeature = (feature) => {
    const safe = typeof feature === 'string' ? feature : String(feature || '');
    if (!safe) return '';
    return safe === 'whatsapp-alerts' ? 'WhatsApp alerts (internal only)' : safe.replace(/-/g, ' ');
  };

  useEffect(() => {
    if (!auth?.token) {
      setLoading(false);
      return;
    }
    const load = async () => {
      setError('');
      setLoading(true);
      try {
        const [profileRes, billingRes, plansRes, requestsRes, paymentsRes, invoicesRes] = await Promise.allSettled([
          apiRequest('/api/account/profile', { token: auth.token }),
          apiRequest('/api/billing', { token: auth.token }),
          apiRequest('/api/billing/plans', { token: auth.token }),
          apiRequest('/api/billing/plan-requests', { token: auth.token }),
          apiRequest('/api/billing/payments', { token: auth.token }),
          apiRequest('/api/billing/invoices', { token: auth.token }),
        ]);
        setProfile(profileRes.status === 'fulfilled' ? profileRes.value || {} : {});
        setBilling(billingRes.status === 'fulfilled' && billingRes.value && typeof billingRes.value === 'object' ? billingRes.value : {});
        setPlans(plansRes.status === 'fulfilled' && Array.isArray(plansRes.value) ? plansRes.value : []);
        setPlanRequests(requestsRes.status === 'fulfilled' && Array.isArray(requestsRes.value) ? requestsRes.value : []);
        const paymentsValue = paymentsRes.status === 'fulfilled' ? paymentsRes.value : [];
        setPayments(normalizeCollection(paymentsValue, 'payments'));
        const invoicesValue = invoicesRes.status === 'fulfilled' ? invoicesRes.value : [];
        setInvoices(normalizeCollection(invoicesValue, 'invoices'));
        const failures = [profileRes, billingRes, plansRes, requestsRes, paymentsRes, invoicesRes].filter((r) => r.status === 'rejected');
        if (failures.length) {
          setError(getErrorMessage(failures[0].reason, 'Some billing data could not be loaded.'));
        }
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [auth?.token]);

  const refreshProfile = async () => {
    if (!auth?.token) return null;
    try {
      const nextProfile = await apiRequest('/api/account/profile', { token: auth.token });
      setProfile(nextProfile || {});
      return nextProfile;
    } catch (err) {
      setError((prev) => prev || getErrorMessage(err, 'Unable to refresh profile.'));
      return null;
    }
  };

  const choosePlan = async (planId, planName, planPrice) => {
    if (!auth?.token) return;
    const confirmed = window.confirm(`Confirm plan request for ${planName} at ${planPrice !== null ? formatCurrency(planPrice) : 'this'} per month? We will contact you to finalize activation.`);
    if (!confirmed) return;
    setSubmitting(planId);
    setMessage('');
    try {
      const resp = await apiRequest('/api/billing/plan-requests', {
        method: 'POST',
        token: auth.token,
        body: { requestedPlanId: planId },
      });
      setPlanRequests((prev) => [...prev.filter((r) => r.status === 'PENDING' && r.id !== resp.id), resp]);
      setMessage(`Your request to upgrade to ${planName} has been sent. We'll contact you to finalize activation.`);
    } catch (err) {
      setMessage(getErrorMessage(err, 'Unable to submit plan request right now.'));
    } finally {
      setSubmitting('');
    }
  };

  const subscription = profile?.subscription || billing?.subscription || null;
  const plan = profile?.plan || billing?.plan || subscription?.plan || null;
  const capabilities = plan?.capabilities || profile?.capabilities || billing?.capabilities || {};
  const planFeatures = normalizeFeatures(plan?.features);
  const featureList = (planFeatures.length ? planFeatures : normalizeFeatures(capabilities.features)).map(formatFeature).filter(Boolean);
  const safePlans = Array.isArray(plans) ? plans.filter(Boolean) : [];
  const subscriptionStatus = subscription?.status || 'trial';
  const billingMethod = subscription?.billingMethod || billing?.subscription?.billingMethod || 'manual';
  const trialEnd = subscription?.trialEndDate || subscription?.currentPeriodEnd || null;
  const nextBillingDate = subscription?.nextBillingDate || subscription?.currentPeriodEnd || null;
  const planPrice = resolvePlanPrice(plan);
  const currentPlanId = plan?.id || subscription?.planId || profile?.tenant?.planId || '';
  const stripeReady = Boolean(billing?.stripeReady);
  const paymentRows = (payments || []).filter(Boolean).map((p) => ({
    ...p,
    id: p.id || p.createdAt || Math.random().toString(16).slice(2),
    createdAt: formatDate(p.createdAt || p.date),
    amountCents: formatCurrency((p.amountCents || 0) / 100),
    status: <Pill tone={p.status === 'paid' ? 'contrast' : 'warn'}>{p.status || 'unknown'}</Pill>,
    actions: <button className="btn btn-secondary" onClick={() => setReceipt(p)}>View</button>,
  }));
  const invoiceRows = (invoices || []).filter(Boolean).map((inv) => ({
    ...inv,
    id: inv.id || inv.createdAt || Math.random().toString(16).slice(2),
    createdAt: formatDate(inv.createdAt || inv.date),
    totalCents: formatCurrency((inv.totalCents || 0) / 100),
    status: <Pill tone={inv.status === 'paid' ? 'contrast' : 'warn'}>{inv.status || 'unknown'}</Pill>,
  }));

  if (!auth?.token) {
    return (
      <Card title="Billing" subtitle="Loading account">
        <p className="muted">Preparing your account...</p>
      </Card>
    );
  }

  return (
    <div className="stack">
      {error && <Pill tone="warn">{error}</Pill>}
      {message && <Pill tone="contrast">{message}</Pill>}
      {loading && <p className="muted">Loading billing data...</p>}

      <Card title="Current plan" subtitle="Subscription">
        {!plan ? (
          <p className="muted">Plan details are not available yet. Try refreshing or contact support.</p>
        ) : (
          <div className="stack">
            <div className="form-grid">
              <div>
                <p className="eyebrow">Plan</p>
                <p>{plan?.name || capabilities.planName || 'Unknown plan'}</p>
                <p className="muted">Price: {planPrice !== null ? `${formatCurrency(planPrice)}/month` : 'Not provided'}</p>
              </div>
              <div>
                <p className="eyebrow">Status</p>
                <Pill tone={subscriptionStatus === 'active' ? 'contrast' : 'warn'}>{subscriptionStatus}</Pill>
                <p className="muted">Billing method: {billingMethod || UNKNOWN}</p>
              </div>
              <div>
                <p className="eyebrow">Period</p>
                <p className="muted">Trial ends: {formatDate(trialEnd)}</p>
                <p className="muted">Next billing: {formatDate(nextBillingDate)}</p>
              </div>
            </div>
          </div>
        )}
      </Card>

      <Card title="Billing status" subtitle="Stripe-ready">
        <div className="form-grid">
          <div>
            <p className="eyebrow">Stripe</p>
            <p>{stripeReady ? 'Ready' : 'Not connected'}</p>
          </div>
          <div>
            <p className="eyebrow">Capability plan</p>
            <p className="muted">{capabilities.planName || plan?.name || 'Unknown'}</p>
          </div>
          <div>
            <p className="eyebrow">Subscription ID</p>
            <p className="muted">{subscription?.id || UNKNOWN}</p>
          </div>
        </div>
      </Card>

      <Card title="Available plans" subtitle="Managed by Super Admin">
        <div className="plan-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
          {safePlans.map((planOption) => {
            const isCurrent = planOption.id === currentPlanId;
            const pending = planRequests.find((r) => r.requestedPlanId === planOption.id && r.status === 'PENDING');
            const price = resolvePlanPrice(planOption);
            return (
              <div
                key={planOption.id}
                className={`card ${isCurrent ? 'active' : ''}`}
                style={{ border: isCurrent ? '1px solid #7cf3c6' : '1px solid rgba(255,255,255,0.1)' }}
              >
                <p className="eyebrow">{planOption.name}</p>
                <h3>{formatCurrency(price || 0)}/mo</h3>
                <p className="muted">Includes: {normalizeFeatures(planOption.features).map(formatFeature).join(', ') || 'No features listed'}</p>
                {isCurrent && <Pill tone="contrast">Current plan</Pill>}
                {!isCurrent && pending && <Pill tone="warn">Pending approval</Pill>}
                {!isCurrent && !pending && (
                  <div className="stack">
                    <button
                      className="btn"
                      style={{ marginTop: '0.5rem' }}
                      onClick={() => choosePlan(planOption.id, planOption.name, price)}
                      disabled={Boolean(submitting) && submitting !== planOption.id}
                    >
                      {submitting === planOption.id ? 'Requesting...' : 'Request activation'}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
          {safePlans.length === 0 && <p className="muted">Plans will appear once a Super Admin configures them.</p>}
        </div>
        <p className="muted" style={{ marginTop: '0.75rem' }}>Requests go to Sentinel for manual activation and offline payment.</p>
      </Card>

      <Card title="Payment history" subtitle="Receipts and status">
        {paymentRows.length === 0 ? (
          <p className="muted">No payments yet.</p>
        ) : (
          <Table
            columns={[
              { key: 'createdAt', label: 'Date' },
              { key: 'amountCents', label: 'Amount' },
              { key: 'status', label: 'Status' },
              { key: 'actions', label: 'Receipt' },
            ]}
            data={paymentRows}
          />
        )}
      </Card>

      <Card title="Invoices" subtitle="Billing documents">
        {invoiceRows.length === 0 ? (
          <p className="muted">Invoices will appear when payments are generated.</p>
        ) : (
          <Table
            columns={[
              { key: 'createdAt', label: 'Date' },
              { key: 'totalCents', label: 'Total' },
              { key: 'status', label: 'Status' },
              { key: 'note', label: 'Notes' },
            ]}
            data={invoiceRows}
          />
        )}
      </Card>

      {receipt && (
        <div className="modal-backdrop" onClick={() => setReceipt(null)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)' }}>
          <div
            className="card"
            style={{ maxWidth: 520, margin: '10vh auto', padding: '1rem', background: '#0f172a' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3>Receipt</h3>
            <p>Amount: {formatCurrency((receipt.amountCents || 0) / 100)}</p>
            <p>Status: {receipt.status || UNKNOWN}</p>
            <p>Plan: {receipt.planId || UNKNOWN}</p>
            <p>Date: {formatDate(receipt.createdAt)}</p>
            <button className="btn" onClick={() => setReceipt(null)} style={{ marginTop: '0.5rem' }}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function Billing() {
  return (
    <BillingBoundary>
      <BillingContent />
    </BillingBoundary>
  );
}
