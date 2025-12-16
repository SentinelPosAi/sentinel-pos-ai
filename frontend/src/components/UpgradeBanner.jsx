export default function UpgradeBanner({
  title = 'Upgrade required',
  description = '',
  actionLabel = 'Upgrade plan',
  secondaryLabel = 'View plans',
  onAction,
  onSecondary,
}) {
  return (
    <div
      style={{
        padding: '0.85rem',
        borderRadius: 12,
        border: '1px solid rgba(255,255,255,0.08)',
        background: 'rgba(255,255,255,0.04)',
        marginBottom: '0.75rem',
      }}
    >
      <p className="eyebrow" style={{ marginBottom: '0.25rem' }}>Upgrade required</p>
      <h4 style={{ margin: 0 }}>{title}</h4>
      {description && <p className="muted" style={{ marginTop: '0.35rem' }}>{description}</p>}
      {(onAction || onSecondary) && (
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.5rem' }}>
          {onAction && <button className="btn" onClick={onAction}>{actionLabel}</button>}
          {onSecondary && <button className="btn btn-secondary" onClick={onSecondary}>{secondaryLabel}</button>}
        </div>
      )}
    </div>
  );
}
