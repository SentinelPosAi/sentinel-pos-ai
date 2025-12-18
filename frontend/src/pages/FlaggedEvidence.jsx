import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, ErrorBanner, Pill, Spinner } from '../components/Layout.jsx';
import VideoPreviewCard from '../components/VideoPreviewCard.jsx';

const INCIDENT_FOLDERS_ENABLED = import.meta.env.VITE_ENABLE_INCIDENT_FOLDERS === 'true';

export default function FlaggedEvidence() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [folders, setFolders] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [updating, setUpdating] = useState('');
  const [exporting, setExporting] = useState({});
  const userRole = (auth?.user?.role || '').toLowerCase();
  const canManageEvidence = userRole === 'owner' || userRole === 'manager';

  useEffect(() => {
    if (!INCIDENT_FOLDERS_ENABLED) {
      navigate('/app/incidents', { replace: true });
    }
  }, [navigate]);

  const loadFlagged = useCallback(async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const resp = await apiRequest('/api/tenant/incident-folders?flagged=true', { token: auth.token });
      setFolders(resp.items || []);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load flagged evidence'));
    } finally {
      setLoading(false);
    }
  }, [auth?.token]);

  useEffect(() => {
    if (!INCIDENT_FOLDERS_ENABLED || !canManageEvidence) return;
    loadFlagged();
  }, [loadFlagged, canManageEvidence]);

  const foldersList = Array.isArray(folders) ? folders : [];

  const sortedFolders = useMemo(() => {
    return [...foldersList].sort((a, b) => {
      const riskOrder = { CRITICAL: 3, HIGH: 2, MEDIUM: 1, LOW: 0 };
      const riskA = riskOrder[(a.highestRiskLevel || 'LOW').toUpperCase()] || 0;
      const riskB = riskOrder[(b.highestRiskLevel || 'LOW').toUpperCase()] || 0;
      if (riskA !== riskB) return riskB - riskA;
      const timeA = new Date(a.flaggedAt || a.createdAt || 0).getTime();
      const timeB = new Date(b.flaggedAt || b.createdAt || 0).getTime();
      return timeB - timeA;
    });
  }, [foldersList]);

  const confirmAction = (message) => window.confirm(message);

  const handleUpdateNote = async (folder) => {
    const current = folder.flagNote || '';
    const note = window.prompt('Update flag note for this evidence:', current);
    if (note === null) return;
    setUpdating(folder.id);
    try {
      const resp = await apiRequest(`/api/tenant/incident-folders/${folder.id}/flag`, {
        method: 'PATCH',
        token: auth.token,
        body: { isFlagged: true, note },
      });
      setFolders((prev) => prev.map((f) => (f.id === folder.id ? { ...f, ...resp.folder } : f)));
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update note'));
    } finally {
      setUpdating('');
    }
  };

  const handleUnflag = async (folder) => {
    if (!confirmAction('Resolve/unflag this evidence? It will be removed from flagged evidence.')) return;
    setUpdating(folder.id);
    try {
      const resp = await apiRequest(`/api/tenant/incident-folders/${folder.id}/flag`, {
        method: 'PATCH',
        token: auth.token,
        body: { isFlagged: false, note: folder.flagNote || null },
      });
      setFolders((prev) => prev.filter((f) => f.id !== folder.id));
      if (!resp.folder?.isFlagged) {
        // removed
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Could not unflag evidence'));
    } finally {
      setUpdating('');
    }
  };

  const downloadExport = async (folder, format) => {
    if (!auth?.token) return;
    setExporting((prev) => ({ ...prev, [folder.id]: format }));
    try {
      const endpoint = `/api/tenant/incident-folders/${folder.id}/export/${format}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auth.token}`,
        },
      });
      if (!res.ok) {
        throw new Error(`Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const match = disposition.match(/filename=\"?([^\"]+)\"?/);
      const filename = match ? match[1] : `Sentinel_Evidence_${folder.id}.${format === 'pdf' ? 'pdf' : format === 'zip' ? 'zip' : 'bin'}`;
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (_err) {
      // eslint-disable-next-line no-console
      console.error('[export]', _err);
      setError('Export failed. Please try again.');
    } finally {
      setExporting((prev) => ({ ...prev, [folder.id]: '' }));
    }
  };

  const formatDate = (value) => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString();
  };

  if (!INCIDENT_FOLDERS_ENABLED) return null;
  if (!canManageEvidence) {
    return (
      <div className="stack">
        <Card title="Flagged Evidence">
          <p className="muted">You do not have permission to access this section.</p>
          <button className="btn btn-secondary" type="button" onClick={() => navigate('/app/incidents')}>Back to Incidents</button>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
      <Card title="Flagged Evidence" subtitle="Management-only view of incidents marked for follow-up">
        {error && <ErrorBanner message={error} />}
        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
            <Spinner />
            <p className="muted">Loading flagged evidence...</p>
          </div>
        )}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
            gap: '0.75rem',
          }}
        >
          {sortedFolders.map((folder) => {
            const badges = [
              <Pill key="risk" tone={folder.highestRiskLevel === 'CRITICAL' ? 'critical' : 'warn'}>{folder.highestRiskLevel || 'LOW'}</Pill>,
              <Pill key="count" tone="contrast">{folder.incidentCount || 0} incidents</Pill>,
              <Pill key="review" tone="contrast">{folder.reviewStatus || 'NEW'}</Pill>,
              <Pill key="flag" tone="warn">Flagged</Pill>,
            ];
            const meta = [
              `Flagged: ${formatDate(folder.flaggedAt)}`,
              folder.flaggedByUserId ? `By: ${folder.flaggedByUserId}` : '',
            ].filter(Boolean).join(' | ');
            return (
              <div key={folder.id} className="stack-compact" style={{ gap: '0.35rem' }}>
                <VideoPreviewCard
                  videoUrl={null}
                  posterUrl={folder.thumbnailUrl}
                  riskLevel={folder.highestRiskLevel || 'LOW'}
                  behavior={(folder.behaviorSummary || []).join(', ') || 'Flagged incidents'}
                  cameraName={folder.cameraName || folder.cameraId || 'Camera'}
                  registerName={folder.registerName || folder.registerId || 'Register'}
                  timestamp={formatDate(folder.createdAt || folder.flaggedAt)}
                  status={<Pill tone="contrast">{folder.reviewStatus || 'NEW'}</Pill>}
                  metaText={meta || 'Flagged evidence'}
                  badges={badges}
                  actions={[
                    { label: 'Open evidence', variant: 'primary', onClick: () => navigate(`/app/incidents/${folder.id}`) },
                    { label: 'View clip', onClick: () => folder.clipId && navigate(`/app/clips?clipId=${folder.clipId}&tab=analysis`) },
                    { label: 'Update note', onClick: () => handleUpdateNote(folder), disabled: updating === folder.id },
                    { label: 'Resolve / Unflag', onClick: () => handleUnflag(folder), disabled: updating === folder.id },
                  ]}
                >
                  {folder.flagNote && <p className="muted">{folder.flagNote}</p>}
                </VideoPreviewCard>
                {folder.isFlagged && (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.35rem', flexWrap: 'wrap' }}>
                    <div className="card" style={{ padding: '0.35rem 0.5rem' }}>
                      <details>
                        <summary style={{ cursor: 'pointer' }}>
                          Export {exporting[folder.id] ? `(Generating ${exporting[folder.id]}...)` : ''}
                        </summary>
                        <div className="stack-compact" style={{ marginTop: '0.35rem', gap: '0.25rem' }}>
                          <button
                            className="btn btn-secondary"
                            type="button"
                            disabled={Boolean(exporting[folder.id])}
                            onClick={() => downloadExport(folder, 'pdf')}
                          >
                            Export PDF
                          </button>
                          <button
                            className="btn btn-secondary"
                            type="button"
                            disabled={Boolean(exporting[folder.id])}
                            onClick={() => downloadExport(folder, 'zip')}
                          >
                            Export ZIP
                          </button>
                        </div>
                      </details>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {!loading && sortedFolders.length === 0 && (
          <div className="card" style={{ padding: '0.75rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div>
              <p className="eyebrow" style={{ marginTop: 0 }}>No flagged evidence</p>
              <p className="muted" style={{ margin: 0 }}>Flag incidents you want management to follow up on.</p>
            </div>
            <button className="btn" type="button" onClick={() => navigate('/app/incidents')}>Go to Incidents</button>
          </div>
        )}
      </Card>
    </div>
  );
}
