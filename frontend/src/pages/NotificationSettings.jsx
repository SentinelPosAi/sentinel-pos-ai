import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';
import { useToolUsage } from '../useToolUsage.js';

export default function NotificationSettings() {
  const { auth } = useAuth();
  const [prefs, setPrefs] = useState(null);
  const [logs, setLogs] = useState([]);
  const [message, setMessage] = useState('');
  const [whatsappText, setWhatsappText] = useState('');
  const canUseWhatsApp = auth?.capabilities?.canUseWhatsAppAlerts ?? prefs?.canUseWhatsAppAlerts;

  useToolUsage('notifications_settings');

  const load = async () => {
    if (!auth?.token) return;
    const [p, l] = await Promise.all([
      apiRequest('/api/notifications/preferences', { token: auth.token }),
      apiRequest('/api/notifications/logs', { token: auth.token }),
    ]);
    setPrefs(p);
    const list = Array.isArray(l) ? l : (Array.isArray(l?.items) ? l.items : []);
    setLogs(list);
  };

  useEffect(() => {
    load();
  }, [auth]);

  useEffect(() => {
    setWhatsappText((prefs?.alertDestinations?.whatsapp || []).join('\n'));
  }, [prefs]);

  const updatePrefs = async (changes) => {
    const next = { ...(prefs || {}), ...changes };
    setPrefs(next);
    await apiRequest('/api/notifications/preferences', {
      method: 'PATCH',
      token: auth.token,
      body: next,
    });
    setMessage('Notification settings updated');
    load();
  };

  if (!prefs) return <p>Loading notification settings...</p>;

  return (
    <div className="stack">
      {message && <Pill tone="contrast">{message}</Pill>}
      <Card title="Notification settings" subtitle="Control channels and severity">
        <p className="muted">Choose which channels should fire. Changes apply immediately.</p>
        <div className="form-grid">
          {['email', 'sms', ...(canUseWhatsApp ? ['whatsapp'] : [])].map((channel) => (
            <label key={channel} style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={prefs.channels?.[channel] || false}
                disabled={channel === 'whatsapp' && !canUseWhatsApp}
                onChange={(e) => updatePrefs({ channels: { ...prefs.channels, [channel]: e.target.checked } })}
              />
              <span>{channel.toUpperCase()}</span>
            </label>
          ))}
          <div>
            <p className="eyebrow">Severity</p>
            <select value={prefs.severity} onChange={(e) => updatePrefs({ severity: e.target.value })}>
              <option value="low">Low (only critical)</option>
              <option value="medium">Medium</option>
              <option value="high">High (all alerts)</option>
            </select>
          </div>
          <div>
            <p className="eyebrow">High severity alerts</p>
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={prefs.highSeverityAlertsEnabled !== false}
                onChange={(e) => updatePrefs({ highSeverityAlertsEnabled: e.target.checked })}
              />
              Send alerts for serious activity
            </label>
          </div>
          <div>
            <p className="eyebrow">Digest frequency</p>
            <select value={prefs.digestFrequency} onChange={(e) => updatePrefs({ digestFrequency: e.target.value })}>
              <option value="daily">Daily digest</option>
              <option value="weekly">Weekly digest</option>
              <option value="off">Off</option>
            </select>
          </div>
          <div>
            <p className="eyebrow">Digests</p>
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={prefs.receiveDailyDigest || false}
                onChange={(e) => updatePrefs({ receiveDailyDigest: e.target.checked })}
              />
              Daily digest
            </label>
            <label style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <input
                type="checkbox"
                checked={prefs.receiveWeeklyDigest || false}
                onChange={(e) => updatePrefs({ receiveWeeklyDigest: e.target.checked })}
              />
              Weekly digest
            </label>
          </div>
        </div>
        <p className="muted" style={{ marginTop: '0.75rem' }}>
          Channel limits follow your plan. WhatsApp alerts are available on Ultra Pro, Vision, and Pro Vision plans and deliver to your internal numbers.
        </p>
        {canUseWhatsApp ? (
          <div style={{ marginTop: '1rem' }}>
            <p className="eyebrow">WhatsApp alert recipients (internal only)</p>
            <textarea
              value={whatsappText}
              onChange={(e) => setWhatsappText(e.target.value)}
              onBlur={() => {
                const numbers = whatsappText
                  .split(/[\n,]/)
                  .map((r) => r.trim())
                  .filter(Boolean);
                const existing = prefs.alertDestinations || {};
                updatePrefs({ alertDestinations: { ...existing, whatsapp: numbers } });
              }}
              placeholder="Add manager numbers with country code, one per line"
            />
            <p className="muted">Alerts only; no customer messaging. Configure numbers for owners/managers/security.</p>
          </div>
        ) : (
          <p className="muted" style={{ marginTop: '0.75rem' }}>WhatsApp alerts require Ultra Pro, Vision, or Pro Vision.</p>
        )}
      </Card>

      <Card title="Recent notifications" subtitle="Last deliveries">
        <Table
          columns={[
            { key: 'createdAt', label: 'Time' },
            { key: 'channel', label: 'Channel' },
            { key: 'severity', label: 'Severity' },
            { key: 'subject', label: 'Subject' },
            { key: 'status', label: 'Status' },
          ]}
          data={(logs || []).map((l) => ({
            ...l,
            id: l.id,
            status: <Pill tone={l.result === 'sent' || l.result === 'queued' ? 'contrast' : 'warn'}>{l.result}</Pill>,
          }))}
        />
        {(!logs || logs.length === 0) && <p className="muted">No notifications yet. They will appear as alerts fire.</p>}
      </Card>
    </div>
  );
}
