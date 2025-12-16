import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table, Spinner } from '../components/Layout.jsx';
import { useToasts } from '../notifications.jsx';
import { behaviorLabel, behaviorOptions, riskTone, RISK_LEVELS } from '../constants/aiIncidents.js';
import { useToolUsage } from '../useToolUsage.js';

const defaultFrom = new Date(Date.now() - 1000 * 60 * 60 * 24 * 30).toISOString().slice(0, 10);

export default function IncidentLibrary() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const navigate = useNavigate();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pageMeta, setPageMeta] = useState({ page: 1, pageSize: 20, hasMore: false, nextPage: null });
  const [registers, setRegisters] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [filters, setFilters] = useState({
    from: defaultFrom,
    to: '',
    behaviorType: '',
    registerId: '',
    cameraId: '',
    risk: { HIGH: true, MEDIUM: true, LOW: true },
  });

  useToolUsage('incident_library');

  const enabledRisks = RISK_LEVELS.filter((r) => filters.risk[r.value]);
  const riskQuery = enabledRisks.length === 1 ? enabledRisks[0].value : '';

  const buildQuery = (pageValue = 1) => {
    const qs = new URLSearchParams();
    qs.set('page', pageValue);
    qs.set('limit', 50);
    if (filters.from) qs.set('from', filters.from);
    if (filters.to) qs.set('to', filters.to);
    if (filters.behaviorType) qs.set('behaviorType', filters.behaviorType);
    if (filters.registerId) qs.set('registerId', filters.registerId);
    if (filters.cameraId) qs.set('cameraId', filters.cameraId);
    if (riskQuery) qs.set('riskCategory', riskQuery);
    return qs.toString();
  };

  const loadIncidents = async (pageValue = 1, reset = true) => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const resp = await apiRequest(`/api/incidents?${buildQuery(pageValue)}`, { token: auth.token });
      const items = resp.items || [];
      setIncidents((prev) => (reset ? items : [...prev, ...items]));
      setPageMeta({
        page: resp.page || pageValue,
        pageSize: resp.pageSize || 50,
        hasMore: Boolean(resp.hasMore),
        nextPage: resp.nextPage || null,
      });
    } catch (err) {
      const msg = getErrorMessage(err, 'Could not load incidents');
      setError(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!auth?.token) return;
    apiRequest('/api/registers', { token: auth.token }).then(setRegisters);
    apiRequest('/api/cameras', { token: auth.token }).then(setCameras);
  }, [auth]);

  useEffect(() => {
    loadIncidents(1, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.from, filters.to, filters.behaviorType, filters.registerId, filters.cameraId, riskQuery]);

  const toggleRisk = (riskValue) => {
    setFilters((prev) => ({
      ...prev,
      risk: { ...prev.risk, [riskValue]: !prev.risk[riskValue] },
    }));
  };

  const openIncident = (incident) => {
    const params = new URLSearchParams();
    params.set('clipId', incident.suspiciousEventId || incident.id);
    params.set('tab', 'analysis');
    const start = Number(incident.startOffsetSeconds);
    const end = Number(incident.endOffsetSeconds);
    if (Number.isFinite(start)) {
      params.set('seekStart', start);
    }
    if (Number.isFinite(end)) {
      params.set('seekEnd', end);
    }
    if (incident.id) {
      params.set('incidentId', incident.id);
    }
    navigate(`/app/clips?${params.toString()}`);
  };

  return (
    <div className="stack">
      <Card title="Incident library" subtitle="AI-detected micro-incidents">
        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
          <select value={filters.behaviorType} onChange={(e) => setFilters({ ...filters, behaviorType: e.target.value })}>
            <option value="">All behaviors</option>
            {behaviorOptions.map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
          <select value={filters.registerId} onChange={(e) => setFilters({ ...filters, registerId: e.target.value })}>
            <option value="">All registers</option>
            {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select value={filters.cameraId} onChange={(e) => setFilters({ ...filters, cameraId: e.target.value })}>
            <option value="">All cameras</option>
            {cameras.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
          {RISK_LEVELS.map((risk) => (
            <button
              key={risk.value}
              className="btn btn-secondary"
              style={{ opacity: filters.risk[risk.value] ? 1 : 0.5 }}
              onClick={() => toggleRisk(risk.value)}
            >
              {risk.label}
            </button>
          ))}
          <button className="btn btn-secondary" onClick={() => loadIncidents(1, true)} disabled={loading}>
            Refresh
          </button>
        </div>

        {error && <Pill tone="warn">{error}</Pill>}
        {loading && <Spinner />}

        <Table
          columns={[
            { key: 'date', label: 'Date' },
            { key: 'range', label: 'Snippet' },
            { key: 'risk', label: 'Risk' },
            { key: 'behavior', label: 'Behavior' },
            { key: 'register', label: 'Register' },
            { key: 'camera', label: 'Camera' },
            { key: 'location', label: 'Location' },
            { key: 'action', label: 'Action' },
          ]}
          data={incidents.map((incident) => ({
            ...incident,
            date: new Date(incident.eventTimestamp || incident.createdAt || Date.now()).toLocaleString(),
            range: `${(incident.startOffsetSeconds ?? 0).toFixed(1)}s - ${(incident.endOffsetSeconds ?? ((incident.startOffsetSeconds ?? 0) + 6)).toFixed(1)}s`,
            risk: <Pill tone={riskTone(incident.riskCategory)}>{incident.riskCategory}</Pill>,
            behavior: incident.behaviorLabel || behaviorLabel(incident.behaviorType),
            register: incident.registerName || incident.registerId || 'Register',
            camera: incident.cameraName || incident.cameraId || 'Camera',
            location: incident.locationName || 'Location',
            action: (
              <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={() => openIncident(incident)}>View event</button>
                {incident.visionCustomerPresent !== undefined && (
                  <Pill tone={incident.visionCustomerPresent ? 'contrast' : 'warn'}>
                    {incident.visionCustomerPresent ? 'Customer present' : 'No customer'}
                  </Pill>
                )}
                {incident.visionCashVisible !== undefined && (
                  <Pill tone={incident.visionCashVisible ? 'contrast' : 'warn'}>
                    {incident.visionCashVisible ? 'Cash visible' : 'Cash not visible'}
                  </Pill>
                )}
                {incident.visionHandToPocketOrBody && (
                  <Pill tone="warn">Hand to pocket/body</Pill>
                )}
              </div>
            ),
          }))}
        />

        {!loading && !incidents.length && <p className="muted">No incidents match your filters yet.</p>}

        {pageMeta.hasMore && (
          <button
            className="btn btn-secondary"
            style={{ marginTop: '0.75rem' }}
            onClick={() => loadIncidents(pageMeta.nextPage || (pageMeta.page + 1), false)}
            disabled={loading}
          >
            Load more
          </button>
        )}
      </Card>
    </div>
  );
}
