import { useEffect, useMemo, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill } from '../components/Layout.jsx';
import { useToasts } from '../notifications.jsx';

export default function Locations() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const [locations, setLocations] = useState([]);
  const [registers, setRegisters] = useState([]);
  const [form, setForm] = useState({ name: '', address: '', planId: '', registerName: '', locationId: '' });
  const [plans, setPlans] = useState([]);
  const [creatingRegister, setCreatingRegister] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [message, setMessage] = useState('');
const [revealed, setRevealed] = useState({});
const capabilities = auth?.capabilities || {};

  const load = async () => {
    if (!auth?.token) return;
    const [locs, regs, fetchedPlans] = await Promise.all([
      apiRequest('/api/locations', { token: auth.token }),
      apiRequest('/api/registers', { token: auth.token }),
      apiRequest('/api/billing/plans', { token: auth.token }),
    ]);
    setLocations(locs);
    setRegisters(regs);
    setPlans(fetchedPlans || []);
    setForm((f) => ({
      ...f,
      locationId: f.locationId || locs[0]?.id || '',
      planId: f.planId || fetchedPlans?.[0]?.id || '',
    }));
  };

  useEffect(() => {
    load();
  }, [auth]);

  const groupedRegisters = useMemo(() => {
    const map = {};
    registers.forEach((reg) => {
      const bucket = reg.locationId || 'unassigned';
      map[bucket] = map[bucket] || [];
      map[bucket].push(reg);
    });
    return map;
  }, [registers]);

  const planById = useMemo(() => {
    const map = {};
    (plans || []).forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [plans]);

  const currentPlan = useMemo(() => {
    if (!plans || !plans.length) return null;
    const locationPlanId = locations[0]?.planId;
    const planId = locationPlanId || form.planId || plans[0]?.id;
    return planById[planId] || plans[0] || null;
  }, [plans, planById, locations, form.planId]);

  const maxLocations = useMemo(() => {
    if (!currentPlan) return null;
    const raw = currentPlan?.limits?.locations ?? null;
    const asNumber = Number(raw);
    return Number.isFinite(asNumber) ? asNumber : null;
  }, [currentPlan]);

const atLocationLimit = useMemo(() => {
  if (!maxLocations) return false;
  return locations.length >= maxLocations;
}, [locations.length, maxLocations]);

const resolvedPlanName = useMemo(() => {
  return capabilities.planName || capabilities.planId || capabilities.plan || null;
}, [capabilities]);

const addLocation = async () => {
    if (savingLocation) return;
    if (atLocationLimit) {
      const singular = maxLocations === 1 ? 'location' : 'locations';
      const limitMessage = `Your current plan only allows ${maxLocations} ${singular}. Upgrade your plan to add more locations.`;
      setMessage(limitMessage);
      addToast({ type: 'error', message: limitMessage });
      return;
    }
    if (!form.planId) {
      setMessage('Please select a plan for this location.');
      return;
    }
    setSavingLocation(true);
    try {
      const saved = await apiRequest('/api/locations', {
        method: 'POST',
        token: auth.token,
        body: { name: form.name, address: form.address, planId: form.planId },
      });
      setForm((f) => ({ ...f, name: '', address: '', locationId: saved.id }));
      setMessage('Location created');
      addToast({ type: 'success', message: 'Location created' });
      load();
    } finally {
      setSavingLocation(false);
    }
  };

  const editLocation = async (loc) => {
    const name = window.prompt('Location name', loc.name);
    const address = window.prompt('Address', loc.address || '');
    if (!name) return;
    await apiRequest(`/api/locations/${loc.id}`, { method: 'PATCH', token: auth.token, body: { name, address } });
    setMessage('Location updated');
    addToast({ type: 'success', message: 'Location updated' });
    load();
  };

  const deleteLocation = async (loc) => {
    if (!window.confirm(`Delete location "${loc.name}" and its registers?`)) return;
    await apiRequest(`/api/locations/${loc.id}`, { method: 'DELETE', token: auth.token });
    setMessage('Location deleted');
    addToast({ type: 'success', message: 'Location deleted' });
    load();
  };

  const addRegister = async (locationId) => {
    if (creatingRegister) return;
    if (!locationId) return;
    setCreatingRegister(true);
    try {
      const register = await apiRequest('/api/registers', { method: 'POST', token: auth.token, body: { name: form.registerName || 'Register', locationId } });
      setForm((f) => ({ ...f, registerName: '' }));
      setMessage('Register created');
      addToast({ type: 'success', message: `Register "${register.name}" created` });
      setRevealed((prev) => ({ ...prev, [register.id]: true }));
      await load();
    } catch (err) {
      const friendly = getErrorMessage(err, 'Unable to create register');
      setMessage(friendly);
      addToast({ type: 'error', message: friendly });
    } finally {
      setCreatingRegister(false);
    }
  };

  const editRegister = async (reg) => {
    const name = window.prompt('Register name', reg.name);
    if (!name) return;
    await apiRequest(`/api/registers/${reg.id}`, { method: 'PATCH', token: auth.token, body: { name } });
    setMessage('Register updated');
    addToast({ type: 'success', message: 'Register updated' });
    load();
  };

  const deleteRegister = async (reg) => {
    if (!window.confirm(`Delete register "${reg.name}"?`)) return;
    await apiRequest(`/api/registers/${reg.id}`, { method: 'DELETE', token: auth.token });
    setMessage('Register deleted');
    addToast({ type: 'success', message: 'Register deleted' });
    load();
  };

  const copyKey = async (key) => {
    try {
      if (!key) return;
      await navigator.clipboard?.writeText(key);
      addToast({ type: 'success', message: 'API key copied' });
    } catch (err) {
      addToast({ type: 'error', message: 'Could not copy key' });
    }
  };

  const maskKey = (key) => {
    if (!key) return '--------';
    const tail = key.slice(-6);
    return '********' + tail;
  };

  return (
    <div className="stack">
      {message && <Pill tone="contrast">{message}</Pill>}

      <Card
        title="Expansion"
        subtitle="Add location"
        style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.5rem', padding: '1rem' }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
          <input
            style={{ flex: '1 1 240px', minWidth: 200 }}
            placeholder="Location name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            disabled={atLocationLimit}
          />
          <input
            style={{ flex: '2 1 320px', minWidth: 260 }}
            placeholder="Address"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            disabled={atLocationLimit}
          />
          <select
            style={{ flex: '1 1 200px', minWidth: 180 }}
            value={form.planId}
            onChange={(e) => setForm({ ...form, planId: e.target.value })}
            disabled={atLocationLimit}
          >
            {(plans || []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} (up to {p.maxRegistersPerLocation || '-'} registers)
              </option>
            ))}
          </select>
          <button className="btn" onClick={addLocation} disabled={!form.name || savingLocation || atLocationLimit} style={{ alignSelf: 'stretch', minWidth: 160 }}>
            {savingLocation ? 'Saving...' : 'Save location'}
          </button>
        </div>
        {atLocationLimit && (
          <Pill tone="warn" style={{ marginTop: '0.5rem' }}>
            You’ve reached the maximum number of locations for your current plan. Upgrade in Billing to add more.
          </Pill>
        )}
      </Card>

      <Card title="Locations" subtitle="Sites" style={{ width: '100%' }}>
        <div className="stack">
          {locations.map((loc) => {
            const plan = planById[loc.planId] || null;
            const maxRegisters = plan?.maxRegistersPerLocation
              ?? plan?.limits?.maxRegistersPerLocation
              ?? capabilities.maxRegistersPerLocation
              ?? capabilities.registersPerLocation
              ?? null;
            const registerCount = (groupedRegisters[loc.id] || []).length;
            const atLimit = maxRegisters ? registerCount >= maxRegisters : false;
            const planName = plan?.name || resolvedPlanName || loc.planId || 'Unknown';
            return (
              <div key={loc.id} className="card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <p className="eyebrow">{loc.name}</p>
                    <p className="muted">{loc.address || 'No address provided'}</p>
                    <p className="muted" style={{ marginTop: '0.25rem' }}>
                      Plan: {planName}{maxRegisters ? ` - Max registers: ${maxRegisters}` : ''}
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="btn btn-secondary" onClick={() => editLocation(loc)}>Edit</button>
                    <button className="btn btn-secondary" onClick={() => deleteLocation(loc)}>Delete</button>
                  </div>
                </div>

                <div>
                  <p className="eyebrow">Add register</p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <input
                      style={{ flex: '1 1 240px', minWidth: 220 }}
                      placeholder="Register name"
                      value={form.locationId === loc.id ? form.registerName : ''}
                      onChange={(e) => setForm({ ...form, registerName: e.target.value, locationId: loc.id })}
                      disabled={atLimit}
                    />
                    <button className="btn" onClick={() => addRegister(loc.id)} disabled={creatingRegister || !form.registerName || form.locationId !== loc.id || atLimit}>
                      {creatingRegister ? 'Creating...' : 'Create register'}
                    </button>
                  </div>
                  {atLimit && (
                    <p className="muted" style={{ marginTop: '0.35rem' }}>
                      Your current plan allows up to {maxRegisters} registers at this location. Upgrade in Billing or create a new location to add additional registers.
                    </p>
                  )}
                </div>

                <div className="stack">
                  <p className="eyebrow">Registers</p>
                  {(groupedRegisters[loc.id] || []).length === 0 && <p className="muted">No registers yet.</p>}
                  {(groupedRegisters[loc.id] || []).map((reg) => {
                    const isRevealed = revealed[reg.id];
                    return (
                      <div key={reg.id} className="card" style={{ padding: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
                        <div>
                          <p className="eyebrow">{reg.name}</p>
                          <p className="muted">Status: {reg.status || 'unknown'}</p>
                          <p className="muted" style={{ marginTop: '0.25rem' }}>Location: {loc.name}</p>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <span className="pill pill-contrast">{isRevealed ? reg.apiKey : maskKey(reg.apiKey)}</span>
                          <button className="btn btn-secondary" onClick={() => setRevealed((prev) => ({ ...prev, [reg.id]: !prev[reg.id] }))}>
                            {isRevealed ? 'Hide' : 'Show'}
                          </button>
                          <button className="btn btn-secondary" onClick={() => copyKey(reg.apiKey)}>Copy</button>
                          <button className="btn btn-secondary" onClick={() => editRegister(reg)}>Rename</button>
                          <button className="btn btn-secondary" onClick={() => deleteRegister(reg)}>Delete</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      {groupedRegisters.unassigned && groupedRegisters.unassigned.length > 0 && (
        <Card title="Unassigned registers" subtitle="Assign to a location">
          <p className="muted">These registers are missing a location and cannot be reassigned here.</p>
          {groupedRegisters.unassigned.map((reg) => (
            <div key={reg.id} className="card" style={{ padding: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem' }}>
              <div>
                <p className="eyebrow">{reg.name}</p>
                <p className="muted">No location assigned</p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span className="pill pill-contrast">{revealed[reg.id] ? reg.apiKey : maskKey(reg.apiKey)}</span>
                <button className="btn btn-secondary" onClick={() => setRevealed((prev) => ({ ...prev, [reg.id]: !prev[reg.id] }))}>
                  {revealed[reg.id] ? 'Hide' : 'Show'}
                </button>
                <button className="btn btn-secondary" onClick={() => copyKey(reg.apiKey)}>Copy</button>
                <button className="btn btn-secondary" onClick={() => editRegister(reg)}>Rename</button>
                <button className="btn btn-secondary" onClick={() => deleteRegister(reg)}>Delete</button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}











