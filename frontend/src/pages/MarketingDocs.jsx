import { Link } from 'react-router-dom';
import MarketingNav from '../components/MarketingNav.jsx';

export default function MarketingDocs() {
  return (
    <div className="stack">
      <MarketingNav />
      <h1>Documentation overview</h1>
      <p>Review the public overview, then log in to access full in-app docs tailored to your tenant.</p>
      <ul>
        <li>Onboarding: locations, registers, API keys.</li>
        <li>Integration: POS events and suspicious events endpoints.</li>
        <li>Billing: trials, plan switching, demo-mode payments.</li>
      </ul>
      <Link className="btn" to="/login">Login for full docs</Link>
    </div>
  );
}
