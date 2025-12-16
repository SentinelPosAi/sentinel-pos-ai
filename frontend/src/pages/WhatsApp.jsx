import { useEffect, useMemo, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';

export default function WhatsAppPage() {
  const { auth } = useAuth();
  const [status, setStatus] = useState(null);
  const [logs, setLogs] = useState([]);
  const [loadingError, setLoadingError] = useState('');
  const [showUpgrade, setShowUpgrade] = useState(false);

  const canUseWhatsApp = auth?.capabilities?.canUseWhatsAppAlerts;
  const planId = auth?.capabilities?.planId;

  const load = async () => {
    try {
      if (!auth?.token) return;
      const [s, l] = await Promise.all([
        apiRequest('/api/whatsapp/status', { token: auth.token }),
        apiRequest('/api/notifications/logs', { token: auth.token }),
      ]);
      setStatus(s);
      const list = Array.isArray(l) ? l : (Array.isArray(l?.items) ? l.items : []);
      setLogs(list || []);
      setLoadingError('');
    } catch (err) {
      setLoadingError(getErrorMessage(err, 'Unable to load WhatsApp status'));
    }
  };

  useEffect(() => {
    if (!auth?.token || !canUseWhatsApp) return;
    load();
  }, [auth, canUseWhatsApp]);

  const whatsappLogs = useMemo(
    () => (logs || []).filter((l) => l.channel === 'whatsapp').sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [logs],
  );

  if (!canUseWhatsApp) {
    return (
      <>
        <Card title="WhatsApp alerts" subtitle="Plan required">
          <p className="muted">WhatsApp alerts are locked on your current plan. Upgrade to Ultra Pro, Vision, or Pro Vision to enable this channel.</p>
          <button className="btn" style={{ marginTop: '0.75rem' }} onClick={() => setShowUpgrade(true)}>View upgrade options</button>
        </Card>
        {showUpgrade && <UpgradeModal featureKey="whatsapp-alerts" planId={planId} onClose={() => setShowUpgrade(false)} />}
      </>
    );
  }

  return (
    <div className="stack">
      {loadingError && <Pill tone="warn">{loadingError}</Pill>}
      <Card title="WhatsApp alerts" subtitle="Internal contacts only">
        <p className="muted">WhatsApp is locked to alert-only mode. Messages are delivered to your configured internal numbers when high-severity events occur.</p>
        <div className="badge-row" style={{ gap: '0.5rem', marginTop: '0.5rem' }}>
          <Pill tone={status?.providerReady ? 'contrast' : 'warn'}>{status?.providerReady ? 'Provider ready' : 'Provider not configured'}</Pill>
          <Pill tone={status?.channelEnabled ? 'contrast' : 'warn'}>{status?.channelEnabled ? 'Channel enabled' : 'Channel off'}</Pill>
          <Pill tone="contrast">{(status?.recipients || []).length} internal recipients</Pill>
        </div>
        {status?.providerError && <p className="muted" style={{ color: 'var(--warn)', marginTop: '0.5rem' }}>{status.providerError.message || status.providerError.code}</p>}
        {status?.recipients?.length ? (
          <ul className="muted" style={{ marginTop: '0.75rem' }}>
            {status.recipients.map((r) => <li key={r}>+{r}</li>)}
          </ul>
        ) : (
          <p className="muted" style={{ marginTop: '0.75rem' }}>Add internal WhatsApp numbers in Notification settings to deliver alerts.</p>
        )}
        <p className="muted" style={{ marginTop: '0.75rem' }}>Editing recipients and channel toggles lives under Notifications.</p>
      </Card>

      <Card title="Recent WhatsApp alerts" subtitle="Last deliveries">
        <Table
          columns={[
            { key: 'createdAt', label: 'Time' },
            { key: 'subject', label: 'Subject' },
            { key: 'result', label: 'Result' },
          ]}
          data={whatsappLogs.map((l) => ({
            ...l,
            id: l.id,
            result: <Pill tone={l.result === 'sent' || l.result === 'queued' || l.result === 'queued-demo' ? 'contrast' : 'warn'}>{l.result}</Pill>,
          }))}
        />
        {whatsappLogs.length === 0 && <p className="muted">No WhatsApp alerts yet. High severity alerts on Vision plans will appear here.</p>}
      </Card>
    </div>
  );
}
