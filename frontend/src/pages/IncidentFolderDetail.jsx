import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Card, ErrorBanner, Pill, Spinner } from '../components/Layout.jsx';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { riskTone } from '../constants/aiIncidents.js';
import { useToasts } from '../notifications.jsx';
import { createDeletionRequest } from '../api/deletionRequests.js';

const INCIDENT_FOLDERS_ENABLED = import.meta.env.VITE_ENABLE_INCIDENT_FOLDERS === 'true';

const formatTimeRange = (start, end) => {
  const fmt = (val) => {
    if (!Number.isFinite(val)) return '--:--';
    const minutes = Math.floor(val / 60);
    const seconds = (val % 60).toFixed(1).padStart(4, '0');
    return `${minutes}:${seconds}`;
  };
  return `${fmt(start)} - ${fmt(end)}`;
};

export default function IncidentFolderDetail() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const { folderId } = useParams();
  const navigate = useNavigate();
  const videoRef = useRef(null);
  const userRole = (auth?.user?.role || '').toLowerCase();
  const canManageEvidence = userRole === 'owner' || userRole === 'manager';
  const [folder, setFolder] = useState(null);
  const [items, setItems] = useState([]);
  const [clipUrl, setClipUrl] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [flagging, setFlagging] = useState(false);
  const [exporting, setExporting] = useState('');
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [requestReason, setRequestReason] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);

  useEffect(() => {
    if (!INCIDENT_FOLDERS_ENABLED) {
      navigate('/app/incidents', { replace: true });
    }
  }, [navigate]);

  const fetchFolder = async () => {
    if (!auth?.token || !folderId) return;
    setLoading(true);
    setError('');
    try {
      const resp = await apiRequest(`/api/tenant/incident-folders/${folderId}`, { token: auth.token });
      setFolder(resp.folder || null);
      setItems(resp.items || []);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load incident folder'));
    } finally {
      setLoading(false);
    }
  };

  const fetchClip = async (clipId) => {
    if (!clipId || !auth?.token) return;
    try {
      const resp = await apiRequest(`/api/clips/${clipId}/url`, { token: auth.token });
      const streamUrl = `/api/clips/${clipId}/stream`;
      setClipUrl({
        ...resp,
        videoUrl: resp?.videoUrl || streamUrl,
        thumbnailUrl: resp?.thumbnailUrl || resp?.previewUrl,
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load clip URL'));
    }
  };

  useEffect(() => {
    fetchFolder();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, folderId]);

  useEffect(() => {
    if (folder?.clipId) fetchClip(folder.clipId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [folder?.clipId, auth?.token]);

  const itemsList = Array.isArray(items) ? items : [];

  const sortedItems = useMemo(() => {
    return [...itemsList].sort((a, b) => {
      const aStart = Number.isFinite(a.startTimeSeconds) ? a.startTimeSeconds : 0;
      const bStart = Number.isFinite(b.startTimeSeconds) ? b.startTimeSeconds : 0;
      return aStart - bStart;
    });
  }, [itemsList]);

  const handleSeek = (startSeconds) => {
    if (!videoRef.current || !Number.isFinite(startSeconds)) return;
    try {
      videoRef.current.currentTime = startSeconds;
      videoRef.current.pause();
    } catch (_err) {
      /* ignore */
    }
  };

  const flagFolder = async (isFlagged) => {
    if (!folder) return;
    setFlagging(true);
    try {
      const note = isFlagged ? (window.prompt('Optional note for flagging this folder?', folder.flagNote || '') || null) : null;
      const resp = await apiRequest(`/api/tenant/incident-folders/${folder.id}/flag`, {
        method: 'PATCH',
        token: auth.token,
        body: { isFlagged, note },
      });
      setFolder(resp.folder || folder);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update folder flag'));
    } finally {
      setFlagging(false);
    }
  };

  const flagItem = async (itemId, isFlagged) => {
    setFlagging(true);
    try {
      const note = isFlagged ? (window.prompt('Optional note for this incident?', '') || null) : null;
      const resp = await apiRequest(`/api/tenant/incident-items/${itemId}/flag`, {
        method: 'PATCH',
        token: auth.token,
        body: { isFlagged, note },
      });
      const updatedItem = resp.item || null;
      const updatedFolder = resp.folder || null;
      if (updatedItem) {
        setItems((prev) => prev.map((i) => (i.id === updatedItem.id ? { ...i, ...updatedItem } : i)));
      }
      if (updatedFolder) {
        setFolder((prev) => ({ ...(prev || {}), ...updatedFolder }));
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update incident flag'));
    } finally {
      setFlagging(false);
    }
  };

  const downloadExport = async (format) => {
    if (!folder || !auth?.token) return;
    setExporting(format);
    try {
      const endpoint = `/api/tenant/incident-folders/${folder.id}/export/${format}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${auth.token}` },
      });
      if (!res.ok) throw new Error(`Export failed (${res.status})`);
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match ? match[1] : `Sentinel_Evidence_${folder.id}.${format === 'pdf' ? 'pdf' : format === 'zip' ? 'zip' : 'bin'}`;
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(getErrorMessage(err, 'Export failed. Please try again.'));
    } finally {
      setExporting('');
    }
  };

  const submitDeletionRequest = async () => {
    if (!folder || !auth?.token) return;
    setRequestBusy(true);
    setError('');
    try {
      await createDeletionRequest({
        targetType: 'INCIDENT_FOLDER',
        targetId: folder.id,
        reason: requestReason || undefined,
        token: auth.token,
      });
      addToast({ title: 'Request submitted', body: 'Deletion request has been submitted.' });
      setRequestModalOpen(false);
      setRequestReason('');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not submit deletion request'));
    } finally {
      setRequestBusy(false);
    }
  };

  const formatDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString();
  };

  if (!INCIDENT_FOLDERS_ENABLED) {
    return null;
  }

  return (
    <div className="stack">
      <Card
        title="Incident folder"
        subtitle={folder ? `${folder.incidentCount || 0} incidents - ${folder.behaviorSummary?.join(', ') || 'Behaviors'}` : 'Loading...'}
      >
        {error && <ErrorBanner message={error} />}
        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Spinner />
            <p className="muted">Loading incident folder...</p>
          </div>
        )}

        {folder && (
          <div className="stack" style={{ gap: '1rem' }}>
            <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="stack-compact">
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <Pill tone={riskTone(folder.highestRiskLevel || 'LOW')}>{folder.highestRiskLevel || 'LOW'}</Pill>
                  <Pill tone="contrast">{folder.incidentCount || 0} incidents</Pill>
                  <Pill tone="contrast">{folder.reviewStatus || 'NEW'}</Pill>
                  {folder.isFlagged && <Pill tone="warn">Flagged</Pill>}
                </div>
                <p className="muted" style={{ margin: 0 }}>
                  Camera: {folder.cameraName || folder.cameraId || 'Unknown'} / Register: {folder.registerName || folder.registerId || 'Unknown'}
                </p>
                <p className="muted" style={{ margin: 0 }}>
                  Location: {folder.locationName || 'Unknown'} / Analyzed: {formatDate(folder.createdAt || folder.flaggedAt)}
                </p>
                {folder.isFlagged && (
                  <p className="muted" style={{ margin: 0 }}>
                    Flagged: {formatDate(folder.flaggedAt)} {folder.flaggedByUserId ? `/ by ${folder.flaggedByUserId}` : ''} {folder.flagNote ? `/ ${folder.flagNote}` : ''}
                  </p>
                )}
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" type="button" onClick={() => navigate('/app/incidents')}>Back</button>
                {canManageEvidence && (
                  <>
                    <button className="btn" type="button" onClick={() => flagFolder(!folder.isFlagged)} disabled={flagging}>
                      {folder.isFlagged ? 'Unflag folder' : 'Flag folder'}
                    </button>
                    <button className="btn btn-secondary" type="button" onClick={() => setRequestModalOpen(true)} disabled={requestBusy}>
                      Request deletion
                    </button>
                    {folder.isFlagged && (
                      <details>
                        <summary style={{ cursor: 'pointer' }}>
                          Export {exporting ? `(Generating ${exporting}...)` : ''}
                        </summary>
                        <div className="stack-compact" style={{ marginTop: '0.35rem' }}>
                          <button className="btn btn-secondary" type="button" disabled={Boolean(exporting)} onClick={() => downloadExport('pdf')}>Export PDF</button>
                          <button className="btn btn-secondary" type="button" disabled={Boolean(exporting)} onClick={() => downloadExport('zip')}>Export ZIP</button>
                        </div>
                      </details>
                    )}
                  </>
                )}
              </div>
            </div>

            <div className="card" style={{ padding: '0.75rem' }}>
              <div style={{ aspectRatio: '16 / 9', background: 'black', borderRadius: 8, overflow: 'hidden' }}>
                {clipUrl?.videoUrl ? (
                  <video
                    ref={videoRef}
                    src={clipUrl.videoUrl}
                    poster={clipUrl.thumbnailUrl || folder.thumbnailUrl}
                    controls
                    preload="metadata"
                    style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                  />
                ) : (
                  <div style={{ color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100%' }}>
                    No clip available
                  </div>
                )}
              </div>
            </div>

            <div className="stack" style={{ gap: '0.65rem' }}>
              <h4 style={{ margin: 0 }}>Incident timeline</h4>
              {sortedItems.map((item) => (
                <div key={item.id} className="card" style={{ padding: '0.75rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <div className="stack-compact">
                      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                        <Pill tone={riskTone(item.riskLevel || 'LOW')}>{item.riskLevel || 'LOW'}</Pill>
                        <span className="eyebrow">{item.type}</span>
                        {item.isFlagged && <Pill tone="warn">Flagged</Pill>}
                      </div>
                      <p className="muted" style={{ margin: 0 }}>{formatTimeRange(item.startTimeSeconds, item.endTimeSeconds)}</p>
                      {item.aiReasoningSummary && <p className="muted" style={{ margin: 0 }}>{item.aiReasoningSummary}</p>}
                      {Number.isFinite(item.confidencePercent) && <p className="muted" style={{ margin: 0 }}>Confidence: {Math.round(item.confidencePercent)}%</p>}
                    </div>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      <button className="btn btn-secondary" type="button" onClick={() => handleSeek(item.startTimeSeconds)}>View snippet</button>
                      <button className="btn btn-secondary" type="button" onClick={() => setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: 'REVIEWED' } : i)))}>Mark reviewed</button>
                      <button className="btn btn-secondary" type="button" onClick={() => setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, status: 'DISMISSED' } : i)))}>Dismiss</button>
                      {canManageEvidence && (
                        <button className="btn" type="button" onClick={() => flagItem(item.id, !item.isFlagged)} disabled={flagging}>
                          {item.isFlagged ? 'Unflag' : 'Flag'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
              {!sortedItems.length && (
                <div className="card" style={{ padding: '0.75rem' }}>
                  <p className="eyebrow" style={{ marginTop: 0 }}>No incidents were detected in this clip.</p>
                  <p className="muted" style={{ margin: 0 }}>The AI analyzed this video but did not find actionable events.</p>
                </div>
              )}
            </div>
          </div>
        )}
        {!loading && !error && !folder && (
          <div className="card" style={{ padding: '0.75rem' }}>
            <p className="eyebrow" style={{ marginTop: 0 }}>Folder not found</p>
            <p className="muted" style={{ margin: 0 }}>We could not load this incident folder. Please return to Incidents.</p>
            <div style={{ marginTop: '0.5rem' }}>
              <button className="btn btn-secondary" type="button" onClick={() => navigate('/app/incidents')}>Back to Incidents</button>
            </div>
          </div>
        )}
      </Card>

      {requestModalOpen && (
        <div
          className="modal-backdrop"
          onClick={() => { if (!requestBusy) setRequestModalOpen(false); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 20 }}
        >
          <div
            className="card"
            style={{ maxWidth: 480, margin: '15vh auto', padding: '1rem', background: '#0f172a', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h4 style={{ marginTop: 0 }}>Request deletion</h4>
            <p className="muted" style={{ marginTop: 0 }}>Optionally add a reason for deleting this incident folder.</p>
            <textarea
              rows={4}
              value={requestReason}
              onChange={(e) => setRequestReason(e.target.value)}
              style={{ width: '100%', background: 'rgba(255,255,255,0.04)', color: '#fff', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 8, padding: '0.5rem' }}
              placeholder="Reason (optional)"
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.75rem' }}>
              <button className="btn btn-secondary" type="button" onClick={() => setRequestModalOpen(false)} disabled={requestBusy}>Cancel</button>
              <button className="btn" type="button" onClick={submitDeletionRequest} disabled={requestBusy}>{requestBusy ? 'Submitting...' : 'Submit request'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
