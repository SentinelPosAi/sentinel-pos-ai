import { useEffect, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { Card, Pill, Table, Spinner } from '../components/Layout.jsx';

export default function Suspicious() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const [events, setEvents] = useState([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = async (selectedStatus) => {
    setLoading(true);
    setError('');
    try {
      const query = selectedStatus ? `?status=${selectedStatus}` : '';
      const data = await apiRequest(`/api/suspicious-events${query}`, { token: auth.token });
      setEvents(data || []);
    } catch (err) {
      const msg = getErrorMessage(err, 'Could not load suspicious events');
      setError(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (auth?.token) load(status);
  }, [auth, status]);

  const markReviewed = async (id) => {
    try {
      await apiRequest(`/api/suspicious-events/${id}`, { method: 'PATCH', token: auth.token, body: { status: 'reviewed' } });
      addToast({ type: 'success', message: 'Event marked reviewed' });
      load(status);
    } catch (err) {
      addToast({ type: 'error', message: getErrorMessage(err, 'Failed to update status') });
    }
  };

  return (
    <div className="stack">
      <Card title="Suspicious events" subtitle="AI queue">
        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
            <option value="false_positive">False positive</option>
          </select>
        </div>
        {error && <Pill tone="warn">{error}</Pill>}
        {loading && <Spinner />}
        <Table
          columns={[
            { key: 'type', label: 'Type' },
            { key: 'confidenceScore', label: 'Confidence' },
            { key: 'camera', label: 'Camera' },
            { key: 'pos', label: 'POS' },
            { key: 'timestamp', label: 'Timestamp' },
            { key: 'status', label: 'Status' },
            { key: 'action', label: 'Action' },
          ]}
          data={(events || []).map((e) => ({
            ...e,
            confidenceScore: `${Math.round((e.confidenceScore || 0) * 100)}%`,
            camera: e.cameraName || e.cameraId || '—',
            pos: e.posTransactionId || e.posMetadata
              ? `${e.posRegisterLabel || e.posRegisterId || e.posMetadata?.registerLabel || e.posMetadata?.registerId || 'Register'} • ${e.posTransactionId || e.posMetadata?.transactionId || 'Txn?'} • ${e.posAmount || e.posMetadata?.amount || 0}`
              : '—',
            status: <Pill tone="warn">{e.status}</Pill>,
            action: e.status === 'reviewed' ? 'Reviewed' : <button className="btn btn-secondary" onClick={() => markReviewed(e.id)}>Mark reviewed</button>,
          }))}
        />
        {!loading && !events.length && <p className="muted">No suspicious events yet.</p>}
      </Card>
    </div>
  );
}


