import { Pill } from './Layout.jsx';
import { riskTone } from '../constants/aiIncidents.js';

export default function VideoPreviewCard({
  videoUrl,
  posterUrl,
  riskLevel = 'LOW',
  behavior,
  cameraName,
  registerName,
  timestamp,
  status,
  metaText,
  badges = [],
  actions = [],
}) {
  const riskLabel = (riskLevel || 'LOW').toUpperCase();
  const behaviorLabel = behavior || 'Event';
  const statusNode = typeof status === 'string' ? <Pill tone="contrast">{status}</Pill> : status;

  return (
    <article
      className="video-preview-card"
      style={{
        background: 'linear-gradient(145deg, rgba(15,23,42,0.9), rgba(17,24,39,0.8))',
        border: '1px solid rgba(255,255,255,0.07)',
        borderRadius: 12,
        padding: '0.75rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.5rem',
        height: '100%',
      }}
    >
      <div style={{ position: 'relative', borderRadius: 10, overflow: 'hidden', background: '#0b1220', aspectRatio: '16 / 9' }}>
        <video
          src={videoUrl || undefined}
          poster={posterUrl || undefined}
          preload="metadata"
          muted
          playsInline
          controls={false}
          loop={false}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
        {!videoUrl && !posterUrl && (
          <div style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'rgba(255,255,255,0.65)',
            fontSize: '0.95rem',
            background: 'linear-gradient(135deg, rgba(30,41,59,0.9), rgba(15,23,42,0.9))',
          }}
          >
            No preview available
          </div>
        )}
        <div style={{ position: 'absolute', top: 8, left: 8, display: 'flex', gap: '0.35rem', flexWrap: 'wrap', alignItems: 'center' }}>
          <Pill tone={riskTone(riskLabel)}>{riskLabel}</Pill>
          <span className="pill" style={{ background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.08)', color: '#fff' }}>
            {behaviorLabel}
          </span>
        </div>
        <div style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          padding: '0.5rem 0.65rem',
          background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.65) 100%)',
          color: '#fff',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.15rem',
        }}
        >
          {cameraName && <span style={{ fontSize: '0.9rem' }}>Camera: {cameraName}</span>}
          {registerName && <span style={{ fontSize: '0.9rem' }}>Register: {registerName}</span>}
          {timestamp && <span className="muted" style={{ fontSize: '0.85rem' }}>{timestamp}</span>}
        </div>
      </div>

      <div className="stack-compact" style={{ gap: '0.35rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', alignItems: 'center' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
            <span className="eyebrow">{behaviorLabel}</span>
            {(cameraName || registerName) && (
              <span className="muted" style={{ fontSize: '0.9rem' }}>
                {cameraName || 'Camera'} • {registerName || 'Register'}
              </span>
            )}
          </div>
          {statusNode}
        </div>
        {metaText && (
          <p className="muted" style={{ margin: 0, fontSize: '0.9rem' }}>
            {metaText}
          </p>
        )}
        {badges.length > 0 && (
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
            {badges.map((badge, idx) => (
              <span key={idx.toString()}>{badge}</span>
            ))}
          </div>
        )}
        {actions.length > 0 && (
          <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap', marginTop: '0.1rem' }}>
            {actions.map((action, idx) => (
              <button
                key={`${action.label || 'action'}-${idx}`}
                className={`btn ${action.variant === 'primary' ? '' : 'btn-secondary'}`}
                onClick={action.onClick}
                disabled={action.disabled}
                type="button"
              >
                {action.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
