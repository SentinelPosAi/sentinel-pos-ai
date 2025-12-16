import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';
import { useToolUsage } from '../useToolUsage.js';

export default function AdminProtocols() {
  const { auth } = useAuth();
  const [data, setData] = useState({ docs: [], summary: [] });
  const [filters, setFilters] = useState({ tenantId: '', category: '', severity: '', official: '' });
  useToolUsage('admin_protocols');

  const load = async () => {
    const query = new URLSearchParams();
    if (filters.tenantId) query.append('tenantId', filters.tenantId);
    if (filters.category) query.append('category', filters.category);
    if (filters.severity) query.append('severity', filters.severity);
    if (filters.official) query.append('official', filters.official);
    const resp = await apiRequest(`/api/admin/security-protocols${query.toString() ? `?${query.toString()}` : ''}`, { token: auth.token });
    setData(resp);
  };

  useEffect(() => {
    if (auth?.token) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth, filters]);

  const docs = useMemo(() => data?.docs || [], [data]);
  const summary = useMemo(() => data?.summary || [], [data]);

  return (
    <div className="stack">
      <Card title="Security protocols" subtitle="Tenant coverage">
        <div className="form-grid">
          <input placeholder="Filter by tenant id" value={filters.tenantId} onChange={(e) => setFilters((f) => ({ ...f, tenantId: e.target.value }))} />
          <input placeholder="Category" value={filters.category} onChange={(e) => setFilters((f) => ({ ...f, category: e.target.value }))} />
          <input placeholder="Severity" value={filters.severity} onChange={(e) => setFilters((f) => ({ ...f, severity: e.target.value }))} />
          <select value={filters.official} onChange={(e) => setFilters((f) => ({ ...f, official: e.target.value }))}>
            <option value="">Official?</option>
            <option value="true">Official</option>
            <option value="false">Unofficial</option>
          </select>
        </div>
      </Card>

      <Card title="Protocol documents" subtitle="All tenants">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'title', label: 'Title' },
            { key: 'protocolCategory', label: 'Category' },
            { key: 'severityLevel', label: 'Severity' },
            { key: 'isOfficialPolicy', label: 'Official' },
            { key: 'updatedAt', label: 'Updated' },
          ]}
          data={docs.map((d) => ({
            ...d,
            id: d.id,
            isOfficialPolicy: <Pill tone={d.isOfficialPolicy ? 'contrast' : 'warn'}>{d.isOfficialPolicy ? 'Yes' : 'No'}</Pill>,
          }))}
        />
      </Card>

      <Card title="Summary" subtitle="Per tenant">
        <Table
          columns={[
            { key: 'tenantName', label: 'Tenant' },
            { key: 'total', label: 'Total docs' },
            { key: 'officialCount', label: 'Official' },
            { key: 'lastUpdated', label: 'Last updated' },
          ]}
          data={(summary || []).map((s) => ({ ...s, id: s.tenantId }))}
        />
        {(!summary || summary.length === 0) && <p className="muted">No protocol documents yet.</p>}
      </Card>
    </div>
  );
}
