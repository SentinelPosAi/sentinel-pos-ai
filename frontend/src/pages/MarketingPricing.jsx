import { useEffect, useState } from 'react';
import { apiRequest, formatCurrency } from '../api.js';
import { Card, Pill } from '../components/Layout.jsx';
import MarketingNav from '../components/MarketingNav.jsx';

export default function MarketingPricing() {
  const formatFeature = (feature) => (feature === 'whatsapp-alerts' ? 'WhatsApp alerts (internal only)' : feature.replace(/-/g, ' '));
  const [plans, setPlans] = useState([
    { id: 'plan-starter', name: 'Starter', price: 49, features: ['Analyze monitoring', 'Twelve Labs (light)'] },
    { id: 'plan-pro', name: 'Pro', price: 149, features: ['Analyze monitoring', 'Twelve Labs (light)', 'Expanded registers'] },
    { id: 'plan-ultra-pro', name: 'Ultra Pro', price: 249, features: ['Vision full', 'AI summaries', 'WhatsApp alerts'] },
    { id: 'plan-vision', name: 'Vision', price: 299, features: ['Vision full', 'Reports', 'WhatsApp alerts', 'Knowledge base'] },
    { id: 'plan-pro-vision', name: 'Pro Vision', price: 599, features: ['Vision full', 'Reports', 'WhatsApp alerts', 'AI summaries'] },
  ]);

  useEffect(() => {
    apiRequest('/api/admin/plans').then(setPlans).catch(() => null);
  }, []);

  return (
    <div className="stack">
      <MarketingNav />
      <h1>Pricing</h1>
      <p className="muted">Choose a plan that fits your footprint. Payments stay in demo mode until Stripe is connected.</p>
      <div className="plan-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '1rem' }}>
        {plans.map((plan) => (
          <Card key={plan.id} title={plan.name} subtitle="Plan">
            <h3>{formatCurrency(plan.price || 0)}/mo</h3>
            <p className="muted">Features: {(plan.features || []).map(formatFeature).join(', ') || 'Core monitoring'}</p>
            <Pill tone="contrast">Multi-tenant ready</Pill>
          </Card>
        ))}
        {plans.length === 0 && <p className="muted">Plans are managed by the Super Admin.</p>}
      </div>
    </div>
  );
}
