import { useState } from 'react';
import { marketingScreenshots } from '../marketingScreenshots.js';
import MarketingNav from '../components/MarketingNav.jsx';

export default function MarketingDemo() {
  const [selected, setSelected] = useState(marketingScreenshots[0]);
  return (
    <div className="stack">
      <MarketingNav />
      <h1>Demo & Screenshots</h1>
      <p className="muted">See how Sentinel POS AI monitors POS events, suspicious clips, and alerts.</p>
      <div className="grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
        {marketingScreenshots.map((shot) => (
          <div key={shot.id} className="card" onClick={() => setSelected(shot)} style={{ cursor: 'pointer' }}>
            <img src={shot.imageUrl} alt={shot.title} style={{ width: '100%', borderRadius: 8 }} />
            <h4>{shot.title}</h4>
            <p className="muted">{shot.description}</p>
          </div>
        ))}
      </div>
      {selected && (
        <div className="card">
          <h3>{selected.title}</h3>
          <img src={selected.imageUrl} alt={selected.title} style={{ width: '100%', borderRadius: 8 }} />
          <p className="muted">{selected.description}</p>
        </div>
      )}
    </div>
  );
}
