import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { Card, Pill, PlanBadge, Table, Spinner } from '../components/Layout.jsx';

export default function AdminTenantDetail() {
  const { id } = useParams();
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('active');
  const [statusReason, setStatusReason] = useState('');
  const [plans, setPlans] = useState([]);
  const [manualForm, setManualForm] = useState({
    planId: '',
    amount: '',
    currency: 'TTD',
    billingCycleDays: 30,
    paidAt: '',
    reference: '',
    notes: '',
    method: 'cash',
  });
  const [savingManual, setSavingManual] = useState(false);
  const [message, setMessage] = useState('');
  const [auditLogs, setAuditLogs] = useState([]);

  const load = async () => {
    const [resp, planResp, logsResp] = await Promise.all([
      apiRequest(`/api/admin/tenants/${id}`, { token: auth.token }),
      apiRequest('/api/admin/plans', { token: auth.token }),
      apiRequest(`/api/admin/tenants/${id}/audit-logs`, { token: auth.token }),
    ]);
    setData(resp);
    setStatus(resp.tenant.status);
    setPlans(planResp || []);
    setAuditLogs(logsResp?.items || []);
    if (!manualForm.planId && planResp?.length) {
      setManualForm((f) => ({ ...f, planId: planResp[0].id }));
    }
  };

  useEffect(() => {
    if (auth?.token && id) load();
  }, [auth, id]);

  const updateStatus = async () => {
    try {
      setMessage('');
      await apiRequest(`/api/admin/tenants/${id}/subscription-status`, { method: 'PATCH', token: auth.token, body: { status, reason: statusReason || undefined } });
      const msg = 'Subscription status updated.';
      setMessage(msg);
      addToast({ type: 'success', message: msg });
      load();
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to update status');
      setMessage(msg);
      addToast({ type: 'error', message: msg });
    }
  };

  const handleManualPayment = async () => {
    try {
      setSavingManual(true);
      setMessage('');
      const body = {
        planId: manualForm.planId,
        amount: manualForm.amount ? Number(manualForm.amount) : undefined,
        currency: manualForm.currency || 'TTD',
        billingCycleDays: manualForm.billingCycleDays,
        paidAt: manualForm.paidAt || undefined,
        reference: manualForm.reference || undefined,
        notes: manualForm.notes || undefined,
        method: manualForm.method || 'manual',
        type: 'manual',
      };
      const resp = await apiRequest(`/api/admin/tenants/${id}/payments/manual`, {
        method: 'POST',
        token: auth.token,
        body,
      });
      setData(resp);
      setStatus(resp?.tenant?.status || status);
      const msg = 'Manual payment recorded and subscription activated.';
      setMessage(msg);
      addToast({ type: 'success', message: msg });
      await load();
    } catch (err) {
      const msg = getErrorMessage(err, 'Failed to record manual payment.');
      setMessage(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setSavingManual(false);
    }
  };

  return (
    <div className="stack">
      <Card title={data?.tenant?.name || 'Tenant'} subtitle="Profile">
        <p>Status: <Pill tone="contrast">{data?.tenant?.status}</Pill></p>
        <p>Plan: <PlanBadge plan={{ name: data?.tenant?.planId || 'N/A', price: 0 }} /></p>
        <p className="muted">Email: {data?.tenant?.contactEmail || 'N/A'}</p>
        <p className="muted">Created: {data?.tenant?.createdAt}</p>
        <p className="muted">Billing method: {data?.subscription?.billingMethod || 'stripe'}</p>
        <p className="muted">Next billing: {data?.subscription?.nextBillingDate || 'n/a'}</p>
      </Card>
      <Card title="Usage" subtitle="Activity">
        <p>Events: {data?.usage?.events}</p>
        <p>Suspicious: {data?.usage?.suspicious}</p>
        <p>Registers: {data?.usage?.registers}</p>
      </Card>
      <Card title="Payments" subtitle="Recent">
        <Table
          columns={[
            { key: 'createdAt', label: 'Date' },
            { key: 'amountCents', label: 'Amount' },
            { key: 'type', label: 'Type' },
            { key: 'method', label: 'Method' },
            { key: 'status', label: 'Status' },
          ]}
          data={(data?.payments || []).map((p) => ({
            ...p,
            id: p.id,
            amountCents: `$${((p.amountCents || 0) / 100).toFixed(2)}`,
            type: p.type || 'manual',
            method: p.method || 'stripe',
            status: <Pill tone={p.status === 'paid' ? 'contrast' : 'warn'}>{p.status}</Pill>,
          }))}
        />
      </Card>
      <Card title="Invoices" subtitle="Recent">
        <Table
          columns={[
            { key: 'createdAt', label: 'Date' },
            { key: 'totalCents', label: 'Total' },
            { key: 'status', label: 'Status' },
          ]}
          data={(data?.invoices || []).map((p) => ({
            ...p,
            id: p.id,
            totalCents: `$${((p.totalCents || 0) / 100).toFixed(2)}`,
            status: <Pill tone={p.status === 'paid' ? 'contrast' : 'warn'}>{p.status}</Pill>,
          }))}
        />
      </Card>
      <Card title="Update status" subtitle="Controls">
        <div className="form-grid">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="active">Active</option>
            <option value="trial">Trial</option>
            <option value="suspended">Suspended</option>
            <option value="past_due">Past due</option>
            <option value="setup">Setup</option>
            <option value="cancelled">Cancelled</option>
          </select>
          <input
            placeholder="Reason (optional)"
            value={statusReason}
            onChange={(e) => setStatusReason(e.target.value)}
          />
        </div>
        <button className="btn" style={{ marginTop: '0.75rem' }} onClick={updateStatus} disabled={!status || savingManual}>
          {savingManual ? <Spinner /> : 'Save'}
        </button>
      </Card>

      <Card title="Manual payment & activation" subtitle="Offline billing (Super Admin)">
        {message && <Pill tone="contrast">{message}</Pill>}
        <div className="form-grid">
          <label>
            Plan
            <select value={manualForm.planId} onChange={(e) => setManualForm((f) => ({ ...f, planId: e.target.value }))}>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>{plan.name} ({(plan.price || 0).toFixed(2)}/mo)</option>
              ))}
            </select>
          </label>
          <label>
            Amount
            <input type="number" min="0" value={manualForm.amount} onChange={(e) => setManualForm((f) => ({ ...f, amount: e.target.value }))} placeholder="Defaults to plan price" />
          </label>
          <label>
            Currency
            <input value={manualForm.currency} onChange={(e) => setManualForm((f) => ({ ...f, currency: e.target.value }))} />
          </label>
          <label>
            Billing days
            <input type="number" min="1" value={manualForm.billingCycleDays} onChange={(e) => setManualForm((f) => ({ ...f, billingCycleDays: Number(e.target.value) || 30 }))} />
          </label>
          <label>
            Method
            <select value={manualForm.method} onChange={(e) => setManualForm((f) => ({ ...f, method: e.target.value }))}>
              <option value="cash">Cash</option>
              <option value="bank_transfer">Bank transfer</option>
              <option value="cheque">Cheque</option>
              <option value="manual">Manual</option>
              <option value="other">Other</option>
            </select>
          </label>
          <label>
            Payment date
            <input type="date" value={manualForm.paidAt} onChange={(e) => setManualForm((f) => ({ ...f, paidAt: e.target.value }))} />
          </label>
          <label>
            Reference
            <input value={manualForm.reference} onChange={(e) => setManualForm((f) => ({ ...f, reference: e.target.value }))} placeholder="Transfer ref / receipt #" />
          </label>
          <label>
            Notes
            <textarea value={manualForm.notes} onChange={(e) => setManualForm((f) => ({ ...f, notes: e.target.value }))} placeholder="Optional admin note" />
          </label>
        </div>
        <button className="btn" style={{ marginTop: '0.75rem' }} disabled={savingManual || !manualForm.planId} onClick={handleManualPayment}>
          {savingManual ? <Spinner /> : 'Record manual payment & activate'}
        </button>
      </Card>

      <Card title="Audit trail" subtitle="Recent tenant-specific actions">
        <Table
          columns={[
            { key: 'createdAt', label: 'Time' },
            { key: 'action', label: 'Action' },
            { key: 'userId', label: 'Admin' },
            { key: 'meta', label: 'Meta' },
          ]}
          data={(auditLogs || []).map((log) => ({
            ...log,
            id: log.id,
            meta: JSON.stringify(log.meta || {}),
          }))}
        />
      </Card>
    </div>
  );
}
