import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table, Spinner } from '../components/Layout.jsx';

const MODES = [
  { value: '', label: 'All modes' },
  { value: 'OFF', label: 'OFF' },
  { value: 'TEST', label: 'TEST' },
  { value: 'FULL', label: 'FULL' },
];

export default function SuperAdminAnalyzeDiagnostics() {
  const { auth } = useAuth();
  const [tenants, setTenants] = useState([]);
  const [runs, setRuns] = useState([]);
  const [usage, setUsage] = useState([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [filters, setFilters] = useState({
    tenantId: '',
    dateFrom: '',
    dateTo: '',
    mode: '',
  });

  const loadTenants = async () => {
    try {
      const resp = await apiRequest('/api/admin/tenants', { token: auth.token });
      setTenants(resp.items || resp || []);
    } catch (_err) {
      setTenants([]);
    }
  };

  const loadRuns = async () => {
    if (!auth?.token) return;
    setLoadingRuns(true);
    try {
      const params = new URLSearchParams();
      if (filters.tenantId) params.set('tenantId', filters.tenantId);
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.set('dateTo', filters.dateTo);
      if (filters.mode) params.set('mode', filters.mode);
      params.set('limit', '50');
      const resp = await apiRequest(`/api/admin/analyze-runs?${params.toString()}`, { token: auth.token });
      setRuns(resp.items || []);
    } catch (_err) {
      setRuns([]);
    } finally {
      setLoadingRuns(false);
    }
  };

  const loadUsage = async () => {
    if (!auth?.token) return;
    setLoadingUsage(true);
    try {
      const params = new URLSearchParams();
      if (filters.tenantId) params.set('tenantId', filters.tenantId);
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.set('dateTo', filters.dateTo);
      if (filters.mode) params.set('mode', filters.mode);
      params.set('limit', '100');
      const resp = await apiRequest(`/api/admin/twelve-labs-usage?${params.toString()}`, { token: auth.token });
      setUsage(resp.items || []);
    } catch (_err) {
      setUsage([]);
    } finally {
      setLoadingUsage(false);
    }
  };

  useEffect(() => {
    loadTenants();
  }, []);

  useEffect(() => {
    loadRuns();
    loadUsage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.tenantId, filters.dateFrom, filters.dateTo, filters.mode]);

  const usageSummary = useMemo(() => {
    const totalCalls = usage.length;
    const totalSegments = usage.reduce((sum, u) => sum + (u.segmentCount || 0), 0);
    return { totalCalls, totalSegments };
  }, [usage]);

  const tenantOptions = tenants.map((t) => ({ value: t.id, label: t.name || t.id }));

  return (
    <div className="stack">
      <Card title="Analyze diagnostics" subtitle="Recent Analyze runs and 12Labs usage">
        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <select value={filters.tenantId} onChange={(e) => setFilters({ ...filters, tenantId: e.target.value })}>
            <option value="">All tenants</option>
            {tenantOptions.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
          <input type="date" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} />
          <input type="date" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} />
          <select value={filters.mode} onChange={(e) => setFilters({ ...filters, mode: e.target.value })}>
            {MODES.map((m) => <option key={m.value || 'all'} value={m.value}>{m.label}</option>)}
          </select>
          <button className="btn btn-secondary" onClick={() => { loadRuns(); loadUsage(); }}>Refresh</button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem', alignItems: 'center' }}>
          <div className="muted">
            <strong>12Labs calls:</strong> {usageSummary.totalCalls} &nbsp;|&nbsp; <strong>Segments:</strong> {usageSummary.totalSegments}
          </div>
          <div style={{ textAlign: 'right' }} className="muted">
            Mode: <strong>{filters.mode || 'ALL'}</strong>
          </div>
        </div>
      </Card>

      <Card title="Analyze runs" subtitle="Per-run visibility">
        {loadingRuns ? <Spinner /> : (
          <Table
            columns={[
              { key: 'date', label: 'Started' },
              { key: 'tenant', label: 'Tenant' },
              { key: 'event', label: 'Event' },
              { key: 'mode', label: 'Mode' },
              { key: 'sources', label: 'Sources' },
              { key: 'counts', label: 'Incidents' },
              { key: 'duration', label: 'Duration' },
            ]}
            data={runs.map((r) => {
              const tenant = tenants.find((t) => t.id === r.tenantId);
              const sources = (
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <Pill tone={r.usedPos ? 'contrast' : 'default'}>POS</Pill>
                  <Pill tone={r.usedVision ? 'contrast' : 'default'}>Vision</Pill>
                  <Pill tone={r.usedTwelveLabs ? 'warn' : 'default'}>12Labs</Pill>
                </div>
              );
              const counts = (
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <Pill tone="contrast">POS {r.posIncidentCount}</Pill>
                  <Pill tone="contrast">Vision {r.visionIncidentCount}</Pill>
                  <Pill tone="warn">12Labs {r.twelveLabsIncidentCount}</Pill>
                  <Pill tone="contrast">Total {r.totalIncidentCount}</Pill>
                </div>
              );
              const timing = (
                <div className="muted" style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                  {r.posPhaseDurationMs ? <span>POS {r.posPhaseDurationMs}ms</span> : null}
                  {r.visionPhaseDurationMs ? <span>Vision {r.visionPhaseDurationMs}ms</span> : null}
                  {r.twelveLabsPhaseDurationMs ? <span>12Labs {r.twelveLabsPhaseDurationMs}ms</span> : null}
                </div>
              );
              return {
                ...r,
                date: new Date(r.startedAt || r.createdAt || Date.now()).toLocaleString(),
                tenant: tenant ? tenant.name : r.tenantId,
                event: r.suspiciousEventId,
                mode: r.mode,
                sources,
                counts: (
                  <div>
                    {counts}
                    {timing}
                  </div>
                ),
                duration: `${r.totalDurationMs || 0} ms`,
              };
            })}
          />
        )}
        {!loadingRuns && runs.length === 0 && <p className="muted">No Analyze runs for the selected filters.</p>}
      </Card>

      <Card title="12Labs usage" subtitle="Per-behavior calls">
        {loadingUsage ? <Spinner /> : (
          <Table
            columns={[
              { key: 'date', label: 'Time' },
              { key: 'tenant', label: 'Tenant' },
              { key: 'event', label: 'Event' },
              { key: 'behaviorKey', label: 'Behavior' },
              { key: 'risk', label: 'Risk' },
              { key: 'segmentCount', label: 'Segments' },
              { key: 'durationMs', label: 'Duration' },
              { key: 'mode', label: 'Mode' },
            ]}
            data={usage.map((u) => {
              const tenant = tenants.find((t) => t.id === u.tenantId);
              return {
                ...u,
                date: new Date(u.startedAt || u.createdAt || Date.now()).toLocaleString(),
                tenant: tenant ? tenant.name : u.tenantId,
                event: u.suspiciousEventId,
                risk: <Pill tone={u.risk === 'HIGH' ? 'critical' : u.risk === 'MEDIUM' ? 'warn' : 'contrast'}>{u.risk}</Pill>,
                segmentCount: u.segmentCount,
                durationMs: u.durationMs ? `${u.durationMs} ms` : '—',
              };
            })}
          />
        )}
        {!loadingUsage && usage.length === 0 && <p className="muted">No 12Labs usage for the selected filters.</p>}
      </Card>
    </div>
  );
}
