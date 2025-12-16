import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';

export default function AdminTenants() {
  const { auth } = useAuth();
  const [tenants, setTenants] = useState([]);
  const [form, setForm] = useState({ name: '', ownerEmail: '', ownerName: '' });
  const [plans, setPlans] = useState([]);
  const [planRequests, setPlanRequests] = useState([]);
  const [editingTenant, setEditingTenant] = useState(null);
  const [selectedPlanId, setSelectedPlanId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    const [tenantsData, plansData, requestsData] = await Promise.all([
      apiRequest('/api/admin/tenants', { token: auth.token }),
      apiRequest('/api/admin/plans', { token: auth.token }),
      apiRequest('/api/admin/plan-requests?status=PENDING', { token: auth.token }),
    ]);
    setTenants(tenantsData || []);
    setPlans(Array.isArray(plansData) ? plansData : []);
    setPlanRequests(Array.isArray(requestsData) ? requestsData : []);
  };

  useEffect(() => {
    if (auth?.token) load();
  }, [auth]);

  const createTenant = async () => {
    await apiRequest('/api/admin/tenants', { method: 'POST', token: auth.token, body: form });
    setForm({ name: '', ownerEmail: '', ownerName: '' });
    load();
  };

  const openEdit = (tenant) => {
    setEditingTenant(tenant);
    setSelectedPlanId(tenant?.planId || tenant?.plan?.id || '');
    setError('');
  };

  const approveRequest = async (id) => {
    await apiRequest(`/api/admin/plan-requests/${id}/approve`, { method: 'POST', token: auth.token });
    load();
  };

  const rejectRequest = async (id) => {
    await apiRequest(`/api/admin/plan-requests/${id}/reject`, { method: 'POST', token: auth.token });
    load();
  };

  const savePlanAssignment = async () => {
    if (!editingTenant || !selectedPlanId) {
      setError('Please select a plan');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await apiRequest(`/api/admin/tenants/${editingTenant.id}/assign-plan`, {
        method: 'PATCH',
        token: auth.token,
        body: { planId: selectedPlanId },
      });
      setEditingTenant(null);
      setSelectedPlanId('');
      load();
    } catch (err) {
      setError(err?.message || 'Unable to assign plan');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <Card title="Tenants" subtitle="Directory">
        <Table
          columns={[
            { key: 'name', label: 'Name' },
            { key: 'planName', label: 'Plan' },
            { key: 'subscriptionStatus', label: 'Subscription' },
            { key: 'status', label: 'Status' },
            { key: 'eventCount', label: 'Events' },
            { key: 'link', label: 'Detail' },
            { key: 'actions', label: 'Actions' },
          ]}
          data={tenants.map((t) => ({
            ...t,
            status: <Pill tone="contrast">{t.status}</Pill>,
            subscriptionStatus: <Pill tone={t.subscriptionStatus === 'active' ? 'contrast' : 'warn'}>{t.subscriptionStatus}</Pill>,
            link: <Link to={`/admin/tenants/${t.id}`}>View</Link>,
            actions: <button className="btn btn-secondary" onClick={() => openEdit(t)}>Edit</button>,
          }))}
        />
      </Card>

      <Card title="Plan requests" subtitle="Pending tenant upgrades">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'currentPlanName', label: 'Current' },
            { key: 'requestedPlanName', label: 'Requested' },
            { key: 'createdAt', label: 'Requested at' },
            { key: 'actions', label: 'Actions' },
          ]}
          data={(planRequests || []).map((r) => ({
            ...r,
            id: r.id,
            createdAt: new Date(r.createdAt).toLocaleString(),
            actions: (
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <button className="btn btn-secondary" onClick={() => approveRequest(r.id)}>Approve</button>
                <button className="btn btn-secondary" onClick={() => rejectRequest(r.id)}>Reject</button>
              </div>
            ),
          }))}
        />
        {(!planRequests || planRequests.length === 0) && <p className="muted">No pending requests.</p>}
      </Card>

      <Card title="Create tenant" subtitle="Onboard">
        <div className="form-grid">
          <input placeholder="Tenant name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Owner name" value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
          <input placeholder="Owner email" value={form.ownerEmail} onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })} />
        </div>
        <button className="btn" style={{ marginTop: '0.75rem' }} onClick={createTenant} disabled={!form.name}>Create</button>
      </Card>

      {editingTenant && (
        <div className="modal-backdrop" style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className="card" style={{ width: '420px', maxWidth: '90vw' }}>
            <h3>Edit Tenant</h3>
            <p className="muted">Assign plan to {editingTenant.name}</p>
            <div className="stack" style={{ marginTop: '0.5rem' }}>
              <label>
                Plan
                <select value={selectedPlanId} onChange={(e) => setSelectedPlanId(e.target.value)}>
                  <option value="">Select plan</option>
                  {plans.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              {error && <p className="pill pill-warn">{error}</p>}
              <div className="stack" style={{ flexDirection: 'row', gap: '0.5rem' }}>
                <button className="btn" onClick={savePlanAssignment} disabled={saving || !selectedPlanId}>{saving ? 'Saving...' : 'Assign Plan'}</button>
                <button className="btn btn-secondary" onClick={() => setEditingTenant(null)}>Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
