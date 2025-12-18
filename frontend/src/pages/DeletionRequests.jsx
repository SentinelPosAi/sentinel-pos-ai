import { useEffect, useMemo, useState } from 'react';
import { Card, ErrorBanner, Pill, Spinner } from '../components/Layout.jsx';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { getErrorMessage } from '../api.js';
import {
  listDeletionRequests,
  cancelDeletionRequest,
  approveDeletionRequest,
  rejectDeletionRequest,
} from '../api/deletionRequests.js';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'];

function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString();
}

function shortenId(id) {
  if (!id) return '';
  const str = String(id);
  if (str.length <= 10) return str;
  return `${str.slice(0, 6)}…${str.slice(-4)}`;
}

export default function DeletionRequests() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const role = (auth?.user?.role || '').toUpperCase();
  const isOwner = role === 'OWNER';
  const isManager = role === 'MANAGER';
  const canView = isOwner || isManager;

  const [status, setStatus] = useState('PENDING');
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [actioning, setActioning] = useState('');

  const load = async (nextStatus = status) => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const resp = await listDeletionRequests({ status: nextStatus, token: auth.token });
      setRequests(resp.items || []);
    } catch (err) {
      if (err?.status === 403) {
        setError('Insufficient permissions to view deletion requests.');
      } else {
        setError(getErrorMessage(err, 'Could not load deletion requests'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(status);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, auth?.token]);

  const handleApprove = async (id) => {
    if (!window.confirm('Approve this deletion request?')) return;
    const decisionNote = window.prompt('Optional decision note (will be saved):', '') || undefined;
    setActioning(id);
    try {
      await approveDeletionRequest({ id, decisionNote, token: auth.token });
      addToast({ title: 'Approved', body: 'Deletion request approved.' });
      load(status);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to approve request'));
    } finally {
      setActioning('');
    }
  };

  const handleReject = async (id) => {
    if (!window.confirm('Reject this deletion request?')) return;
    const decisionNote = window.prompt('Optional decision note (will be saved):', '') || undefined;
    setActioning(id);
    try {
      await rejectDeletionRequest({ id, decisionNote, token: auth.token });
      addToast({ title: 'Rejected', body: 'Deletion request rejected.' });
      load(status);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to reject request'));
    } finally {
      setActioning('');
    }
  };

  const handleCancel = async (id) => {
    if (!window.confirm('Cancel your pending deletion request?')) return;
    setActioning(id);
    try {
      await cancelDeletionRequest({ id, token: auth.token });
      addToast({ title: 'Cancelled', body: 'Deletion request cancelled.' });
      load(status);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to cancel request'));
    } finally {
      setActioning('');
    }
  };

  const list = useMemo(() => (Array.isArray(requests) ? requests : []), [requests]);

  if (!canView) {
    return (
      <div className="stack">
        <Card title="Deletion Requests">
          <p className="eyebrow">Insufficient permissions</p>
          <p className="muted">Only Owners and Managers can access deletion requests.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
      <Card title="Deletion Requests" subtitle="Manage deletion requests across clips and incident folders.">
        {error && <ErrorBanner message={error} />}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
          {STATUSES.map((s) => (
            <button
              key={s}
              className={`btn ${status === s ? '' : 'btn-secondary'}`}
              type="button"
              onClick={() => setStatus(s)}
            >
              {s}
            </button>
          ))}
        </div>

        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Spinner />
            <p className="muted">Loading requests...</p>
          </div>
        )}

        {!loading && list.length === 0 && (
          <div className="card" style={{ padding: '0.75rem' }}>
            <p className="eyebrow" style={{ marginTop: 0 }}>No requests</p>
            <p className="muted" style={{ margin: 0 }}>There are no {status.toLowerCase()} deletion requests.</p>
          </div>
        )}

        <div className="stack" style={{ gap: '0.75rem' }}>
          {list.map((req) => (
            <div key={req.id} className="card" style={{ padding: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div className="stack-compact">
                  <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <Pill tone="contrast">{req.targetType}</Pill>
                    <span className="muted">Target: {shortenId(req.targetId)}</span>
                    <Pill tone={req.status === 'PENDING' ? 'warn' : 'contrast'}>{req.status}</Pill>
                  </div>
                  {req.reason && <p className="muted" style={{ margin: 0 }}>Reason: {req.reason}</p>}
                  <p className="muted" style={{ margin: 0 }}>Requested: {formatDate(req.requestedAt)} by {req.requesterUserId || 'unknown'}</p>
                  {req.decidedAt && <p className="muted" style={{ margin: 0 }}>Decided: {formatDate(req.decidedAt)} by {req.decidedByUserId || 'Owner'} {req.decisionNote ? `— ${req.decisionNote}` : ''}</p>}
                </div>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  {status === 'PENDING' && isOwner && (
                    <>
                      <button
                        className="btn"
                        type="button"
                        disabled={actioning === req.id}
                        onClick={() => handleApprove(req.id)}
                      >
                        Approve
                      </button>
                      <button
                        className="btn btn-secondary"
                        type="button"
                        disabled={actioning === req.id}
                        onClick={() => handleReject(req.id)}
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {status === 'PENDING' && isManager && req.requesterUserId === auth?.user?.id && (
                    <button
                      className="btn btn-secondary"
                      type="button"
                      disabled={actioning === req.id}
                      onClick={() => handleCancel(req.id)}
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
