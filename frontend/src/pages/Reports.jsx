import { useEffect, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, BarChart, Bar, CartesianGrid } from 'recharts';
import { apiRequest, formatCurrency, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, StatGrid, Pill } from '../components/Layout.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';

export default function Reports() {
  const { auth } = useAuth();
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [showUpgrade, setShowUpgrade] = useState(false);
  const canUseReports = auth?.capabilities?.canUseReports;
  const planId = auth?.capabilities?.planId;

  useEffect(() => {
    if (!auth?.token || !canUseReports) return;
    apiRequest('/api/reports/overview', { token: auth.token })
      .then(setReport)
      .catch((err) => setError(getErrorMessage(err, 'Unable to load reports')));
  }, [auth, canUseReports]);

  const salesData = report
    ? Object.entries(report.salesByDay).map(([day, value]) => ({ day, value })).sort((a, b) => a.day.localeCompare(b.day))
    : [];
  const suspiciousData = report
    ? Object.entries(report.suspiciousByType).map(([type, count]) => ({ type, count }))
    : [];

  const stats = report
    ? [
        { label: 'POS events', value: report.totals.events, sub: 'All events ingested' },
        { label: 'Suspicious', value: report.totals.suspicious, sub: 'Flagged by AI' },
        { label: 'Sales', value: formatCurrency(report.totals.sales), sub: 'Placeholder totals' },
      ]
    : [];

  if (!canUseReports) {
    return (
      <>
        <Card title="Reports" subtitle="Plan required">
          <p className="muted">Reports are available on Vision and Pro Vision plans. Upgrade to unlock overview and location-level analytics.</p>
          <button className="btn" style={{ marginTop: '0.75rem' }} onClick={() => setShowUpgrade(true)}>View upgrade options</button>
        </Card>
        {showUpgrade && <UpgradeModal featureKey="reports" planId={planId} onClose={() => setShowUpgrade(false)} />}
      </>
    );
  }

  return (
    <>
      <div className="stack">
        {error && <Pill tone="warn">{error}</Pill>}
        <StatGrid items={stats} />

        <Card title="Sales by day" subtitle="Volume">
          <div style={{ height: 280 }}>
            <ResponsiveContainer>
              <AreaChart data={salesData}>
                <defs>
                  <linearGradient id="colorSales" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#7cf3c6" stopOpacity={0.7} />
                    <stop offset="95%" stopColor="#7cf3c6" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="day" stroke="#9ca5ba" />
                <YAxis stroke="#9ca5ba" />
                <Tooltip />
                <Area type="monotone" dataKey="value" stroke="#7cf3c6" fillOpacity={1} fill="url(#colorSales)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Suspicious by type" subtitle="AI detections">
          <div style={{ height: 260 }}>
            <ResponsiveContainer>
              <BarChart data={suspiciousData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                <XAxis dataKey="type" stroke="#9ca5ba" />
                <YAxis stroke="#9ca5ba" />
                <Tooltip />
                <Bar dataKey="count" fill="#62a5ff" radius={[8, 8, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>
      {showUpgrade && <UpgradeModal featureKey="reports" planId={planId} onClose={() => setShowUpgrade(false)} />}
    </>
  );
}
