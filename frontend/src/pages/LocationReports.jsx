import { useEffect, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Table, Pill } from '../components/Layout.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';
import { useToolUsage } from '../useToolUsage.js';

export default function LocationReports() {
  const { auth } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [showUpgrade, setShowUpgrade] = useState(false);
  const canUseReports = auth?.capabilities?.canUseReports;
  const planId = auth?.capabilities?.planId;

  useToolUsage('reports_locations');

  const load = async () => {
    if (!auth?.token) return;
    if (!canUseReports) {
      setError('');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const resp = await apiRequest(`/api/reports/locations${qs.toString() ? `?${qs}` : ''}`, { token: auth.token });
      setData(resp);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load reports'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, canUseReports]);

  if (!canUseReports) {
    return (
      <>
        <Card title="Location Reports" subtitle="Plan required">
          <p className="muted">Location and register level reports are available on Vision and Pro Vision plans. Upgrade to unlock analytics.</p>
          <button className="btn" style={{ marginTop: '0.75rem' }} onClick={() => setShowUpgrade(true)}>View upgrade options</button>
        </Card>
        {showUpgrade && <UpgradeModal featureKey="reports" planId={planId} onClose={() => setShowUpgrade(false)} />}
      </>
    );
  }

  return (
    <div className="stack">
      <p className="muted">See how each branch and register is performing, including suspicious activity per location.</p>
      <div className="form-grid">
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        <button className="btn" onClick={load} disabled={loading}>{loading ? 'Loading...' : 'Apply'}</button>
      </div>
      {error && <Pill tone="warn">{error}</Pill>}

      <Card title="By location" subtitle="Aggregated">
        <Table
          columns={[
            { key: 'name', label: 'Location' },
            { key: 'eventCount', label: 'Events' },
            { key: 'suspiciousCount', label: 'Suspicious' },
            { key: 'suspiciousRate', label: 'Suspicious rate' },
            { key: 'totalSales', label: 'Sales' },
          ]}
          data={(data?.byLocation || []).map((row) => ({
            ...row,
            id: row.id,
            suspiciousRate: `${row.suspiciousRate || 0}%`,
            totalSales: `$${(row.totalSales || 0).toFixed(2)}`,
          }))}
        />
        {!loading && (!data?.byLocation || data.byLocation.length === 0) && <p className="muted">No data yet.</p>}
      </Card>

      <Card title="By register" subtitle="Drill-down">
        <Table
          columns={[
            { key: 'name', label: 'Register' },
            { key: 'locationId', label: 'Location' },
            { key: 'eventCount', label: 'Events' },
            { key: 'suspiciousCount', label: 'Suspicious' },
            { key: 'suspiciousRate', label: 'Suspicious rate' },
            { key: 'totalSales', label: 'Sales' },
          ]}
          data={(data?.byRegister || []).map((row) => ({
            ...row,
            id: row.id,
            suspiciousRate: `${row.suspiciousRate || 0}%`,
            totalSales: `$${(row.totalSales || 0).toFixed(2)}`,
          }))}
        />
        {!loading && (!data?.byRegister || data.byRegister.length === 0) && <p className="muted">No register data yet.</p>}
      </Card>
    </div>
  );
}
