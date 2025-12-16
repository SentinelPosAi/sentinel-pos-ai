import { useEffect, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill } from '../components/Layout.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';
import { useToolUsage } from '../useToolUsage.js';

export default function SmartSummaries() {
  const { auth } = useAuth();
  const [date, setDate] = useState('');
  const [registerId, setRegisterId] = useState('');
  const [registers, setRegisters] = useState([]);
  const [summary, setSummary] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showUpgrade, setShowUpgrade] = useState(false);

  useToolUsage('ai_summaries');
  const canUseAiSummaries = auth?.capabilities?.canUseAiSummaries;
  const planId = auth?.capabilities?.planId;

  useEffect(() => {
    if (!auth?.token || !canUseAiSummaries) return;
    apiRequest('/api/registers', { token: auth.token }).then(setRegisters);
  }, [auth, canUseAiSummaries]);

  const load = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (registerId) qs.set('registerId', registerId);
      if (date) qs.set('date', date);
      const resp = await apiRequest(`/api/reports/ai/summaries?${qs.toString()}`, { token: auth.token });
      setSummary(resp);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to fetch AI summary'));
    } finally {
      setLoading(false);
    }
  };

  if (!canUseAiSummaries) {
    return (
      <>
        <Card title="AI Summaries" subtitle="Plan required">
          <p className="muted">AI-powered daily summaries are available on Ultra Pro, Vision, and Pro Vision plans. Upgrade to unlock this feature.</p>
          <button className="btn" style={{ marginTop: '0.75rem' }} onClick={() => setShowUpgrade(true)}>View upgrade options</button>
        </Card>
        {showUpgrade && <UpgradeModal featureKey="ai-summaries" planId={planId} onClose={() => setShowUpgrade(false)} />}
      </>
    );
  }

  return (
    <>
      <div className="stack">
        <p className="muted">Incident Summary AI focuses on surveillance and security events. Paste or pull incident logs to generate a structured summary.</p>
        <div className="form-grid">
          <select value={registerId} onChange={(e) => setRegisterId(e.target.value)}>
            <option value="">Any register</option>
            {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <button className="btn" onClick={load} disabled={loading}>{loading ? 'Loading...' : 'Summarize incident'}</button>
        </div>
        {error && <Pill tone="warn">{error}</Pill>}

        {summary && (
          <Card title="Incident Summary Output" subtitle="Security-focused">
            <p>{summary.summary?.summary || summary.summary?.message || 'No summary returned.'}</p>
            {summary.summary?.demoOnly && <Pill tone="warn">Demo mode</Pill>}
            <div className="divider" />
            <p className="eyebrow">Security Recommendations</p>
            <ul>
              {(summary.suggestions?.suggestions || []).map((s) => <li key={s}>{s}</li>)}
            </ul>
          </Card>
        )}
      </div>
      {showUpgrade && <UpgradeModal featureKey="ai-summaries" planId={planId} onClose={() => setShowUpgrade(false)} />}
    </>
  );
}
