import { useEffect, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Table } from '../components/Layout.jsx';

export default function AdminAuditLogs() {
  const { auth } = useAuth();
  const [logs, setLogs] = useState([]);
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState({ action: '', tenantId: '' });
  const [page, setPage] = useState(0);

  const load = async () => {
    const params = new URLSearchParams();
    params.set('limit', 50);
    params.set('offset', page * 50);
    if (filters.action) params.set('action', filters.action);
    if (filters.tenantId) params.set('tenantId', filters.tenantId);
    const data = await apiRequest(`/api/admin/audit-logs?${params.toString()}`, { token: auth.token });
    setLogs(data.items || []);
    setTotal(data.total || 0);
  };

  useEffect(() => {
    if (auth?.token) load();
  }, [auth, page]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setPage(0);
    if (auth?.token) load();
  }, [filters]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="stack">
      <Card title="Filters" subtitle="Narrow audit trail">
        <div className="form-grid">
          <input placeholder="Action (e.g., user.login)" value={filters.action} onChange={(e) => setFilters({ ...filters, action: e.target.value })} />
          <input placeholder="Tenant ID" value={filters.tenantId} onChange={(e) => setFilters({ ...filters, tenantId: e.target.value })} />
        </div>
      </Card>

      <Card title="Audit logs" subtitle="Security trail">
        <Table
          columns={[
            { key: 'createdAt', label: 'Time' },
            { key: 'action', label: 'Action' },
            { key: 'tenantId', label: 'Tenant' },
            { key: 'userId', label: 'User' },
            { key: 'meta', label: 'Meta' },
          ]}
          data={logs.map((l) => ({
            ...l,
            id: l.id,
            meta: JSON.stringify(l.meta || {}),
          }))}
        />
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.75rem' }}>
          <button className="btn btn-secondary" onClick={() => setPage((p) => Math.max(0, p - 1))} disabled={page === 0}>Prev</button>
          <span>Page {page + 1} / {Math.max(1, Math.ceil(total / 50))}</span>
          <button className="btn btn-secondary" onClick={() => setPage((p) => p + 1)} disabled={(page + 1) * 50 >= total}>Next</button>
        </div>
      </Card>
    </div>
  );
}
