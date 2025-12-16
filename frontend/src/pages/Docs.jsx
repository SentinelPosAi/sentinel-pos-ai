import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useToolUsage } from '../useToolUsage.js';

export default function Docs() {
  useToolUsage('docs_onboarding');
  useToolUsage('docs_billing');
  useToolUsage('docs_integration');

  useEffect(() => {
    document.title = 'Help & Docs - Sentinel POS AI';
  }, []);

  return (
    <div className="stack">
      <p className="muted">Last updated: 2025-11-24</p>
      <h1>Help & Docs</h1>
      <p>Plain-language guides to get you live with locations, registers, billing, and integrations.</p>

      <section className="card">
        <h3>Onboarding guide</h3>
        <ul>
          <li>Sign up, then add your first location.</li>
          <li>Create a register and copy its API key.</li>
          <li>Send POS events to <code>/api/pos-events</code> with <code>X-API-Key</code>.</li>
          <li>Open Suspicious to review flags; mark them reviewed.</li>
        </ul>
      </section>

      <section className="card">
        <h3>Camera / POS integration</h3>
        <p>Use your register API key. Example payload:</p>
        <pre>{`POST /api/suspicious-events
{ "registerId": "<reg>", "locationId": "<loc>", "type": "drawer_no_sale", "timestamp": "<ISO>" }`}</pre>
        <p className="muted">POS events: include eventType (sale/refund/drawer_open) and amount for sales.</p>
      </section>

      <section className="card">
        <h3>Billing setup</h3>
        <p>Plans are managed by your Super Admin. If Stripe is not configured, plan switches stay in demo mode.</p>
        <p>Trial status and next billing date are visible on the Billing page.</p>
      </section>

      <section className="card">
        <h3>Registers & locations</h3>
        <p>Add locations, then registers under Locations. API keys live on each register.</p>
      </section>

      <section className="card">
        <h3>Super Admin quickstart</h3>
        <p>Monitor tenants from Admin &gt; Analytics, Performance, and Notifications. Drill into tenants to view payments and invoices.</p>
        <Link to="/admin">Go to Admin dashboard</Link>
      </section>
    </div>
  );
}
