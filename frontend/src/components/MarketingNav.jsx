import { Link, useLocation } from 'react-router-dom';

export default function MarketingNav() {
  const location = useLocation();
  const links = [
    { to: '/', label: 'Home' },
    { to: '/pricing', label: 'Pricing' },
    { to: '/demo', label: 'Demo' },
    { to: '/docs', label: 'Docs' },
    { to: '/login', label: 'Login' },
  ];

  return (
    <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', marginBottom: '0.75rem' }}>
      {links.map((link) => {
        const isActive = location.pathname === link.to;
        const className = link.label === 'Home'
          ? `btn btn-secondary${isActive ? ' active' : ''}`
          : undefined;
        return (
          <Link
            key={link.to}
            to={link.to}
            className={className}
            style={className ? { textDecoration: 'none' } : {}}
          >
            {link.label}
          </Link>
        );
      })}
    </div>
  );
}
