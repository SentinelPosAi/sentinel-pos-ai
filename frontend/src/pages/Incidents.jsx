// Tenant Incidents Portal: lists AI-detected incidents and deep-links into clip snippet playback.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  Card, ErrorBanner, Pill, Spinner, Table,
} from '../components/Layout.jsx';
import IncidentDetailPanel from '../components/IncidentDetailPanel.jsx';
import { formatNotificationDecision } from '../utils/notificationText.js';

const RISK_OPTIONS = ['', 'LOW', 'MEDIUM', 'HIGH'];
const STATUS_OPTIONS = ['', 'NEW', 'IN_REVIEW', 'RESOLVED', 'ESCALATED'];
const SOURCE_OPTIONS = ['', 'POS_EVENT', 'CAMERA_DETECTION', 'MANUAL'];
const STATUS_TONE = {
  NEW: 'contrast',
  IN_REVIEW: 'warn',
  RESOLVED: 'contrast',
  ESCALATED: 'critical',
};

export default function Incidents() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedIncidentId, setSelectedIncidentId] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [showNoise, setShowNoise] = useState(false);
  const [showSuppressed, setShowSuppressed] = useState(false);
  const [showCorrelatedMembers, setShowCorrelatedMembers] = useState(false);
  const [filters, setFilters] = useState({
    riskLevel: '',
    status: '',
    sourceType: '',
    from: '',
    to: '',
  });

  const fetchIncidents = async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      Object.entries(filters).forEach(([k, v]) => {
        if (v) params.set(k, v);
      });
      params.set('page', page);
      const data = await apiRequest(`/api/tenant/incidents?${params.toString()}`, { token: auth.token });
      const list = Array.isArray(data) ? data : (Array.isArray(data?.items) ? data.items : []);
      setIncidents((prev) => (page > 1 ? [...prev, ...list] : list));
      setHasMore(Boolean(data?.hasMore));
    } catch (err) {
      if (err?.status === 403) {
        setError('You do not have access to incidents. Please check your permissions.');
      } else {
        setError(getErrorMessage(err, 'Unable to load incidents'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setPage(1);
  }, [filters]);

  useEffect(() => {
    if (auth?.token) fetchIncidents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, page]);

  const riskTone = (value) => {
    const v = String(value || '').toUpperCase();
    if (v === 'HIGH') return 'critical';
    if (v === 'MEDIUM') return 'warn';
    if (v === 'LOW') return 'contrast';
    return 'contrast';
  };

  const filterIncidents = (items) => {
    return items.filter((inc) => {
      const q = inc?.evidence?.quality || inc?.quality || inc?.metadata?.quality || null;
      const tier = q?.tier;
      const suppressed = !!q?.suppressed;
      const muted = !!q?.mutedByCorrelation;
      const behaviorType = inc?.behaviorType;
      if (behaviorType === 'CORRELATED_RISK') return true;
      if (!showSuppressed && suppressed) return false;
      if (!showCorrelatedMembers && muted) return false;
      if (!showNoise && tier === 'NOISE') return false;
      return true;
    });
  };

  const filteredIncidents = useMemo(
    () => filterIncidents(incidents),
    [incidents, showNoise, showSuppressed, showCorrelatedMembers],
  );

  const qualityBadge = (inc) => {
    const q = inc?.evidence?.quality || inc?.quality || inc?.metadata?.quality || null;
    if (!q || !q.tier) return null;
    const tone = q.tier === 'CRITICAL' ? 'critical' : (q.tier === 'REVIEW' ? 'warn' : 'contrast');
    return <Pill tone={tone}>{q.tier}</Pill>;
  };

  const notificationHint = (inc) => {
    if (!inc?.notificationDecision) return null;
    const friendly = formatNotificationDecision(inc.notificationDecision);
    let icon = '🚫';
    if (inc.notificationDecision.shouldNotify && inc.notificationDecision.urgency === 'IMMEDIATE') icon = '🔔';
    else if (inc.notificationDecision.shouldNotify && inc.notificationDecision.urgency === 'DIGEST') icon = '🕓';
    const title = `${friendly.label}${friendly.detail ? ` — ${friendly.detail}` : ''}`;
    return (
      <span aria-label={friendly.label} title={title} style={{ fontSize: '0.9rem' }}>
        {icon}
      </span>
    );
  };

  const secondaryBadges = (inc) => {
    const q = inc?.evidence?.quality || inc?.quality || inc?.metadata?.quality || null;
    const tags = [];
    if (q?.suppressed) tags.push(<Pill key="suppressed" tone="contrast">SUPPRESSED</Pill>);
    if (q?.mutedByCorrelation) tags.push(<Pill key="correlated" tone="contrast">CORRELATED MEMBER</Pill>);
    return tags.length ? <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>{tags}</div> : null;
  };

  const rows = useMemo(
    () => filteredIncidents.map((inc) => {
      const correlation = inc?.evidence?.correlation || inc?.metadata?.correlation;
      const isCorrelated = inc.behaviorType === "CORRELATED_RISK" || Boolean(correlation);
      const behaviors = correlation?.behaviors || [];
      const count = behaviors.length;
      const start = inc.incidentStartSeconds ?? (count ? Math.min(...behaviors.map((b) => b.start ?? 0)) : null);
      const end = inc.incidentEndSeconds ?? (count ? Math.max(...behaviors.map((b) => b.end ?? 0)) : null);
      const summaryText = isCorrelated ? "Escalated Risk (Multiple Signals)" : (inc.summary || "AI incident");
      const subText = isCorrelated && start !== null && end !== null ? `${count || 0} signals | ${start}s to ${end}s` : null;
      return {
        ...inc,
        risk: (
          <div className="stack-compact">
            <Pill tone={riskTone(inc.riskLevel || inc.riskCategory)}>{inc.riskLevel || inc.riskCategory || "UNKNOWN"}</Pill>
            {qualityBadge(inc)}
            {isCorrelated && <Pill tone="critical">CORRELATED</Pill>}
            {notificationHint(inc)}
          </div>
        ),
        statusDisplay: <Pill tone={STATUS_TONE[inc.status] || "contrast"}>{inc.status || "NEW"}</Pill>,
        occurred: inc.occurredAt ? new Date(inc.occurredAt).toLocaleString() : "",
        camera: inc.cameraName || inc.cameraId || "Camera",
        location: inc.locationName || "Unknown",
        summary: (
          <div className="stack-compact">
            <span>{summaryText}</span>
            {subText && <span className="muted">{subText}</span>}
            {secondaryBadges(inc)}
          </div>
        ),
        actions: (
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <button className="btn btn-secondary" onClick={() => setSelectedIncidentId(inc.id)}>View</button>
            <button
              className="btn btn-secondary"
              onClick={() => {
                const qs = new URLSearchParams();
                const clipId = inc.clipId
                  || inc.suspiciousEventId
                  || inc.sourceClipId
                  || inc.metadata?.clipId
                  || inc.clip?.id
                  || inc.evidence?.clipId;
                if (clipId) qs.set("clipId", clipId);
                if (inc.analysisId) qs.set("analysisId", inc.analysisId);
                if (inc.id) qs.set("incidentId", inc.id);
                if (inc.behaviorType) qs.set("behaviorType", inc.behaviorType);
                const q = inc?.evidence?.quality || inc?.quality || inc?.metadata?.quality || null;
                if (q?.tier) qs.set("tier", q.tier);
                if (q?.correlationGroupId) qs.set("correlationGroupId", q.correlationGroupId);
                if (start !== undefined && start !== null) qs.set("seekStart", start);
                if (end !== undefined && end !== null) qs.set("seekEnd", end);
                navigate(`/app/clips?${qs.toString()}`);
              }}
            >
              Review incident
            </button>
          </div>
        ),
      };
    }),
    [filteredIncidents, navigate],
  );

  return (
    <div className="stack">
      <Card title="Incidents" subtitle="AI-detected suspicious activity across POS and cameras">
        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <select value={filters.riskLevel} onChange={(e) => setFilters((f) => ({ ...f, riskLevel: e.target.value }))}>
            {RISK_OPTIONS.map((opt) => <option key={opt || 'all'} value={opt}>{opt || 'All risks'}</option>)}
          </select>
          <select value={filters.status} onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            {STATUS_OPTIONS.map((opt) => <option key={opt || 'all'} value={opt}>{opt || 'All statuses'}</option>)}
          </select>
          <select value={filters.sourceType} onChange={(e) => setFilters((f) => ({ ...f, sourceType: e.target.value }))}>
            {SOURCE_OPTIONS.map((opt) => <option key={opt || 'all'} value={opt}>{opt || 'All sources'}</option>)}
          </select>
          <input type="date" value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
          <input type="date" value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
        </div>

        {error && (
          <div style={{ marginBottom: '0.5rem' }}>
            <ErrorBanner message={error} />
            <button className="btn btn-secondary" style={{ marginTop: '0.35rem' }} onClick={fetchIncidents}>
              Retry
            </button>
          </div>
        )}
        <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', justifyContent: 'flex-start', marginBottom: '0.5rem', flexWrap: 'wrap' }}>
          <div className="inline-form" style={{ gap: '0.35rem', alignItems: 'center' }}>
            <label><input type="checkbox" checked={showNoise} onChange={(e) => setShowNoise(e.target.checked)} /> Show noise</label>
            <label><input type="checkbox" checked={showSuppressed} onChange={(e) => setShowSuppressed(e.target.checked)} /> Show suppressed</label>
            <label><input type="checkbox" checked={showCorrelatedMembers} onChange={(e) => setShowCorrelatedMembers(e.target.checked)} /> Show correlated members</label>
          </div>
          <span className="muted">
            {(!showNoise && !showSuppressed && !showCorrelatedMembers)
              ? 'Default view: Review & Critical only'
              : `Showing${showNoise ? ' noise' : ''}${showSuppressed ? ' + suppressed' : ''}${showCorrelatedMembers ? ' + correlated members' : ''}`}
          </span>
        </div>

        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
            <Spinner />
            <p className="muted">Loading incidents...</p>
          </div>
        )}
        {!loading && filteredIncidents.length === 0 && <p className="muted">No incidents found.</p>}

        {filteredIncidents.length > 0 && (
          <Table
            columns={[
              { key: 'risk', label: 'Risk' },
              { key: 'statusDisplay', label: 'Status' },
              { key: 'summary', label: 'Summary' },
              { key: 'camera', label: 'Camera' },
              { key: 'location', label: 'Location' },
              { key: 'occurred', label: 'Occurred at' },
              { key: 'actions', label: 'Actions' },
            ]}
            data={rows}
          />
        )}
        {hasMore && (
          <button className="btn btn-secondary" style={{ marginTop: '0.5rem' }} onClick={() => setPage((p) => p + 1)}>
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
            setIncidents((prev) => prev.map((i) => (i.id === updated.id ? { ...i, ...updated } : i)));
          }}
        />
      )}
    </div>
  );
}
