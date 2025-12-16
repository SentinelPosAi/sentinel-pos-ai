import { useEffect, useMemo, useState } from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, LineChart, Line } from 'recharts';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table, StatGrid } from '../components/Layout.jsx';
import { useToolUsage } from '../useToolUsage.js';

export default function AdminPerformance() {
  const { auth } = useAuth();
  const [perf, setPerf] = useState(null);
  useToolUsage('admin_performance');

  const load = async () => {
    const data = await apiRequest('/api/admin/analytics/performance', { token: auth.token });
    setPerf(data);
  };

  useEffect(() => {
    if (auth?.token) load();
  }, [auth]);

  const routeStats = perf?.routes || [];
  const tenantLoad = useMemo(
    () => Object.entries(perf?.tenantLoad || {}).map(([tenantId, count]) => ({ tenantId, count })),
    [perf],
  );

  const statItems = perf
    ? [
        { label: 'Avg latency', value: `${Math.round(routeStats.reduce((s, r) => s + r.avgMs, 0) / Math.max(routeStats.length, 1) || 0)} ms`, sub: 'Routes' },
        { label: 'p95 latency', value: `${Math.max(...routeStats.map((r) => r.p95Ms || 0), 0)} ms`, sub: 'Slowest route p95' },
        { label: 'Clip p95', value: `${perf.clipProcessing?.p95Ms || 0} ms`, sub: 'Clip processing' },
        { label: 'Clip avg', value: `${perf.clipProcessing?.avgMs || 0} ms`, sub: 'Clip processing' },
      ]
    : [];

  return (
    <div className="stack">
      <StatGrid items={statItems} />

      <Card title="Route latency" subtitle="Avg, p95, max">
        <Table
          columns={[
            { key: 'route', label: 'Route' },
            { key: 'count', label: 'Count' },
            { key: 'avgMs', label: 'Avg (ms)' },
            { key: 'p95Ms', label: 'p95 (ms)' },
            { key: 'maxMs', label: 'Max (ms)' },
          ]}
          data={routeStats.map((r) => ({ ...r, id: r.route }))}
        />
        {routeStats.length === 0 && <p className="muted">Metrics populate as traffic flows.</p>}
      </Card>

      <Card title="Clip processing time" subtitle="From event to suspicion">
        <div style={{ height: 240 }}>
          <ResponsiveContainer>
            <LineChart data={(perf?.clipProcessing?.samples || []).slice(-30)}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
              <XAxis dataKey="timestamp" hide />
              <YAxis stroke="#9ca5ba" />
              <Tooltip />
              <Line type="monotone" dataKey="durationMs" stroke="#7cf3c6" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Tenant load" subtitle="Clip throughput per tenant">
        <div style={{ height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={tenantLoad}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.1)" />
              <XAxis dataKey="tenantId" stroke="#9ca5ba" />
              <YAxis stroke="#9ca5ba" />
              <Tooltip />
              <Bar dataKey="count" fill="#7cf3c6" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Queue health" subtitle="Ingest + suspicion stream">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'pending', label: 'Pending suspicious' },
            { key: 'eventsToday', label: 'Events today' },
            { key: 'spike', label: 'Spike' },
          ]}
          data={Object.entries(perf?.queueMetrics || {}).map(([tenantId, q]) => ({
            id: tenantId,
            tenantName: tenantId,
            ...q,
            spike: <Pill tone={q.spike ? 'warn' : 'contrast'}>{q.spike ? 'Spike' : 'Normal'}</Pill>,
          }))}
        />
        {(!perf?.queueMetrics || Object.keys(perf.queueMetrics || {}).length === 0) && <p className="muted">No queue metrics yet.</p>}
      </Card>
    </div>
  );
}
