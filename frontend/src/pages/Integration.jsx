import { useEffect, useState } from 'react';
import { API_URL } from '../api.js';
import { apiRequest } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill, Table } from '../components/Layout.jsx';

export default function Integration() {
  const { auth } = useAuth();
  const [registers, setRegisters] = useState([]);

  useEffect(() => {
    if (!auth?.token) return;
    apiRequest('/api/registers', { token: auth.token }).then(setRegisters);
  }, [auth]);

  const apiKey = registers[0]?.apiKey || 'create-a-register';
  const sampleCurl = `curl -X POST ${API_URL}/api/pos-events \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d "{\\"locationId\\":\\"${registers[0]?.locationId || 'LOCATION_ID'}\\",\\"registerId\\":\\"${registers[0]?.id || 'REGISTER_ID'}\\",\\"eventType\\":\\"sale\\",\\"amount\\":19.99}"`;

  return (
    <div className="stack">
      <Card title="Integration guide" subtitle="POS + camera webhooks">
        <p>Send POS events or AI metadata to the backend using your register API key.</p>
        <div className="divider" />
        <p className="eyebrow">Sample cURL</p>
        <pre style={{ whiteSpace: 'pre-wrap', background: '#0d132a', padding: '1rem', borderRadius: '12px', border: '1px solid rgba(255,255,255,0.08)' }}>
          {sampleCurl}
        </pre>
      </Card>

      <Card title="Registers & keys" subtitle="Auth">
        <Table
          columns={[
            { key: 'name', label: 'Register' },
            { key: 'status', label: 'Status' },
            { key: 'apiKey', label: 'API key' },
          ]}
          data={registers.map((r) => ({ ...r, status: <Pill tone="contrast">{r.status}</Pill> }))}
        />
      </Card>
    </div>
  );
}
