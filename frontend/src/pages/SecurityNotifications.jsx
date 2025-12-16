// Tenant security notifications feed with incident deep-links; plan-gated.
import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Spinner, Pill } from '../components/Layout.jsx';
import IncidentDetailPanel from '../components/IncidentDetailPanel.jsx';

export default function SecurityNotifications() {
  const { auth } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedIncidentId, setSelectedIncidentId] = useState('');
  const canViewNotifications = auth?.capabilities?.canUseTenantNotifications;

  const load = async () => {
    if (!auth?.token) return;
    if (!canViewNotifications) {
      setError('Upgrade your plan to unlock security notifications.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/tenant/security-notifications?limit=50', { token: auth.token });
      setItems(res.items || []);
    } catch (err) {
      setError(err?.message || 'Unable to load notifications');
    } finally {
      setLoading(false);
    }
  };

  const markReadAndOpen = async (n) => {
    if (!n?.id) return;
    try {
      await apiRequest(`/api/tenant/security-notifications/${n.id}/read`, { method: 'PATCH', token: auth.token });
    } catch (_err) {
      // ignore errors here to avoid blocking UX
    }
    setItems((prev) => prev.map((item) => (item.id === n.id ? { ...item, readAt: item.readAt || new Date().toISOString() } : item)));
    if (n.incidentId) setSelectedIncidentId(n.incidentId);
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, canViewNotifications]);

  return (
    <div className="stack">
      <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Security Notifications</h2>
        <Pill tone="contrast">Read-only</Pill>
      </div>
      {!canViewNotifications && (
        <Card><p className="muted">Security notifications are locked on your current plan.</p></Card>
      )}
      {error && <Card><p className="muted" style={{ color: 'var(--warn)' }}>{error}</p></Card>}
      {loading && <Spinner />}
      <div className="stack">
        {items.map((n) => (
          <div
            key={n.id}
            className="card"
            style={{
              padding: '0.75rem',
              background: n.readAt ? 'rgba(255,255,255,0.02)' : 'rgba(56,189,248,0.06)',
              cursor: n.incidentId ? 'pointer' : 'default',
            }}
            onClick={() => markReadAndOpen(n)}
          >
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <Pill tone={n.level === 'CRITICAL' ? 'critical' : n.level === 'HIGH' ? 'critical' : n.level === 'WARNING' ? 'warn' : 'contrast'}>
                {n.level || 'INFO'}
              </Pill>
              {n.riskScore !== undefined && n.riskScore !== null && <Pill tone="contrast">Score: {n.riskScore}</Pill>}
              <span className="muted">{new Date(n.createdAt || n.timestamp).toLocaleString()}</span>
            </div>
            <p style={{ margin: '0.25rem 0' }}>{n.title || n.subject || 'Notification'}</p>
            <p className="muted" style={{ margin: 0 }}>{n.message || n.body || ''}</p>
          </div>
        ))}
        {!items.length && <p className="muted">No notifications yet.</p>}
      </div>
      {selectedIncidentId && (
        <IncidentDetailPanel
          incidentId={selectedIncidentId}
          onClose={() => setSelectedIncidentId('')}
          onStatusChange={(updated) => {
            if (!updated?.id) return;
            setItems((prev) => prev.map((n) => (n.incidentId === updated.id ? { ...n, incidentStatus: updated.status } : n)));
          }}
        />
      )}
    </div>
  );
}
