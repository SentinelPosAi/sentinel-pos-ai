// Tenant incident detail panel: review status, notes, and play snippet/full clip.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, ErrorBanner, Pill, Spinner } from './Layout.jsx';
import { formatNotificationDecision } from '../utils/notificationText.js';

const STATUS_TONE = {
  NEW: 'contrast',
  IN_REVIEW: 'warn',
  RESOLVED: 'contrast',
  ESCALATED: 'critical',
};

const tierTone = (tier) => {
  if (tier === 'CRITICAL') return 'critical';
  if (tier === 'REVIEW') return 'warn';
  return 'contrast';
};

export default function IncidentDetailPanel({ incidentId, onClose, onStatusChange }) {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [incident, setIncident] = useState(null);
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [noteText, setNoteText] = useState('');
  const [saving, setSaving] = useState(false);

  const loadIncident = async () => {
    if (!incidentId || !auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/tenant/incidents/${incidentId}`, { token: auth.token });
      setIncident(data?.incident || null);
      setNotes(data?.notes || []);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load incident'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIncident();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incidentId, auth?.token]);

  const updateStatus = async (status) => {
    if (!incident) return;
    setSaving(true);
    setError('');
    try {
      const resp = await apiRequest(`/api/tenant/incidents/${incident.id}/status`, {
        method: 'PATCH',
        token: auth.token,
        body: { status },
      });
      const updated = resp?.incident || { ...incident, status };
      setIncident(updated);
      if (onStatusChange) onStatusChange(updated);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to update status'));
    } finally {
      setSaving(false);
    }
  };

  const addNote = async () => {
    if (!incident || !noteText.trim()) return;
    setSaving(true);
    setError('');
    try {
      const resp = await apiRequest(`/api/tenant/incidents/${incident.id}/notes`, {
        method: 'POST',
        token: auth.token,
        body: { text: noteText.trim() },
      });
      setNotes(resp?.notes || []);
      setNoteText('');
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to add note'));
    } finally {
      setSaving(false);
    }
  };

  const navigateToClip = (snippetOnly = true) => {
    if (!incident) return;
    const qs = new URLSearchParams();
    if (incident.clipId) qs.set('clipId', incident.clipId);
    if (incident.analysisId) qs.set('analysisId', incident.analysisId);
    if (incident.id) qs.set('incidentId', incident.id);
    if (incident.behaviorType) qs.set('behaviorType', incident.behaviorType);
    if (quality?.tier) qs.set('tier', quality.tier);
    if (quality?.correlationGroupId) qs.set('correlationGroupId', quality.correlationGroupId);
    if (snippetOnly && incident.incidentStartSeconds !== undefined && incident.incidentStartSeconds !== null) {
      qs.set('seekStart', incident.incidentStartSeconds);
    }
    if (snippetOnly && incident.incidentEndSeconds !== undefined && incident.incidentEndSeconds !== null) {
      qs.set('seekEnd', incident.incidentEndSeconds);
    }
    navigate(`/app/clips?${qs.toString()}`);
  };

  const navigateToMemberSnippet = (member) => {
    if (!member) return;
    const clipId = member.clipId || incident?.clipId;
    if (!clipId) return;
    const qs = new URLSearchParams();
    qs.set('clipId', clipId);
    if (incident?.analysisId) qs.set('analysisId', incident.analysisId);
    if (member.incidentId) {
      qs.set('incidentId', member.incidentId);
    } else if (incident?.id) {
      qs.set('incidentId', incident.id);
    }
    if (member.behaviorType) qs.set('behaviorType', member.behaviorType);
    if (member.tier || member.quality?.tier) qs.set('tier', member.tier || member.quality?.tier);
    if (quality?.correlationGroupId || member.correlationGroupId) qs.set('correlationGroupId', member.correlationGroupId || quality?.correlationGroupId);
    if (member.start !== undefined && member.start !== null) qs.set('seekStart', member.start);
    if (member.end !== undefined && member.end !== null) qs.set('seekEnd', member.end);
    if (member.behaviorType) qs.set('behaviorType', member.behaviorType);
    navigate(`/app/clips?${qs.toString()}`);
  };

  const renderStatus = () => {
    const status = incident?.status || 'NEW';
    return <Pill tone={STATUS_TONE[status] || 'contrast'}>{status}</Pill>;
  };

  const quality = incident?.evidence?.quality || incident?.quality || incident?.metadata?.quality || null;
  const notificationDecision = incident?.notificationDecision || null;
  const friendlyDecision = notificationDecision ? formatNotificationDecision(notificationDecision) : null;
  const correlation = incident?.evidence?.correlation || incident?.metadata?.correlation || null;
  const correlationBehaviors = Array.isArray(correlation?.behaviors) ? correlation.behaviors : [];
  const isCorrelated = incident?.behaviorType === 'CORRELATED_RISK' || quality?.correlated || Boolean(correlation);

  const renderWhyFlagged = () => {
    const evidence = incident?.evidence || incident?.metadata || {};
    const cues = Array.isArray(evidence?.matchedCues) ? evidence.matchedCues.filter(Boolean) : [];
    const notesRaw = evidence?.notes;
    const notes = Array.isArray(notesRaw) ? notesRaw.filter(Boolean) : (notesRaw ? [notesRaw] : []);
    const hasCues = cues.length > 0;
    const hasNotes = notes.length > 0;
    return (
      <div style={{ marginTop: '0.75rem' }}>
        <h4 style={{ margin: '0 0 0.25rem 0' }}>Why flagged</h4>
        {hasCues && (
          <ul className="muted" style={{ margin: '0.15rem 0 0.35rem 1rem' }}>
            {cues.slice(0, 3).map((c, idx) => <li key={`${c}-${idx}`}>{c}</li>)}
          </ul>
        )}
        {hasNotes && !hasCues && (
          <p className="muted" style={{ margin: '0.15rem 0' }}>{notes[0]}</p>
        )}
        {!hasCues && !hasNotes && <p className="muted" style={{ margin: 0 }}>Flagged by AI review.</p>}
      </div>
    );
  };

  const renderCorrelationSection = () => {
    if (!isCorrelated) return null;
    return (
      <div style={{ marginTop: '0.75rem' }}>
        <h4 style={{ margin: '0 0 0.35rem 0' }}>Signals in this escalation</h4>
        {correlationBehaviors.length === 0 && <p className="muted">No correlation details available.</p>}
        {correlationBehaviors.length > 0 && (
          <div className="stack">
            {correlationBehaviors.map((b, idx) => {
              const tier = b.tier || b.quality?.tier;
              const confidence = b.effectiveConfidence ?? b.confidence;
              const risk = b.effectiveRiskScore ?? b.riskScore;
              const start = b.start ?? b.incidentStartSeconds;
              const end = b.end ?? b.incidentEndSeconds;
              const clipRef = b.clipId || incident?.clipId;
              return (
                <div key={b.id || `${b.behaviorType || 'behavior'}-${idx}`} className="card" style={{ padding: '0.5rem' }}>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>{b.behaviorLabel || b.behaviorType || 'Behavior'}</strong>
                    {tier && <Pill tone={tierTone(tier)}>{tier}</Pill>}
                    {confidence !== undefined && confidence !== null && (
                      <Pill tone="contrast">Conf: {Math.round(confidence * 100)}%</Pill>
                    )}
                    {risk !== undefined && risk !== null && (
                      <Pill tone="contrast">Risk: {risk}</Pill>
                    )}
                  </div>
                  <p className="muted" style={{ margin: '0.25rem 0' }}>
                    {start !== undefined && start !== null && end !== undefined && end !== null
                      ? `Window: ${start}s to ${end}s`
                      : 'Window not available'}
                  </p>
                  {clipRef ? (
                    <button className="btn btn-secondary" onClick={() => navigateToMemberSnippet({ ...b, clipId: clipRef, start, end })}>
                      Play this signal
                    </button>
                  ) : (
                    <p className="muted" style={{ margin: 0 }}>Missing clip reference for deep-link</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <Card title="Incident detail" subtitle="Review status, notes, and playback">
      {loading && (
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <Spinner />
          <p className="muted">Loading incident...</p>
        </div>
      )}
      {error && <ErrorBanner message={error} />}
      {!loading && incident && (
        <>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
            {renderStatus()}
            {incident.riskLevel && <Pill tone="critical">{incident.riskLevel}</Pill>}
            {quality?.tier && <Pill tone={tierTone(quality.tier)}>{quality.tier}</Pill>}
            {incident.behaviorType && <Pill tone="contrast">{incident.behaviorType}</Pill>}
            {incident.riskScore !== undefined && incident.riskScore !== null && (
              <Pill tone="contrast">Risk score: {incident.riskScore}</Pill>
            )}
            {quality?.suppressed && <Pill tone="contrast">SUPPRESSED</Pill>}
            {quality?.mutedByCorrelation && <Pill tone="contrast">CORRELATED MEMBER</Pill>}
          </div>
          <p style={{ marginTop: '0.35rem' }}><strong>{incident.summary}</strong></p>
          {notificationDecision && (
            <div className="muted" style={{ margin: '0.15rem 0' }}>
              <strong>Notifications:</strong> {friendlyDecision?.label || '—'}
              {friendlyDecision?.detail ? <span style={{ marginLeft: '0.35rem' }}>{friendlyDecision.detail}</span> : null}
            </div>
          )}
          <p className="muted">
            {incident.locationName || 'Unknown location'} | {incident.cameraName || incident.cameraId || 'Camera'} |
            {' '}
            {incident.occurredAt ? new Date(incident.occurredAt).toLocaleString() : 'Unknown time'}
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
            <button className="btn" onClick={() => updateStatus('IN_REVIEW')} disabled={saving}>Mark in review</button>
            <button className="btn btn-secondary" onClick={() => updateStatus('RESOLVED')} disabled={saving}>Resolve</button>
            <button className="btn btn-secondary" onClick={() => updateStatus('ESCALATED')} disabled={saving}>Escalate</button>
            <button className="btn btn-secondary" onClick={() => navigateToClip(true)}>
              Play incident snippet
            </button>
            <button className="btn btn-secondary" onClick={() => navigateToClip(false)}>
              Play full clip
            </button>
          </div>

          {renderCorrelationSection()}
          {renderWhyFlagged()}

          <div style={{ marginTop: '0.75rem' }}>
            <h4 style={{ margin: '0 0 0.25rem 0' }}>Notes</h4>
            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
              <input
                type="text"
                placeholder="Add note"
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                style={{ flex: 1 }}
              />
              <button className="btn btn-secondary" onClick={addNote} disabled={saving || !noteText.trim()}>
                Add
              </button>
            </div>
            {notes.length === 0 && <p className="muted">No notes yet.</p>}
            <div className="stack">
              {notes.map((n) => (
                <div key={n.id} className="card" style={{ padding: '0.5rem' }}>
                  <p style={{ margin: 0 }}>{n.text}</p>
                  <p className="muted" style={{ margin: 0 }}>
                    {n.createdAt ? new Date(n.createdAt).toLocaleString() : ''}{n.userId ? ` | ${n.userId}` : ''}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
      <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
        <button className="btn btn-secondary" onClick={onClose}>Close</button>
      </div>
    </Card>
  );
}
