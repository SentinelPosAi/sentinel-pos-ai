// Per-camera history timeline view.
import { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams, useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, ErrorBanner, Pill, Spinner, Table } from '../components/Layout.jsx';
import IncidentDetailPanel from '../components/IncidentDetailPanel.jsx';

const SEVERITY_TONE = {
  critical: 'critical',
  high: 'critical',
  medium: 'warn',
  low: 'contrast',
  info: 'contrast',
};

export default function CameraHistory() {
  const { cameraId } = useParams();
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [cursor, setCursor] = useState('0');
  const [hasMore, setHasMore] = useState(false);
  const [selectedIncidentId, setSelectedIncidentId] = useState('');

  const filters = useMemo(() => ({
    from: searchParams.get('from') || '',
    to: searchParams.get('to') || '',
    type: searchParams.get('type') || '',
    severity: searchParams.get('severity') || '',
  }), [searchParams]);

  const load = async (reset = false) => {
    if (!auth?.token || !cameraId) return;
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => { if (v) params.set(k, v); });
      params.set('limit', 50);
      params.set('cursor', reset ? '0' : cursor || '0');
      const data = await apiRequest(`/api/tenant/cameras/${cameraId}/history?${params.toString()}`, { token: auth.token });
      setItems((prev) => (reset ? (data.items || []) : [...prev, ...(data.items || [])]));
      setHasMore(Boolean(data?.hasMore));
      setCursor(data?.nextCursor || null);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load camera history'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setCursor('0');
    load(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, auth?.token, cameraId]);

  const rows = (items || []).map((item) => ({
    ...item,
    timestamp: item.timestamp ? new Date(item.timestamp).toLocaleString() : '',
    typeDisplay: item.type || 'event',
    severityDisplay: item.severity || 'info',
    actions: (
      <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
        {item.relatedIds?.incidentId && (
          <button className="btn btn-secondary" onClick={() => setSelectedIncidentId(item.relatedIds.incidentId)}>
            View incident
          </button>
        )}
        <button className="btn btn-secondary" onClick={() => navigate('/app/timeline')}>
          Timeline
        </button>
      </div>
    ),
  }));

  return (
    <div className="stack">
      <Card title="Camera History" subtitle={`Camera ${cameraId}`}>
        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <input type="date" value={filters.from} onChange={(e) => setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (e.target.value) next.set('from', e.target.value); else next.delete('from');
            return next;
          })}
          />
          <input type="date" value={filters.to} onChange={(e) => setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (e.target.value) next.set('to', e.target.value); else next.delete('to');
            return next;
          })}
          />
          <select value={filters.type} onChange={(e) => setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (e.target.value) next.set('type', e.target.value); else next.delete('type');
            return next;
          })}
          >
            <option value="">All types</option>
            <option value="alert">Alerts</option>
            <option value="incident">Incidents</option>
            <option value="analyze_run">Analyze</option>
            <option value="notification">Notifications</option>
          </select>
          <select value={filters.severity} onChange={(e) => setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            if (e.target.value) next.set('severity', e.target.value); else next.delete('severity');
            return next;
          })}
          >
            <option value="">All severity</option>
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="critical">Critical</option>
          </select>
        </div>

        {error && <ErrorBanner message={error} />}
        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Spinner />
            <p className="muted">Loading history…</p>
          </div>
        )}

        <Table
          columns={[
            { key: 'timestamp', label: 'Time' },
            { key: 'typeDisplay', label: 'Type' },
            { key: 'severityDisplay', label: 'Severity' },
            { key: 'title', label: 'Title' },
            { key: 'summary', label: 'Summary' },
            { key: 'actions', label: 'Actions' },
          ]}
          data={rows.map((r) => ({
            ...r,
            typeDisplay: <Pill tone="contrast">{r.typeDisplay}</Pill>,
            severityDisplay: <Pill tone={SEVERITY_TONE[r.severityDisplay] || 'contrast'}>{r.severityDisplay}</Pill>,
          }))}
        />
        {hasMore && (
          <button className="btn btn-secondary" style={{ marginTop: '0.5rem' }} onClick={() => load(false)}>
            Load more
          </button>
        )}
      </Card>
      {selectedIncidentId && (
        <IncidentDetailPanel
          incidentId={selectedIncidentId}
          onClose={() => setSelectedIncidentId('')}
          onStatusChange={(updated) => {
            if (!updated?.id) return;
            setItems((prev) => prev.map((i) => (i.relatedIds?.incidentId === updated.id ? { ...i, incidentStatus: updated.status } : i)));
          }}
        />
      )}
    </div>
  );
}
