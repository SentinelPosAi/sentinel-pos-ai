import { useState } from 'react';
import { NavLink } from 'react-router-dom';
import { formatCurrency } from '../api.js';

export function AppShell({ nav, user, title, actions, children, onLogout }) {
  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="logo">Sentinel POS AI</div>
        </div>
        <nav>
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''} ${item.locked ? 'locked' : ''}`}
              style={{ opacity: item.locked ? 0.6 : 1 }}
              onClick={(e) => {
                if (item.locked) {
                  e.preventDefault();
                  item.onClick?.();
                }
              }}
            >
              <span>{item.label}</span>
              {item.locked ? <span aria-hidden="true" style={{ marginLeft: '0.25rem' }}>{'\u{1F512}'}</span> : null}
              {item.badge ? <span className="nav-pill">{item.badge}</span> : null}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <div className="user-block">
            <div className="user-name">{user?.name || 'User'}</div>
            <div className="user-role">{user?.role}</div>
          </div>
          <button className="ghost" onClick={onLogout}>Logout</button>
        </div>
      </aside>
      <main className="main">
        <header className="page-header">
          <div>
            <p className="eyebrow">{user?.tenant?.name || user?.role?.replace('_', ' ')}</p>
            <h1>{title}</h1>
          </div>
          <div className="header-actions">{actions}</div>
        </header>
        <div className="page-content">{children}</div>
      </main>
    </div>
  );
}

export function Card({ title, subtitle, children, footer }) {
  return (
    <div className="card">
      <div className="card-head">
        <div>
          <p className="eyebrow">{subtitle}</p>
          <h3>{title}</h3>
        </div>
      </div>
      <div className="card-body">{children}</div>
      {footer && <div className="card-footer">{footer}</div>}
    </div>
  );
}

export function StatGrid({ items }) {
  return (
    <div className="stat-grid">
      {items.map((item) => (
        <div className="stat-card" key={item.label}>
          <p className="eyebrow">{item.label}</p>
          <div className="stat-value">{item.value}</div>
          <div className="stat-sub">{item.sub}</div>
        </div>
      ))}
    </div>
  );
}

export function Table({ columns, data }) {
  return (
    <div className="table">
      <div className="table-head">
        {columns.map((col) => (
          <div key={col.key} style={{ flex: col.flex || 1 }}>{col.label}</div>
        ))}
      </div>
      <div className="table-body">
        {data.map((row) => (
          <div key={row.id || row.key} className="table-row">
            {columns.map((col) => (
              <div key={col.key} style={{ flex: col.flex || 1 }}>
                {col.render ? col.render(row[col.key], row) : row[col.key]}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function Pill({ children, tone = 'default' }) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

export function PlanBadge({ plan }) {
  if (!plan) return null;
  return <span className="pill pill-contrast">{plan.name} · {formatCurrency(plan.price)}/mo</span>;
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />;
}

export function ErrorBanner({ message }) {
  if (!message) return null;
  return (
    <div className="pill pill-critical" style={{ display: 'inline-block', marginBottom: '0.5rem' }}>
      {message}
    </div>
  );
}
