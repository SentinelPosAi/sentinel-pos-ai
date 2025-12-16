import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill } from '../components/Layout.jsx';
import { useToasts } from '../notifications.jsx';
import { derivePlanCapabilities } from '../utils/planCapabilities.js';

export default function Onboarding() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const navigate = useNavigate();
  const [locations, setLocations] = useState([]);
  const [registers, setRegisters] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [plans, setPlans] = useState([]);
  const [tenantPlanId, setTenantPlanId] = useState('');
  const [activeLocationId, setActiveLocationId] = useState('');
  const [locationForm, setLocationForm] = useState({ name: '', address: '', planId: '' });
  const [registerForm, setRegisterForm] = useState({ name: '' });
  const [cameraForm, setCameraForm] = useState({ name: '', streamUrl: '', registerId: '', locationId: '' });
  const [message, setMessage] = useState('');
  const [initialLoading, setInitialLoading] = useState(false);
  const [initialError, setInitialError] = useState('');
  const [savingLocation, setSavingLocation] = useState(false);
  const [creatingRegister, setCreatingRegister] = useState(false);
  const [creatingCamera, setCreatingCamera] = useState(false);
  const [revealed, setRevealed] = useState({});
  const [cameraKeyVisible, setCameraKeyVisible] = useState({});
  const [cameraError, setCameraError] = useState('');

  const activeLocation = useMemo(
    () => locations.find((l) => l.id === activeLocationId) || locations[0],
    [locations, activeLocationId],
  );

  const forcedTrialPlanId = useMemo(
    () => ((tenantPlanId === 'plan-trial' || auth?.capabilities?.planId === 'plan-trial') ? 'plan-trial' : ''),
    [auth?.capabilities?.planId, tenantPlanId],
  );

  const effectivePlanId = useMemo(() => {
    if (forcedTrialPlanId) return forcedTrialPlanId;
    if (activeLocation?.planId === 'plan-trial' && tenantPlanId && tenantPlanId !== 'plan-trial') {
      return tenantPlanId;
    }
    return activeLocation?.planId || tenantPlanId || auth?.capabilities?.planId || '';
  }, [activeLocation?.planId, auth?.capabilities?.planId, forcedTrialPlanId, tenantPlanId]);

  const activePlan = useMemo(
    () => plans.find((p) => p.id === effectivePlanId) || null,
    [plans, effectivePlanId],
  );

  const activePlanCapabilities = useMemo(
    () => derivePlanCapabilities({ planId: effectivePlanId, plans, fallback: auth?.capabilities || {} }),
    [auth?.capabilities, effectivePlanId, plans],
  );

  const locationRegisters = useMemo(
    () => (registers || []).filter((r) => r.locationId === activeLocation?.id),
    [registers, activeLocation],
  );

  const locationCameras = useMemo(
    () => (cameras || []).filter((cam) => cam.locationId === activeLocation?.id),
    [cameras, activeLocation],
  );
  const usedRegisterIds = useMemo(() => new Set(locationCameras.map((c) => c.registerId).filter(Boolean)), [locationCameras]);
  const availableRegisters = useMemo(
    () => locationRegisters.filter((r) => !usedRegisterIds.has(r.id)),
    [locationRegisters, usedRegisterIds],
  );

  const load = async (silent = false) => {
    if (!auth?.token) return;
    if (!silent) setInitialLoading(true);
    setInitialError('');
    try {
      const [locs, regs, availablePlans, cams, profile] = await Promise.all([
        apiRequest('/api/locations', { token: auth.token }),
        apiRequest('/api/registers', { token: auth.token }),
        apiRequest('/api/billing/plans', { token: auth.token }),
        apiRequest('/api/cameras', { token: auth.token }).catch(() => []),
        apiRequest('/api/account/profile', { token: auth.token }).catch(() => null),
      ]);
      const resolvedPlanId = profile?.subscription?.planId || profile?.tenant?.planId || auth?.capabilities?.planId || '';
      const trialPlanId = resolvedPlanId === 'plan-trial' ? 'plan-trial' : '';
      setTenantPlanId(resolvedPlanId);
      setLocations(locs);
      setRegisters(regs);
      setCameras(cams || []);
      setPlans(availablePlans || []);
      const preferredPlanId = trialPlanId
        || resolvedPlanId
        || (availablePlans || []).find((p) => p.id !== 'plan-trial')?.id
        || availablePlans?.[0]?.id
        || '';
      if (!activeLocationId && locs[0]?.id) {
        setActiveLocationId(locs[0].id);
        setLocationForm({
          name: locs[0].name || '',
          address: locs[0].address || '',
          planId: trialPlanId
            || ((locs[0].planId === 'plan-trial' && preferredPlanId && preferredPlanId !== 'plan-trial')
              ? preferredPlanId
              : (locs[0].planId || preferredPlanId)),
        });
      } else if (!locationForm.planId && preferredPlanId) {
        setLocationForm((prev) => ({ ...prev, planId: preferredPlanId }));
      }
    } catch (err) {
      setInitialError(getErrorMessage(err, 'Unable to load onboarding data'));
    } finally {
      if (!silent) setInitialLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth]);

  useEffect(() => {
    if (activeLocation) {
      setLocationForm((prev) => {
        const fallbackPlanId = prev.planId || tenantPlanId || plans?.[0]?.id || '';
        const planId = forcedTrialPlanId
          || ((activeLocation.planId === 'plan-trial' && tenantPlanId && tenantPlanId !== 'plan-trial')
            ? tenantPlanId
            : (activeLocation.planId || fallbackPlanId));
        return {
          ...prev,
          name: activeLocation.name || '',
          address: activeLocation.address || '',
          planId,
        };
      });
    }
  }, [activeLocation?.id, forcedTrialPlanId, plans, tenantPlanId]);

  useEffect(() => {
    if (activeLocation?.id) {
      setCameraForm((prev) => {
        const registerInScope = locationRegisters.find((r) => r.id === prev.registerId);
        const nextRegister = registerInScope && !usedRegisterIds.has(registerInScope.id)
          ? registerInScope.id
          : (availableRegisters[0]?.id || '');
        return {
          ...prev,
          locationId: activeLocation.id,
          registerId: nextRegister,
        };
      });
    }
  }, [activeLocation?.id, locationRegisters, usedRegisterIds, availableRegisters]);

  const saveLocation = async () => {
    if (!locationForm.name) {
      setMessage('Location name is required');
      return;
    }
    if (!locationForm.planId) {
      setMessage('Please choose a plan for this location.');
      return;
    }
    setSavingLocation(true);
    setMessage('');
    try {
      let saved;
      if (activeLocation?.id) {
        saved = await apiRequest(`/api/locations/${activeLocation.id}`, {
          method: 'PATCH',
          token: auth.token,
          body: { name: locationForm.name, address: locationForm.address, planId: locationForm.planId },
        });
      } else {
        saved = await apiRequest('/api/locations', {
          method: 'POST',
          token: auth.token,
          body: { name: locationForm.name, address: locationForm.address, planId: locationForm.planId },
        });
      }
      setMessage(`Saved location "${saved.name}"`);
      setActiveLocationId(saved.id);
      addToast({ type: 'success', message: `Location "${saved.name}" saved` });
      await load(true);
    } catch (err) {
      const friendly = getErrorMessage(err, 'Unable to save location');
      setMessage(friendly);
      addToast({ type: 'error', message: friendly });
    } finally {
      setSavingLocation(false);
    }
  };

  const createRegister = async () => {
    if (!activeLocation?.id || creatingRegister) return;
    if (!registerForm.name) {
      setMessage('Register name is required');
      return;
    }
    if (maxRegisters !== null && locationRegisters.length >= maxRegisters) {
      const lockedMessage = `Your current plan allows up to ${maxRegisters} registers at this location. Upgrade in Billing or create a new location to add more.`;
      setMessage(lockedMessage);
      addToast({ type: 'error', message: lockedMessage });
      return;
    }
    setCreatingRegister(true);
    setMessage('');
    try {
      const register = await apiRequest('/api/registers', {
        method: 'POST',
        token: auth.token,
        body: { name: registerForm.name || 'Register', locationId: activeLocation.id },
      });
      setRegisterForm({ name: '' });
      addToast({ type: 'success', message: `Register "${register.name}" created for ${activeLocation.name}` });
      setRevealed((prev) => ({ ...prev, [register.id]: true }));
      await load(true);
    } catch (err) {
      const friendly = getErrorMessage(err, 'Unable to create register');
      setMessage(friendly);
      addToast({ type: 'error', message: friendly });
    } finally {
      setCreatingRegister(false);
    }
  };

  const createCamera = async () => {
    if (!activeLocation?.id || creatingCamera) return;
    if (cameraLinkingLocked) {
      const trialMsg = 'Camera linking is disabled on the trial plan. Upgrade your plan to connect cameras.';
      setMessage(trialMsg);
      addToast({ type: 'error', message: trialMsg });
      navigate('/app/billing?from=onboarding-cameras');
      return;
    }
    if (!cameraForm.registerId) {
      setCameraError('Each camera must be assigned to a register.');
      return;
    }
    const maxCameras = Number.isFinite(Number(activePlanCapabilities.maxCamerasPerLocation))
      ? Number(activePlanCapabilities.maxCamerasPerLocation)
      : null;
    if (maxCameras !== null && locationCameras.length >= maxCameras) {
      const lockedMessage = 'This location has reached its camera limit for your current plan. Upgrade your plan to add more cameras.';
      setMessage(lockedMessage);
      addToast({ type: 'error', message: lockedMessage });
      return;
    }
    if (!cameraForm.name) {
      setMessage('Camera name is required');
      return;
    }
    setCameraError('');
    setCreatingCamera(true);
    setMessage('');
    const requestedName = cameraForm.name;
    const streamValue = (cameraForm.streamUrl || '').trim();
    try {
      await apiRequest('/api/cameras', {
        method: 'POST',
        token: auth.token,
        body: {
          name: requestedName,
          streamUrl: streamValue || null,
          rtspUrl: streamValue || null,
          locationId: activeLocation.id,
          registerId: cameraForm.registerId || undefined,
        },
      });
      setCameraForm((prev) => ({
        ...prev,
        name: '',
        streamUrl: '',
        registerId: prev.registerId,
      }));
      addToast({ type: 'success', message: `Camera "${requestedName}" created for ${activeLocation.name}` });
      await load(true);
    } catch (err) {
      const friendly = getErrorMessage(err, 'Unable to create camera');
      setMessage(friendly);
      addToast({ type: 'error', message: friendly });
    } finally {
      setCreatingCamera(false);
    }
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
    return `********${tail}`;
  };

  const stepComplete = activeLocation?.id;
  const maxRegisters = Number.isFinite(Number(activePlanCapabilities.maxRegistersPerLocation))
    ? Number(activePlanCapabilities.maxRegistersPerLocation)
    : null;
  const atLimit = maxRegisters !== null ? locationRegisters.length >= maxRegisters : false;
  const maxCameras = Number.isFinite(Number(activePlanCapabilities.maxCamerasPerLocation))
    ? Number(activePlanCapabilities.maxCamerasPerLocation)
    : null;
  const camerasAtLimit = maxCameras !== null ? locationCameras.length >= maxCameras : false;
  const cameraLinkingLocked = !activePlanCapabilities.canLinkCameras;
  const cameraCreationLocked = cameraLinkingLocked || camerasAtLimit;
  const formatLimit = (value) => {
    if (value === null || value === undefined) return 'unlimited';
    const numeric = Number(value);
    return Number.isNaN(numeric) ? 'unlimited' : numeric;
  };

  return (
    <div className="stack">
      {initialError && (
        <Card title="Onboarding error">
          <p className="muted" style={{ color: 'var(--warn)' }}>{initialError}</p>
          <button className="btn btn-secondary" onClick={load} disabled={initialLoading}>
            {initialLoading ? 'Retrying...' : 'Retry'}
          </button>
        </Card>
      )}
      {initialLoading && <p className="muted">Loading your onboarding data...</p>}
      {!initialLoading && (
        <>
      {message && <Pill tone="warn">{message}</Pill>}

      <Card title="Step 1 - Location" subtitle="Create your site first">
        <p className="muted">Save your location before adding any registers.</p>
        <div className="form-grid" style={{ marginTop: '0.75rem' }}>
          <input
            placeholder="Business / Location name"
            value={locationForm.name}
            onChange={(e) => setLocationForm((f) => ({ ...f, name: e.target.value }))}
          />
          <input
            placeholder="Address"
            value={locationForm.address}
            onChange={(e) => setLocationForm((f) => ({ ...f, address: e.target.value }))}
          />
          <select
            value={locationForm.planId}
            onChange={(e) => {
              if (forcedTrialPlanId) {
                navigate('/app/billing?from=onboarding-plan-change');
                return;
              }
              setLocationForm((f) => ({ ...f, planId: e.target.value }));
            }}
            disabled={Boolean(forcedTrialPlanId)}
          >
            {(plans || []).map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name}
                {' '}
                (registers: {formatLimit(plan.maxRegistersPerLocation ?? plan.limits?.registers)}, cameras: {plan.capabilities?.canLinkCameras === false ? 0 : formatLimit(plan.maxCamerasPerLocation)})
              </option>
            ))}
          </select>
          {forcedTrialPlanId && (
            <p className="muted">
              You are on the Trial plan (Starter limits) and cannot change plans here. Visit Billing to upgrade.
            </p>
          )}
        </div>
        <button className="btn" style={{ marginTop: '0.75rem' }} onClick={saveLocation} disabled={savingLocation || !locationForm.name}>
          {savingLocation ? 'Saving...' : activeLocation?.id ? 'Update location' : 'Save location'}
        </button>
        {stepComplete && <p className="muted" style={{ marginTop: '0.5rem' }}>Location saved. Proceed to Connectivity & Integration.</p>}
      </Card>

      <Card title="Step 2 - Connectivity & Integration" subtitle="Link registers to this location">
        {!stepComplete && <Pill tone="warn">Save a location to unlock register setup.</Pill>}
        {stepComplete && (
          <>
            <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
              <div>
                <p className="eyebrow">Current location</p>
                <select value={activeLocation?.id || ''} onChange={(e) => setActiveLocationId(e.target.value)}>
                  {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                </select>
                <p className="muted" style={{ marginTop: '0.35rem' }}>{activeLocation?.address || 'No address provided'}</p>
                <p className="muted" style={{ marginTop: '0.35rem' }}>
                  Plan: {activePlanCapabilities.planName || activePlan?.name || activeLocation?.planId || auth?.capabilities?.planName || 'Unknown'}
                  {maxRegisters !== null ? ` - Max registers: ${maxRegisters}` : ''}
                  {` - Max cameras: ${cameraLinkingLocked ? '0 (upgrade to enable)' : formatLimit(maxCameras)}`}
                </p>
              </div>
              <div>
                <p className="eyebrow">Add register</p>
                <input
                  placeholder="Register name (e.g. Front Counter POS)"
                  value={registerForm.name}
                  onChange={(e) => setRegisterForm({ name: e.target.value })}
                  disabled={!stepComplete || atLimit}
                />
                <button className="btn" style={{ marginTop: '0.5rem' }} onClick={createRegister} disabled={!stepComplete || creatingRegister || !registerForm.name || atLimit}>
                  {creatingRegister ? 'Creating...' : 'Create register'}
                </button>
                {atLimit && (
                  <p className="muted" style={{ marginTop: '0.35rem' }}>
                    Your current plan allows up to {maxRegisters} registers at this location. Upgrade in Billing or create a new location to add additional registers.
                  </p>
                )}
              </div>
            </div>

            <div className="stack">
              <p className="eyebrow">Registers for this location</p>
              {locationRegisters.length === 0 && <p className="muted">No registers yet. Add your first register to generate an API key.</p>}
              {locationRegisters.map((reg) => {
                const isRevealed = revealed[reg.id];
                return (
                  <div key={reg.id} className="card" style={{ padding: '1rem', display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                    <div>
                      <p className="eyebrow">{reg.name}</p>
                      <p className="muted">{activeLocation?.name}</p>
                      {reg.createdAt && <p className="muted">Created: {new Date(reg.createdAt).toLocaleString()}</p>}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.35rem' }}>
                      <p className="pill pill-contrast">{isRevealed ? reg.apiKey : maskKey(reg.apiKey)}</p>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <button className="btn btn-secondary" onClick={() => setRevealed((prev) => ({ ...prev, [reg.id]: !prev[reg.id] }))}>
                          {isRevealed ? 'Hide' : 'Show'}
                        </button>
                        <button className="btn btn-secondary" onClick={() => copyKey(reg.apiKey)}>Copy API key</button>
                      </div>
                      <p className="muted" style={{ maxWidth: 260, textAlign: 'right' }}>Paste this key into your POS or camera agent.</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>

      <div id="cameras-step">
        <Card title="Step 3 - Link Cameras to Locations & Registers" subtitle="Each register can only be linked to one camera">
          {!stepComplete && <Pill tone="warn">Save a location to unlock camera setup.</Pill>}
          {stepComplete && (
            <div style={{ position: 'relative' }}>
              {cameraLinkingLocked && (
                <div style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'rgba(0, 0, 0, 0.55)',
                  color: '#fff',
                  zIndex: 2,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  gap: '0.35rem',
                  padding: '1rem',
                  borderRadius: 8,
                }}
                >
                  <p className="eyebrow" style={{ color: '#fff', margin: 0 }}>Upgrade required</p>
                  <p style={{ margin: 0 }}>Camera linking is disabled on the trial plan.</p>
                  <p className="muted" style={{ margin: 0, color: 'rgba(255,255,255,0.8)' }}>
                    Upgrade your subscription to connect cameras and sync them to registers.
                  </p>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button className="btn" onClick={() => navigate('/app/billing?from=onboarding-cameras')}>Upgrade plan</button>
                    <button className="btn btn-secondary" onClick={() => navigate('/app/billing?from=onboarding-cameras-info')}>View plans</button>
                  </div>
                </div>
              )}
              <div aria-disabled={cameraLinkingLocked} style={cameraLinkingLocked ? { opacity: 0.45, pointerEvents: 'none' } : {}}>
                <p className="muted">Add cameras so Sentinel can watch your registers in real time. Each camera must be linked to a register.</p>
                <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
                  <div>
                    <p className="eyebrow">Location</p>
                    <select value={activeLocation?.id || ''} onChange={(e) => setActiveLocationId(e.target.value)}>
                      {locations.map((loc) => <option key={loc.id} value={loc.id}>{loc.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <p className="eyebrow">Camera name</p>
                    <input
                      placeholder="Front Counter Cam"
                      value={cameraForm.name}
                      onChange={(e) => setCameraForm((prev) => ({ ...prev, name: e.target.value }))}
                      disabled={cameraCreationLocked}
                    />
                  </div>
                  <div>
                    <p className="eyebrow">Assign register to this camera (required)</p>
                    <select
                      value={cameraForm.registerId}
                      onChange={(e) => {
                        setCameraError('');
                        setCameraForm((prev) => ({ ...prev, registerId: e.target.value }));
                      }}
                      disabled={cameraCreationLocked || !availableRegisters.length}
                    >
                      <option value="">Select register</option>
                      {availableRegisters.map((reg) => <option key={reg.id} value={reg.id}>{reg.name}</option>)}
                    </select>
                    {!availableRegisters.length && (
                      <p className="muted">All registers already have cameras. Free a register or upgrade to add another camera.</p>
                    )}
                    {cameraError && <p className="muted" style={{ color: 'var(--warn)' }}>{cameraError}</p>}
                  </div>
                  <div>
                    <p className="eyebrow">Camera RTSP / Stream URL (optional)</p>
                    <input
                      placeholder="rtsp://..."
                      value={cameraForm.streamUrl}
                      onChange={(e) => setCameraForm((prev) => ({ ...prev, streamUrl: e.target.value }))}
                      disabled={cameraCreationLocked}
                    />
                  </div>
                </div>
                <button
                  className="btn"
                  onClick={createCamera}
                  disabled={creatingCamera || !cameraForm.name || cameraCreationLocked || !availableRegisters.length}
                >
                  {creatingCamera ? 'Creating...' : 'Add camera'}
                </button>
                {cameraLinkingLocked && (
                  <p className="muted" style={{ marginTop: '0.35rem' }}>
                    Camera linking is disabled on the trial plan. Upgrade your plan to connect cameras.
                  </p>
                )}
                {!cameraLinkingLocked && camerasAtLimit && (
                  <p className="muted" style={{ marginTop: '0.35rem' }}>
                    This location has reached its camera limit. Upgrade your plan to attach more cameras.
                  </p>
                )}

                <div className="stack" style={{ marginTop: '1rem' }}>
                  <p className="eyebrow">Cameras for this location</p>
                  {locationCameras.length === 0 && (
                    <p className="muted">No cameras yet. Add one to start linking detections to POS activity.</p>
                  )}
                  {locationCameras.map((cam) => (
                    <div key={cam.id} className="card" style={{ padding: '0.75rem', display: 'flex', justifyContent: 'space-between', gap: '1rem' }}>
                      <div>
                        <p className="eyebrow">{cam.name}</p>
                        <p className="muted">Location: {activeLocation?.name || 'Unknown'}</p>
                        <p className="muted">Register: {cam.registerId ? locationRegisters.find((r) => r.id === cam.registerId)?.name || cam.registerId : 'Not mapped yet'}</p>
                        <p className="muted">Stream URL: {cam.streamUrl || 'Not provided'}</p>
                        {cam.createdAt && <p className="muted">Created: {new Date(cam.createdAt).toLocaleString()}</p>}
                      </div>
                      <div style={{ textAlign: 'right', display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '0.35rem' }}>
                        <p className="muted">Ingest key</p>
                        <p className="pill pill-contrast" style={{ marginBottom: '0.35rem' }}>
                          {cameraKeyVisible[cam.id] ? cam.ingestKey : maskKey(cam.ingestKey)}
                        </p>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          <button className="btn btn-secondary" onClick={() => setCameraKeyVisible((prev) => ({ ...prev, [cam.id]: !prev[cam.id] }))}>
                            {cameraKeyVisible[cam.id] ? 'Hide key' : 'Show key'}
                          </button>
                          <button className="btn btn-secondary" onClick={() => copyKey(cam.ingestKey)}>Copy key</button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </Card>
      </div>
        </>
      )}
    </div>
  );
}
