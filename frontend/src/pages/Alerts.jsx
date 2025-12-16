import { useEffect, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';
import { behaviorLabel, riskTone } from '../constants/aiIncidents.js';

export default function Alerts() {
  const { auth } = useAuth();
  const [alerts, setAlerts] = useState([]);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsError, setAlertsError] = useState('');
  const [rules, setRules] = useState([]);
  const [form, setForm] = useState({ type: 'excessive_refunds', threshold: 3, channels: 'email,web', isActive: true });
  const [editingId, setEditingId] = useState(null);
  const [message, setMessage] = useState('');
  const [severity, setSeverity] = useState('medium');

  const loadAlerts = async () => {
    if (!auth?.token) return;
    setAlertsLoading(true);
    setAlertsError('');
    try {
      const data = await apiRequest('/api/alerts', { token: auth.token });
      const list = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
      setAlerts(list);
    } catch (err) {
      setAlertsError(getErrorMessage(err, 'Unable to load alerts'));
    } finally {
      setAlertsLoading(false);
    }
  };

  const load = async () => {
    if (!auth?.token) return;
    const data = await apiRequest('/api/alert-rules', { token: auth.token });
    setRules(data);
  };

  useEffect(() => {
    load();
    loadAlerts();
  }, [auth]);

  const saveRule = async () => {
    const payload = { ...form, channels: form.channels.split(',').map((c) => c.trim()) };
    payload.severity = severity || 'medium';
    if (editingId) {
      await apiRequest(`/api/alert-rules/${editingId}`, {
        method: 'PATCH',
        token: auth.token,
        body: payload,
      });
      setMessage('Alert updated');
    } else {
      await apiRequest('/api/alert-rules', {
        method: 'POST',
        token: auth.token,
        body: payload,
      });
      setMessage('Alert created');
    }
    setEditingId(null);
    load();
  };

  const editRule = (rule) => {
    setEditingId(rule.id);
    setForm({
      type: rule.type,
      threshold: rule.threshold,
      channels: (rule.channels || []).join(','),
      isActive: rule.isActive,
    });
    setSeverity(rule.severity || 'medium');
  };

  const deleteRule = async (rule) => {
    if (!window.confirm(`Delete alert "${rule.type}"?`)) return;
    await apiRequest(`/api/alert-rules/${rule.id}`, { method: 'DELETE', token: auth.token });
    setMessage('Alert deleted');
    load();
  };

  const toggleActive = async (rule) => {
    await apiRequest(`/api/alert-rules/${rule.id}`, { method: 'PATCH', token: auth.token, body: { isActive: !rule.isActive } });
    load();
  };

  const alertRows = alerts.map((a) => {
    const ts = a.eventTimestamp || a.createdAt;
    const risk = a.riskLevel || a.riskCategory || 'LOW';
    const label = a.behaviorLabel || behaviorLabel(a.behaviorType);
    return {
      ...a,
      risk: <Pill tone={riskTone(risk)}>{risk}</Pill>,
      behavior: label,
      register: a.registerName || a.registerId || '—',
      camera: a.cameraName || a.cameraId || '—',
      location: a.locationName || a.locationId || '—',
      time: ts ? new Date(ts).toLocaleString() : '',
      status: <Pill tone="contrast">{a.status || 'OPEN'}</Pill>,
    };
  });

  return (
    <div className="stack">
      {message && <Pill tone="contrast">{message}</Pill>}

      <Card title="Recent alerts" subtitle="Triggered from AI incidents">
        {alertsError && <Pill tone="warn" style={{ marginBottom: '0.5rem' }}>{alertsError}</Pill>}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
          <button className="btn btn-secondary" onClick={loadAlerts} disabled={alertsLoading}>Refresh</button>
          <Pill tone="contrast">{alerts.length || 0} alert(s)</Pill>
        </div>
        {alertsLoading && <p className="muted">Loading alerts...</p>}
        {!alertsLoading && alertRows.length === 0 && <p className="muted">No alerts yet. Run Analyze on a clip to generate alerts.</p>}
        {alertRows.length > 0 && (
          <Table
            columns={[
              { key: 'risk', label: 'Risk' },
              { key: 'behavior', label: 'Behavior' },
              { key: 'location', label: 'Location' },
              { key: 'register', label: 'Register' },
              { key: 'camera', label: 'Camera' },
              { key: 'time', label: 'Time' },
              { key: 'status', label: 'Status' },
            ]}
            data={alertRows}
          />
        )}
      </Card>

      <Card title="Alert rules" subtitle="Notifications">
        <Table
          columns={[
            { key: 'type', label: 'Type' },
            { key: 'threshold', label: 'Threshold' },
            { key: 'channels', label: 'Channels' },
            { key: 'severity', label: 'Severity' },
            { key: 'isActive', label: 'Status' },
            { key: 'actions', label: 'Actions' },
          ]}
          data={rules.map((r) => ({
            ...r,
            channels: r.channels.join(', '),
            severity: r.severity || 'medium',
            isActive: <Pill tone={r.isActive ? 'contrast' : 'warn'}>{r.isActive ? 'Active' : 'Disabled'}</Pill>,
            actions: (
              <div className="alerts-actions">
                <div className="alerts-actions-inner">
                  <button className="btn btn-secondary" onClick={() => toggleActive(r)}>{r.isActive ? 'Disable' : 'Enable'}</button>
                  <button className="btn btn-secondary" onClick={() => editRule(r)}>Edit</button>
                  <button className="btn btn-secondary" onClick={() => deleteRule(r)}>Delete</button>
                </div>
              </div>
            ),
          }))}
        />
      </Card>

      <Card title={editingId ? 'Edit rule' : 'Create rule'} subtitle="Configure">
        <div className="form-grid">
          <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
            <option value="excessive_refunds">Excessive refunds</option>
            <option value="drawer_no_sale">Drawer opened (no sale)</option>
            <option value="unscanned_item">Unscanned item</option>
          </select>
          <input type="number" value={form.threshold} onChange={(e) => setForm({ ...form, threshold: Number(e.target.value) })} />
          <input value={form.channels} onChange={(e) => setForm({ ...form, channels: e.target.value })} placeholder="email,web" />
          <select value={severity} onChange={(e) => setSeverity(e.target.value)}>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
          </select>
          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            Active
          </label>
        </div>
        <button className="btn" style={{ marginTop: '0.75rem' }} onClick={saveRule}>{editingId ? 'Update rule' : 'Save rule'}</button>
      </Card>
    </div>
  );
}
