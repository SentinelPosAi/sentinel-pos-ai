import { Link } from 'react-router-dom';
import { Pill } from '../components/Layout.jsx';
import MarketingNav from '../components/MarketingNav.jsx';

export default function Landing() {
  return (
    <div className="hero">
      <MarketingNav />
      <Pill tone="contrast">Multi-tenant | AI-ready | POS-aware</Pill>
      <h1>Sentinel POS AI</h1>
      <p>
        A guardian layer for your cashiers: ingest POS events, flag suspicious activity, and keep every register accountable.
      </p>
      <div style={{ margin: '1.2rem 0', display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
        <Link className="btn" to="/signup">Start free trial</Link>
        <Link className="btn btn-secondary" to="/login">Login</Link>
      </div>
      <div className="card" style={{ marginTop: '1rem' }}>
        <div className="badge-row">
          <Pill>Business dashboard</Pill>
          <Pill>Super admin console</Pill>
          <Pill>Live feed</Pill>
          <Pill>Alerting</Pill>
          <Pill>Performance</Pill>
          <Pill>Docs</Pill>
        </div>
        <div className="divider" />
        <p>Connect POS + camera metadata today. Plug in AI video later without rewriting your stack.</p>
      </div>
    </div>
  );
}
