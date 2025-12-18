import { useEffect, useMemo, useState } from 'react';
import { Card, ErrorBanner, Pill, Spinner } from '../components/Layout.jsx';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { getErrorMessage } from '../api.js';
import {
  listTenantUsers,
  createTenantUser,
  disableTenantUser,
  resetTenantUserPassword,
} from '../api/tenantUsers.js';

const ROLE_LABELS = {
  OWNER: 'Owner',
  MANAGER: 'Manager',
  STAFF: 'Staff',
};

function formatDate(value) {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString();
}

function copyToClipboard(text) {
  if (!text) return;
  try {
    navigator.clipboard.writeText(text);
  } catch (_err) {
    /* ignore */
  }
}

export default function TeamRoles() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const role = (auth?.user?.role || '').toUpperCase();
  const isOwner = role === 'OWNER';
  const canView = isOwner || role === 'MANAGER' || role === 'STAFF';

  const [users, setUsers] = useState([]);
  const [seats, setSeats] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', role: 'MANAGER', tempPassword: '' });
  const [busyAction, setBusyAction] = useState('');
  const [tempCredential, setTempCredential] = useState(null);

  const load = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setError('');
    try {
      const resp = await listTenantUsers(auth.token);
      setUsers(resp.users || []);
      setSeats(resp.seats || null);
    } catch (err) {
      if (err?.status === 403) {
        setError('Insufficient permissions to view team members.');
      } else {
        setError(getErrorMessage(err, 'Could not load team'));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token]);

  const list = useMemo(() => (Array.isArray(users) ? users : []), [users]);

  const submitCreate = async () => {
    if (!auth?.token) return;
    setBusyAction('create');
    setTempCredential(null);
    setError('');
    try {
      const resp = await createTenantUser({
        name: form.name.trim(),
        email: form.email.trim(),
        role: form.role,
        tempPassword: form.tempPassword || undefined,
        token: auth.token,
      });
      const issuedPassword = resp.tempPassword || resp.temporaryPassword || resp.password || resp.user?.tempPassword || resp.user?.temporaryPassword || null;
      setTempCredential(issuedPassword ? { type: 'create', password: issuedPassword, email: resp.user?.email } : null);
      addToast({ title: 'User created', body: issuedPassword ? 'Temporary password generated.' : 'User created.' });
      setShowCreate(false);
      setForm({ name: '', email: '', role: 'MANAGER', tempPassword: '' });
      await load();
    } catch (err) {
      setError(getErrorMessage(err, 'Could not create user'));
    } finally {
      setBusyAction('');
    }
  };

  const handleDisable = async (user) => {
    if (!auth?.token) return;
    if (!window.confirm(`Disable ${user.email}?`)) return;
    setBusyAction(`disable-${user.id}`);
    setError('');
    try {
      await disableTenantUser({ userId: user.id, token: auth.token });
      addToast({ title: 'User disabled', body: `${user.email} disabled.` });
      await load();
    } catch (err) {
      setError(getErrorMessage(err, 'Could not disable user'));
    } finally {
      setBusyAction('');
    }
  };

  const handleResetPassword = async (user) => {
    if (!auth?.token) return;
    const tempPassword = window.prompt('Enter a new temporary password (min 8 chars):', '') || '';
    if (!tempPassword || tempPassword.length < 8) return;
    if (!window.confirm(`Reset password for ${user.email}?`)) return;
    setBusyAction(`reset-${user.id}`);
    setTempCredential(null);
    setError('');
    try {
      const resp = await resetTenantUserPassword({ userId: user.id, tempPassword, token: auth.token });
      const issuedPassword = resp.tempPassword || resp.temporaryPassword || resp.password || tempPassword;
      setTempCredential({ type: 'reset', password: issuedPassword, email: user.email });
      addToast({ title: 'Password reset', body: 'Temporary password generated.' });
    } catch (err) {
      setError(getErrorMessage(err, 'Could not reset password'));
    } finally {
      setBusyAction('');
    }
  };

  if (!canView) {
    return (
      <div className="stack">
        <Card title="Team & Roles">
          <p className="eyebrow">Insufficient permissions</p>
          <p className="muted">Only Owners can manage the team.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="stack">
      <Card
        title="Team & Roles"
        subtitle="Manage your tenant seats, roles, and access."
        action={isOwner ? <button className="btn" type="button" onClick={() => setShowCreate(true)}>+ Add user</button> : null}
      >
        {error && <ErrorBanner message={error} />}
        {seats && (
          <div className="card" style={{ padding: '0.75rem', marginBottom: '0.75rem' }}>
            <p className="eyebrow" style={{ marginTop: 0 }}>Seat usage</p>
            <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
              <Pill tone="contrast">Total: {seats.usedTotal || 0}/{seats.maxTotal || 5}</Pill>
              <Pill tone="contrast">Owners: {seats.ownersUsed || 0}/{seats.ownersMax || 1}</Pill>
              <Pill tone="contrast">Managers: {seats.managersUsed || 0}/{seats.managersMax || 2}</Pill>
              <Pill tone="contrast">Staff: {seats.staffUsed || 0}/{seats.staffMax || 2}</Pill>
              {seats.unassignedUsed ? <Pill tone="warn">Unassigned: {seats.unassignedUsed}</Pill> : null}
            </div>
          </div>
        )}

        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <Spinner />
            <p className="muted">Loading team...</p>
          </div>
        )}

        {!loading && list.length === 0 && (
          <div className="card" style={{ padding: '0.75rem' }}>
            <p className="eyebrow" style={{ marginTop: 0 }}>No users</p>
            <p className="muted" style={{ margin: 0 }}>Add your first team member.</p>
          </div>
        )}

        <div className="stack" style={{ gap: '0.5rem' }}>
          {list.map((u) => {
            const displayRole = ROLE_LABELS[u.role?.toUpperCase?.()] || (u.role || 'Unassigned');
            const isCurrent = u.id === auth?.user?.id;
            const isOwnerRow = (u.role || '').toUpperCase() === 'OWNER';
            const disabled = Boolean(u.deletedAt || u.status === 'disabled');
            return (
              <div key={u.id} className="card" style={{ padding: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <div className="stack-compact">
                    <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="eyebrow">{u.name || 'Unnamed user'}</span>
                      <Pill tone={disabled ? 'warn' : 'contrast'}>{displayRole}</Pill>
                      {disabled && <Pill tone="warn">Disabled</Pill>}
                    </div>
                    <p className="muted" style={{ margin: 0 }}>{u.email}</p>
                    <p className="muted" style={{ margin: 0 }}>Joined: {formatDate(u.createdAt)}</p>
                  </div>
                  {isOwner && (
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                      {!isOwnerRow && !disabled && !isCurrent && (
                        <button
                          className="btn btn-secondary"
                          type="button"
                          disabled={busyAction === `disable-${u.id}`}
                          onClick={() => handleDisable(u)}
                        >
                          Disable
                        </button>
                      )}
                      {!isOwnerRow && !disabled && (
                        <button
                          className="btn"
                          type="button"
                          disabled={busyAction === `reset-${u.id}`}
                          onClick={() => handleResetPassword(u)}
                        >
                          Reset password
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {tempCredential && (
        <div className="card" style={{ padding: '0.75rem', border: '1px solid rgba(255,255,255,0.2)' }}>
          <p className="eyebrow" style={{ marginTop: 0 }}>Temporary password</p>
          <p className="muted" style={{ margin: 0 }}>Share this with {tempCredential.email || 'user'} now. It will not be shown again.</p>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.5rem' }}>
            <code style={{ padding: '0.35rem 0.5rem', background: 'rgba(255,255,255,0.08)', borderRadius: 6 }}>{tempCredential.password}</code>
            <button
              className="btn btn-secondary"
              type="button"
              onClick={() => {
                copyToClipboard(tempCredential.password);
                addToast({ title: 'Copied', body: 'Temporary password copied to clipboard.' });
              }}
            >
              Copy
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <div
          className="modal-backdrop"
          onClick={() => { if (!busyAction) setShowCreate(false); }}
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 20 }}
        >
          <div
            className="card"
            style={{ maxWidth: 520, margin: '12vh auto', padding: '1rem', background: '#0f172a', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <h4 style={{ marginTop: 0 }}>Add user</h4>
            <div className="stack" style={{ gap: '0.5rem' }}>
              <div className="stack-compact">
                <label className="eyebrow">Name</label>
                <input
                  type="text"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Full name"
                />
              </div>
              <div className="stack-compact">
                <label className="eyebrow">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
                  placeholder="user@example.com"
                />
              </div>
              <div className="stack-compact">
                <label className="eyebrow">Role</label>
                <select value={form.role} onChange={(e) => setForm((prev) => ({ ...prev, role: e.target.value }))}>
                  <option value="MANAGER">Manager</option>
                  <option value="STAFF">Staff</option>
                </select>
              </div>
              <div className="stack-compact">
                <label className="eyebrow">Temporary password</label>
                <input
                  type="text"
                  value={form.tempPassword}
                  onChange={(e) => setForm((prev) => ({ ...prev, tempPassword: e.target.value }))}
                  placeholder="At least 8 characters"
                />
              </div>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', marginTop: '0.75rem' }}>
              <button className="btn btn-secondary" type="button" onClick={() => setShowCreate(false)} disabled={busyAction === 'create'}>Cancel</button>
              <button className="btn" type="button" onClick={submitCreate} disabled={busyAction === 'create'}>
                {busyAction === 'create' ? 'Creating...' : 'Create user'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
