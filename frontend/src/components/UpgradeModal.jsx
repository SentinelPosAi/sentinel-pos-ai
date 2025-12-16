import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';

const FEATURE_PLAN_MAP = {
  'whatsapp-alerts': ['Ultra Pro', 'Vision', 'Pro Vision'],
  'knowledge-base-ai': ['Ultra Pro', 'Vision', 'Pro Vision'],
  reports: ['Vision', 'Pro Vision'],
  'ai-summaries': ['Ultra Pro', 'Vision', 'Pro Vision'],
  'vision-full': ['Ultra Pro', 'Vision', 'Pro Vision'],
};
const FEATURE_LABELS = {
  'whatsapp-alerts': 'WhatsApp Alerts',
  'knowledge-base-ai': 'Knowledge Base & AI',
  reports: 'Reports',
  'ai-summaries': 'AI Summaries',
  'vision-full': 'Vision (full)',
};

export default function UpgradeModal({ featureKey, planId, onClose }) {
  const navigate = useNavigate();
  const plans = useMemo(() => FEATURE_PLAN_MAP[featureKey] || [], [featureKey]);
  const featureLabel = FEATURE_LABELS[featureKey] || featureKey;

  if (!featureKey) return null;

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 20 }}
    >
      <div
        className="card"
        style={{ maxWidth: 520, width: '90%', padding: '1.25rem', background: '#0f172a' }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="eyebrow">Upgrade required</p>
        <h3 style={{ marginBottom: '0.5rem' }}>This feature is locked</h3>
        <p className="muted" style={{ marginBottom: '0.25rem' }}>
          Feature: {featureLabel}
        </p>
        <p className="muted" style={{ marginBottom: '0.5rem' }}>
          Current plan: {planId || 'Unknown'}
        </p>
        <p style={{ marginBottom: '0.75rem' }}>
          Unlock this tool on: {plans.length ? plans.join(', ') : 'higher plans'}.
        </p>
        <div className="form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem' }}>
          <button className="btn" onClick={() => { onClose?.(); navigate('/app/billing'); }}>
            Go to Billing
          </button>
          <button className="btn btn-secondary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
