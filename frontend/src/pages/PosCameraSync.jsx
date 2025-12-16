import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_URL, apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, ErrorBanner, Pill, Spinner } from '../components/Layout.jsx';
import UpgradeBanner from '../components/UpgradeBanner.jsx';
import { derivePlanCapabilities, hasCapability } from '../utils/planCapabilities.js';

const POS_PROVIDERS = [
  {
    id: 'demo-local',
    label: 'Demo mode (LOCAL connector)',
    description: 'Use this to simulate POS events and test Sentinel.',
    isImplemented: true,
    type: 'local',
    backendValue: 'DEMO_LOCAL',
  },
  {
    id: 'local-sentinel',
    label: 'Local Sentinel connector',
    description: 'For custom/local POS systems integrated via Sentinel\'s API.',
    isImplemented: true,
    type: 'local',
    backendValue: 'LOCAL_SENTINEL',
  },
  { id: 'square-cloud', label: 'Square (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'shopify-cloud', label: 'Shopify POS (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'clover-cloud', label: 'Clover (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'toast-cloud', label: 'Toast (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'lightspeed-cloud', label: 'Lightspeed (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'vend-lightspeed-cloud', label: 'Vend by Lightspeed (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'ncr-silver-cloud', label: 'NCR Silver (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'revel-cloud', label: 'Revel Systems (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'oracle-micros-cloud', label: 'Oracle Micros (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
  { id: 'spoton-cloud', label: 'SpotOn POS (cloud connector – coming soon)', isImplemented: false, type: 'cloud' },
];

export default function PosCameraSync() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [integration, setIntegration] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [registers, setRegisters] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [status, setStatus] = useState({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [initialError, setInitialError] = useState('');
  const [snapshot, setSnapshot] = useState(null);
  const [planId, setPlanId] = useState(auth?.capabilities?.planId || '');
  const [simulating, setSimulating] = useState(false);
  const [simulatingDetections, setSimulatingDetections] = useState(false);
  const [infoMessage, setInfoMessage] = useState('');
  const [posMapping, setPosMapping] = useState({});
  const [cameraKeyVisible, setCameraKeyVisible] = useState({});
  const [cameraMappingForm, setCameraMappingForm] = useState({ id: '', cameraId: '', registerId: '', registerLabel: '', notes: '' });
  const [savingMapping, setSavingMapping] = useState(false);
  const [selectedProviderId, setSelectedProviderId] = useState('demo-local');
  const [lastImplementedProviderId, setLastImplementedProviderId] = useState('demo-local');
  const [showTechDetails, setShowTechDetails] = useState(false);
  const [posKeyVisible, setPosKeyVisible] = useState(false);
  const tenantId = auth?.tenant?.id || auth?.user?.tenantId || auth?.tenantId || auth?.capabilities?.tenantId || '';
  const planCapabilities = useMemo(
    () => derivePlanCapabilities({ planId: planId || auth?.capabilities?.planId, fallback: auth?.capabilities || {} }),
    [auth?.capabilities, planId],
  );
  const canUseLocalConnector = hasCapability(planId || auth?.capabilities?.planId, 'pos.localConnector', { fallback: auth?.capabilities || {} });
  const canUseCameraMappings = hasCapability(planId || auth?.capabilities?.planId, 'cameras.mappings', { fallback: auth?.capabilities || {} });
  const cameraById = useMemo(
    () => Object.fromEntries((cameras || []).map((c) => [c.id, c])),
    [cameras],
  );
  const registerById = useMemo(
    () => Object.fromEntries((registers || []).map((r) => [r.id, r])),
    [registers],
  );
  const posLocked = !canUseLocalConnector;
  const hideKeys = planCapabilities.canViewRealPosKeys === false;
  const trialPosMessage = 'POS & camera sync is disabled on the trial plan. Upgrade to a paid plan to connect your POS and sync registers.';
  const goToBilling = (from = 'pos-sync') => navigate(`/app/billing?from=${from}`);
  const demoDetectionEnabled = import.meta.env.DEV;
  const notifySuccess = (msg) => {
    setInfoMessage(msg);
    setError('');
  };
  const applyIntegration = (integ) => {
    setIntegration(integ || null);
    const providerValue = (integ?.provider || '').toUpperCase();
    const matched = POS_PROVIDERS.find((p) => (p.backendValue || p.id).toUpperCase() === providerValue && p.isImplemented);
    const nextId = matched ? matched.id : 'demo-local';
    setSelectedProviderId(nextId);
    setLastImplementedProviderId(nextId);
  };

  const loadIntegration = async () => {
    try {
      const integ = await apiRequest('/api/pos/integration', { token: auth.token });
      applyIntegration(integ);
    } catch (err) {
      applyIntegration(null);
      throw err;
    }
  };

  const loadMappings = async () => {
    const data = await apiRequest('/api/mapping/registers-and-cameras', { token: auth.token });
    const cams = data.cameras || [];
    const regs = data.registers || [];
    const maps = data.mappings || [];
    setCameras(cams);
    setRegisters(regs);
    setMappings(maps);
    const cameraOnline = cams.filter((c) => c.status === 'online').length;
    const mappingComplete = maps.length >= Math.min(cams.length || 0, regs.length || 0) && cams.length > 0 && regs.length > 0;
    const posMappingComplete = regs.length ? regs.every((r) => r.externalRegisterId || r.externalRegisterLabel) : false;
    setStatus({
      camerasOnline: cameraOnline,
      camerasTotal: cams.length,
      mappingComplete,
      posMappingComplete,
      recentPosEvents: false,
    });
    const nextMapping = {};
    regs.forEach((r) => {
      nextMapping[r.id] = r.externalRegisterId || r.externalRegisterLabel || '';
    });
    setPosMapping(nextMapping);
  };

  const loadProfile = async () => {
    try {
      const profile = await apiRequest('/api/account/profile', { token: auth.token });
      const nextPlanId = profile?.subscription?.planId || profile?.tenant?.planId || auth?.capabilities?.planId || '';
      setPlanId(nextPlanId);
    } catch (err) {
      /* ignore */
    }
  };

  const bootstrap = async () => {
    if (!auth?.token) return;
    setLoading(true);
    setInitialError('');
    setError('');
    setInfoMessage('');
    try {
      await loadProfile();
      await loadIntegration();
      await loadMappings();
      await apiRequest('/api/pos/registers', { token: auth.token }).catch(() => null);
    } catch (err) {
      const message = getErrorMessage(err, 'Failed to load sync data');
      setInitialError(message);
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (auth?.capabilities?.planId) {
      setPlanId(auth.capabilities.planId);
    }
  }, [auth?.capabilities?.planId]);

  useEffect(() => {
    const cameraOnline = cameras.filter((c) => c.status === 'online').length;
    const mappingComplete = mappings.length >= Math.min(cameras.length || 0, registers.length || 0) && cameras.length > 0 && registers.length > 0;
    const posMappingComplete = registers.length ? registers.every((r) => r.externalRegisterId || r.externalRegisterLabel) : false;
    setStatus((prev) => ({
      ...prev,
      camerasOnline: cameraOnline,
      camerasTotal: cameras.length,
      mappingComplete,
      posMappingComplete,
    }));
  }, [cameras, registers, mappings]);

  useEffect(() => {
    if (!auth?.token) return;
    bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token]);

  const getProviderHelperText = (provider) => {
    if (!provider) return '';
    if (!provider.isImplemented) {
      return 'Cloud connectors for this POS are coming soon. For now, use Demo mode or the Local Sentinel connector to test Sentinel.';
    }
    if (provider.id === 'demo-local') {
      return 'Use Demo mode to simulate POS events and test Sentinel without connecting a real POS system.';
    }
    if (provider.id === 'local-sentinel') {
      return 'Use the Local Sentinel connector when your POS vendor integrates directly with Sentinel’s API. This works with any POS system, including local Trinidad & Caribbean providers.';
    }
    return '';
  };

  const handleProviderChange = async (event) => {
    const nextId = event.target.value;
    const provider = POS_PROVIDERS.find((p) => p.id === nextId);
    if (!provider) return;
    if (!provider.isImplemented) {
      setError('');
      setInfoMessage(`Support for ${provider.label} is coming soon. Use Demo or Local Sentinel connector for now.`);
      setSelectedProviderId(lastImplementedProviderId);
      return;
    }
    setError('');
    setInfoMessage('');
    setSelectedProviderId(provider.id);
    setLastImplementedProviderId(provider.id);
    try {
      const backendValue = provider.backendValue || provider.id.toUpperCase();
      const integ = await apiRequest('/api/pos/integration', { method: 'POST', token: auth.token, body: { provider: backendValue, status: 'NOT_CONNECTED' } });
      applyIntegration(integ);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not update provider'));
    }
  };

  const connectCloud = async () => {
    if (!integration?.provider) return;
    if (posLocked) {
      setError(trialPosMessage);
      goToBilling('pos-sync-connect');
      return;
    }
    try {
      const integ = await apiRequest(`/api/pos/integration/${integration.provider}/connect`, { method: 'POST', token: auth.token });
      handleConnectSuccess(integ);
      const pos = await apiRequest('/api/pos/registers', { token: auth.token });
      setPosRegisters(pos.registers || []);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to connect POS'));
    }
  };
  const handleConnectSuccess = (integ) => {
    notifySuccess('POS connected successfully');
    applyIntegration(integ);
  };

  const resetApiKey = async (registerId) => {
    if (posLocked) {
      setError(trialPosMessage);
      goToBilling('pos-sync-setup');
      return;
    }
    try {
      const res = await apiRequest(`/api/registers/${registerId}/api-key/reset`, { method: 'POST', token: auth.token });
      setRegisters((prev) => prev.map((r) => (r.id === registerId ? { ...r, apiKey: res.apiKey } : r)));
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to reset key'));
    }
  };

  const testCamera = async (cameraId) => {
    setSnapshot(null);
    try {
      const res = await apiRequest(`/api/cameras/${cameraId}/test`, { method: 'POST', token: auth.token });
      setSnapshot(res.details?.snapshot || res.snapshot || null);
      if (res.ok && res.status === 'success') {
        notifySuccess(res.message || 'Camera test succeeded');
      } else {
        setError(res.message || 'Camera test failed');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Camera test failed'));
    }
  };

  const buildDemoRegister = () => ({
    id: 'demo-register',
    name: 'Demo Front Register',
    status: 'online',
    locationId: 'demo-location',
    locationLabel: 'Demo Location',
    apiKey: 'DEMO-ONLY',
    externalProvider: 'LOCAL',
    externalRegisterId: 'POS-DEMO-1',
    externalRegisterLabel: 'Demo POS',
    isDemo: true,
  });

  const buildSampleCurl = (reg) => {
    const locationId = reg.locationId || reg.locationLabel || 'demo-location';
    const registerId = reg.id || 'demo-register';
    const payload = JSON.stringify({
      locationId,
      registerId,
      eventType: 'sale',
      amount: 19.99,
      timestamp: new Date().toISOString(),
      idempotencyKey: 'sample-idempotency-key-123',
    });
    const url = `${API_URL}/api/tenants/${tenantId || '<tenantId>'}/pos/events`;
    return `curl -X POST ${url} \\\n  -H "Content-Type: application/json" \\\n  -H "Authorization: Bearer <your_jwt_token>" \\\n  -d '${payload}'`;
  };

  const maskKey = (key) => {
    if (!key) return '--------';
    const tail = key.slice(-6);
    return `********${tail}`;
  };

  const getPrimaryRegister = () => registers.find((r) => !r.isDemo) || registers[0] || buildDemoRegister();

  const buildLocalConnectorPayload = (reg) => ({
    eventType: 'SALE',
    amount: 19.99,
    currency: 'TTD',
    posRegisterId: reg.externalRegisterId || reg.id || 'POS-1',
    occurredAt: new Date().toISOString(),
    metadata: {
      items: ['Item A', 'Item B'],
      receiptNumber: 'R001',
      cashierId: 'EMP01',
    },
  });

  const buildProductionPayload = (reg) => ({
    locationId: reg.locationId || reg.locationLabel || 'demo-location',
    registerId: reg.id || 'demo-register',
    eventType: 'sale',
    amount: 19.99,
    timestamp: new Date().toISOString(),
    idempotencyKey: 'sample-idempotency-key-123',
    metadata: {
      items: ['Item A', 'Item B'],
      receiptNumber: 'R001',
    },
  });

  const buildLocalConnectorCurl = (reg) => {
    const payload = JSON.stringify(buildLocalConnectorPayload(reg));
    const key = reg.apiKey || 'DEMO-ONLY';
    return `curl -X POST ${API_URL}/api/connectors/local/pos-events \\\n  -H \"Content-Type: application/json\" \\\n  -H \"X-Register-Key: ${key}\" \\\n  -d '${payload}'`;
  };

  const copyToClipboard = async (value, successMessage) => {
    if (!value) return;
    if (!navigator?.clipboard) {
      setError('Clipboard not available');
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      notifySuccess(successMessage);
    } catch (err) {
      setError('Unable to copy to clipboard');
    }
  };

  const handleCopyApiKey = async (reg) => {
    const key = reg.apiKey || 'DEMO-ONLY';
    await copyToClipboard(key, 'API key copied to clipboard');
  };

  const handleCopySampleCurl = async (reg) => {
    await copyToClipboard(buildSampleCurl(reg), 'Sample cURL copied to clipboard');
  };

  const handleCopyLocalPayload = async () => {
    const reg = getPrimaryRegister();
    await copyToClipboard(JSON.stringify(buildLocalConnectorPayload(reg), null, 2), 'Sample JSON copied');
  };

  const handleCopyLocalCurl = async () => {
    const reg = getPrimaryRegister();
    await copyToClipboard(buildLocalConnectorCurl(reg), 'Sample request copied');
  };

  const handleCopyProdUrl = async () => {
    const url = `${API_URL}/api/tenants/${tenantId || '{tenantId}'}/pos/events`;
    await copyToClipboard(url, 'Production endpoint copied');
  };

  const handleCopyProdPayload = async () => {
    const reg = getPrimaryRegister();
    await copyToClipboard(JSON.stringify(buildProductionPayload(reg), null, 2), 'Sample JSON copied');
  };

  const handleCopyProdCurl = async () => {
    const reg = getPrimaryRegister();
    await copyToClipboard(buildSampleCurl(reg), 'Production cURL copied');
  };

  const handleCopyCameraKey = async (cam) => {
    if (!cam?.ingestKey) {
      setError('No ingest key available for this camera');
      return;
    }
    await copyToClipboard(cam.ingestKey, 'Camera ingest key copied to clipboard');
  };

  const handleSimulateTraffic = async () => {
    setSimulating(true);
    setInfoMessage('');
    setError('');
    try {
      await apiRequest('/api/dev/simulate-pos-traffic', {
        method: 'POST',
        token: auth.token,
        body: { pattern: 'mixed', count: 50 },
      });
      notifySuccess('Demo POS events generated');
    } catch (err) {
      const msg = err?.payload?.errors ? err.payload.errors.join('; ') : getErrorMessage(err, 'Failed to simulate POS traffic');
      setError(msg);
    } finally {
      setSimulating(false);
    }
  };

  const handleSimulateDetections = async () => {
    if (!demoDetectionEnabled) return;
    setSimulatingDetections(true);
    setInfoMessage('');
    setError('');
    try {
      await apiRequest('/api/dev/simulate-camera-detections', {
        method: 'POST',
        token: auth.token,
        body: {},
      });
      notifySuccess('Demo camera detections and clips generated');
      loadMappings();
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to generate camera detections'));
    } finally {
      setSimulatingDetections(false);
    }
  };

  const handleSavePosMapping = async (registerId) => {
    if (!registerId || registerId === 'demo-register') {
      notifySuccess('Demo register mapping shown for reference.');
      return;
    }
    try {
      await apiRequest(`/api/registers/${registerId}`, {
        method: 'PATCH',
        token: auth.token,
        body: { externalRegisterId: posMapping[registerId] || '', externalRegisterLabel: posMapping[registerId] || '' },
      });
      notifySuccess('POS register mapping saved');
      loadMappings();
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to save POS register mapping'));
    }
  };

  const handleSaveCameraMapping = async () => {
    if (!canUseCameraMappings) {
      setError('Upgrade your plan to enable camera-to-register mappings.');
      return;
    }
    if (!cameraMappingForm.cameraId || !cameraMappingForm.registerId) {
      setError('Select both a camera and a register to map.');
      return;
    }
    setSavingMapping(true);
    setError('');
    try {
      const payload = {
        id: cameraMappingForm.id || undefined,
        cameraId: cameraMappingForm.cameraId,
        registerId: cameraMappingForm.registerId,
        registerLabel: cameraMappingForm.registerLabel || undefined,
        notes: cameraMappingForm.notes || undefined,
      };
      const mapping = await apiRequest('/api/camera-mappings', { method: 'POST', token: auth.token, body: payload });
      setMappings((prev) => {
        const exists = prev.find((m) => m.id === mapping.id);
        if (exists) return prev.map((m) => (m.id === mapping.id ? mapping : m));
        return [...prev, mapping];
      });
      setCameraMappingForm({ id: '', cameraId: '', registerId: '', registerLabel: '', notes: '' });
      notifySuccess('Mapping saved');
    } catch (err) {
      if (err?.status === 409) {
        setError('This camera is already mapped to that register.');
      } else {
        setError(getErrorMessage(err, 'Failed to save mapping'));
      }
    } finally {
      setSavingMapping(false);
    }
  };

  const handleEditCameraMapping = (mapping) => {
    setCameraMappingForm({
      id: mapping.id,
      cameraId: mapping.cameraId,
      registerId: mapping.registerId,
      registerLabel: mapping.registerLabel || '',
      notes: mapping.notes || '',
    });
  };

  const handleDeleteCameraMapping = async (id) => {
    if (!canUseCameraMappings) {
      setError('Upgrade your plan to enable camera-to-register mappings.');
      return;
    }
    try {
      await apiRequest(`/api/camera-mappings/${id}`, { method: 'DELETE', token: auth.token });
      setMappings((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to delete mapping'));
    }
  };

  const selectedProvider = POS_PROVIDERS.find((p) => p.id === selectedProviderId) || POS_PROVIDERS[0];
  const effectiveProvider = (integration?.provider || (selectedProvider?.backendValue || 'LOCAL')).toUpperCase();

  const displayRegisters = registers.length ? registers : [buildDemoRegister()];

  const Lockable = ({ children, from = 'pos-sync', locked = false }) => (
    <div style={{ position: 'relative' }}>
      {locked && (
        <div
          style={{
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
          <p style={{ margin: 0 }}>This section is locked on your current plan.</p>
          <p className="muted" style={{ margin: 0, color: 'rgba(255,255,255,0.8)' }}>
            Upgrade to connect your POS provider, share integration details, and map registers.
          </p>
        </div>
      )}
      <div aria-disabled={locked} style={locked ? { opacity: 0.45, pointerEvents: 'none' } : {}}>
        {children}
      </div>
    </div>
  );

  return (
    <div className="stack" style={{ overflowX: 'hidden' }}>
      <Card title="POS & Camera Sync" subtitle="Connect POS, map registers, and verify camera streams">
        {initialError && (
          <div style={{ marginBottom: '0.75rem' }}>
            <ErrorBanner message={initialError} />
            <button className="btn btn-secondary" style={{ marginTop: '0.35rem' }} onClick={bootstrap}>
              Retry loading sync data
            </button>
          </div>
        )}
        {!initialError && error && <ErrorBanner message={error} />}
        {infoMessage && (
          <Pill tone="success" style={{ marginBottom: '0.5rem' }}>
            {infoMessage}
          </Pill>
        )}
        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.5rem' }}>
            <Spinner />
            <p className="muted">Loading POS and camera sync...</p>
          </div>
        )}
        {posLocked && (
          <UpgradeBanner
            title="POS & camera sync is locked on your plan"
            description="Upgrade to connect a live POS provider, share register keys, and map cameras to registers."
            onAction={() => goToBilling('pos-sync')}
            onSecondary={() => goToBilling('pos-sync-details')}
          />
        )}
        <p className="muted" style={{ marginTop: '0.5rem' }}>
          Cameras and registers are linked during onboarding. Use this page to check camera health, copy ingest keys into your camera/NVR, and map Sentinel registers to your POS register IDs.
        </p>
        <div style={{ marginBottom: '0.75rem' }}>
          <p className="muted">Step 1: Choose how Sentinel connects to your POS.</p>
          <p className="muted">Step 2: Map your registers below.</p>
          <p className="muted">Step 3: Your POS vendor will complete the connection using the section below.</p>
        </div>
        <div className="form-grid" style={{ marginBottom: '1rem' }}>
          <div>
            <label className="eyebrow" style={{ display: 'block', marginBottom: '0.35rem' }}>POS provider</label>
            <select value={selectedProviderId} onChange={handleProviderChange}>
              {POS_PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <p className="muted" style={{ marginTop: '0.35rem' }}>
              {getProviderHelperText(selectedProvider)}
            </p>
            {selectedProviderId === 'demo-local' && (
              <div className="card" style={{ padding: '0.75rem', marginTop: '0.35rem' }}>
                <p className="eyebrow">Demo connector</p>
                <p className="muted" style={{ margin: 0 }}>
                  Demo connector for internal testing only. Do not share this with your POS vendor. Use
                  {' '}
                  &apos;Local Sentinel connector&apos;
                  {' '}
                  when integrating a real POS system.
                </p>
              </div>
            )}
            <p className="muted">Status: <Pill tone={integration?.status === 'CONNECTED' ? 'success' : 'warn'}>{integration?.status || 'NOT_CONNECTED'}</Pill></p>
            {['SQUARE', 'SHOPIFY', 'CLOVER'].includes(integration?.provider) && (
              <button className="btn" onClick={connectCloud}>Connect my POS</button>
            )}
            {effectiveProvider === 'LOCAL' && (
              <p className="muted">Install the Sentinel POS Connector and use the register API keys below.</p>
            )}
          </div>
          <div>
            <p className="eyebrow">Sync Status</p>
            <p className="muted">Cameras online: {status.camerasOnline || 0}/{status.camerasTotal || 0}</p>
            <p className="muted">Mappings complete: {status.mappingComplete ? 'Yes' : 'No'}</p>
            <p className="muted">POS mappings complete: {status.posMappingComplete ? 'Yes' : 'No'}</p>
            <p className="muted">Recent POS events: {status.recentPosEvents ? 'Yes' : 'No'}</p>
          </div>
        </div>
      </Card>

      {selectedProviderId === 'demo-local' && (
        <Card title="Demo / Local POS Connector" subtitle="Generate realistic POS events without connecting a real POS">
          <p className="muted">Use this demo connector to observe sales, refunds, voids, and no-sale events as if they came from your registers. This uses the local/demo ingestion pipeline.</p>
          <button className="btn" onClick={handleSimulateTraffic} disabled={simulating}>
            {simulating ? 'Generating demo events...' : 'Generate demo events'}
          </button>
          {demoDetectionEnabled && (
            <button className="btn btn-secondary" style={{ marginLeft: '0.5rem' }} onClick={handleSimulateDetections} disabled={simulatingDetections}>
              {simulatingDetections ? 'Generating demo detections...' : 'Generate demo detections'}
            </button>
          )}
          {demoDetectionEnabled && <p className="muted" style={{ marginTop: '0.25rem' }}>For testing: generate sample suspicious events and clips.</p>}
        </Card>
      )}

      {selectedProviderId === 'local-sentinel' ? (
        <Card title="FOR YOUR POS VENDOR / IT TEAM" subtitle="Local Sentinel connector (production / on-premise)">
          <Lockable from="pos-sync-local" locked={posLocked}>
            <button className="btn btn-secondary" onClick={() => setShowTechDetails((prev) => !prev)}>
              {showTechDetails ? 'Hide integration details' : 'Show integration details (for your POS vendor)'}
            </button>
            {showTechDetails && (
              <div className="stack" style={{ marginTop: '0.75rem', width: '100%' }}>
                {registers.length === 0 && <p className="muted">Create a register first to generate an API key.</p>}
                {registers.length > 0 && (
                  <>
                    <p className="muted" style={{ wordBreak: 'break-all' }}>Connector endpoint: {API_URL}/api/connectors/local/pos-events</p>
                    <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <p className="muted" style={{ margin: 0 }}>Header X-Register-Key:</p>
                      <p className="pill pill-contrast" style={{ margin: 0 }}>
                        {hideKeys ? 'Hidden on trial plan' : (posKeyVisible ? (getPrimaryRegister().apiKey || 'N/A') : maskKey(getPrimaryRegister().apiKey || ''))}
                      </p>
                      {!hideKeys && (
                        <>
                          <button className="btn btn-secondary" onClick={() => setPosKeyVisible((prev) => !prev)}>{posKeyVisible ? 'Hide key' : 'Show key'}</button>
                          <button className="btn btn-secondary" onClick={() => handleCopyApiKey(getPrimaryRegister())}>Copy key</button>
                        </>
                      )}
                    </div>
                    <p className="eyebrow">Sample JSON</p>
                    <pre style={{ background: 'rgba(255,255,255,0.05)', padding: '0.75rem', borderRadius: 6, overflowX: 'auto', width: '100%', maxWidth: '100%' }}>
{JSON.stringify(buildLocalConnectorPayload(getPrimaryRegister()), null, 2)}
                    </pre>
                    {!hideKeys && <button className="btn btn-secondary" onClick={handleCopyLocalPayload}>Copy sample JSON</button>}
                    <p className="eyebrow" style={{ marginTop: '0.75rem' }}>Sample cURL</p>
                    <pre style={{ background: 'rgba(255,255,255,0.05)', padding: '0.75rem', borderRadius: 6, overflowX: 'auto', width: '100%', maxWidth: '100%' }}>
{hideKeys ? 'Hidden on trial plan' : buildLocalConnectorCurl(getPrimaryRegister())}
                    </pre>
                    {!hideKeys && <button className="btn btn-secondary" onClick={handleCopyLocalCurl}>Copy sample request</button>}
                  </>
                )}
              </div>
            )}
          </Lockable>
        </Card>
      ) : null}

      <Card title="POS Provider Setup" subtitle="Connect your POS or configure local connector">
        {['demo-local', 'local-sentinel'].includes(selectedProviderId) && (
          <div className="stack">
            <p className="muted">Local connector keys per register:</p>
            <table className="table">
              <thead>
                <tr>
                  <th>Register</th>
                  <th>Status</th>
                  <th>Location</th>
                  <th>API Key</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayRegisters.map((reg) => {
                  const apiKey = hideKeys ? 'Hidden on trial plan' : (reg.apiKey || 'DEMO-ONLY');
                  const locationLabel = reg.locationLabel || reg.locationName || reg.locationId || 'Demo location';
                  return (
                    <tr key={reg.id}>
                      <td>
                        {reg.name}
                        {reg.isDemo && (
                          <Pill tone="warn" style={{ marginLeft: '0.35rem' }}>Demo</Pill>
                        )}
                      </td>
                      <td>{reg.status || 'unknown'}</td>
                      <td>{locationLabel}</td>
                      <td>
                        <code>{apiKey}</code>
                      </td>
                      <td>
                        {hideKeys ? (
                          <span className="muted">Actions available on paid plans</span>
                        ) : (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                            <button className="btn btn-secondary" type="button" onClick={() => handleCopyApiKey(reg)}>Copy key</button>
                            <button className="btn btn-secondary" type="button" onClick={() => handleCopySampleCurl(reg)}>Copy sample cURL</button>
                            {!reg.isDemo && (
                              <button className="btn btn-secondary" type="button" onClick={() => resetApiKey(reg.id)}>Reset key</button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {['SQUARE', 'SHOPIFY', 'CLOVER'].includes(integration?.provider) && (
          <div className="stack">
            <p className="muted">Connected to {integration.provider}; select POS registers when mapping below.</p>
          </div>
        )}
        {integration?.provider === 'OTHER' && (
          <p className="muted">Enter external POS register IDs manually in the mapping section.</p>
        )}
      </Card>

      <Card title="Camera to Register Mapping" subtitle="Link Sentinel cameras to registers">
        <p className="muted" style={{ marginBottom: '0.5rem' }}>
          Use this section to map each camera to the correct register. Each camera can only be mapped to one register.
        </p>
        {!canUseCameraMappings && (
          <UpgradeBanner
            title="Camera mappings are locked"
            description="Upgrade to link cameras to registers and unlock synchronized incident detection."
            onAction={() => goToBilling('camera-mapping')}
          />
        )}
        <div className="form-grid" style={{ marginBottom: '0.75rem' }}>
          <select value={cameraMappingForm.cameraId} onChange={(e) => setCameraMappingForm((prev) => ({ ...prev, cameraId: e.target.value }))} disabled={!canUseCameraMappings}>
            <option value="">Select camera</option>
            {cameras.map((c) => <option key={c.id} value={c.id}>{c.name || c.id}</option>)}
          </select>
          <select value={cameraMappingForm.registerId} onChange={(e) => setCameraMappingForm((prev) => ({ ...prev, registerId: e.target.value }))} disabled={!canUseCameraMappings}>
            <option value="">Select register</option>
            {registers.map((r) => <option key={r.id} value={r.id}>{r.name || r.id}</option>)}
          </select>
          <input
            placeholder="Register label (optional)"
            value={cameraMappingForm.registerLabel}
            onChange={(e) => setCameraMappingForm((prev) => ({ ...prev, registerLabel: e.target.value }))}
            disabled={!canUseCameraMappings}
          />
          <input
            placeholder="Notes"
            value={cameraMappingForm.notes}
            onChange={(e) => setCameraMappingForm((prev) => ({ ...prev, notes: e.target.value }))}
            disabled={!canUseCameraMappings}
          />
          <button className="btn" onClick={handleSaveCameraMapping} disabled={savingMapping || !canUseCameraMappings}>
            {savingMapping ? 'Saving...' : cameraMappingForm.id ? 'Update mapping' : 'Save mapping'}
          </button>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Camera</th>
              <th>Register</th>
              <th>Label</th>
              <th>Notes</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {mappings.map((m) => (
              <tr key={m.id}>
                <td>{cameraById[m.cameraId]?.name || m.cameraId}</td>
                <td>{registerById[m.registerId]?.name || m.registerLabel || m.registerId}</td>
                <td>{m.registerLabel || '-'}</td>
                <td>{m.notes || '-'}</td>
                <td style={{ display: 'flex', gap: '0.35rem' }}>
                  <button className="btn btn-secondary" type="button" onClick={() => handleEditCameraMapping(m)}>Edit</button>
                  <button className="btn btn-secondary" type="button" onClick={() => handleDeleteCameraMapping(m.id)}>Delete</button>
                </td>
              </tr>
            ))}
            {!mappings.length && (
              <tr>
                <td colSpan={5} className="muted">No mappings yet. Add your first mapping above.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>

      <Card title="Camera Streams & Health" subtitle="View and test camera connections">
        <div className="stack">
          {cameras.length === 0 && (
            <div className="card" style={{ padding: '0.75rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <p className="eyebrow">No cameras added yet</p>
                <p className="muted">Add cameras during onboarding or on the Cameras step to start monitoring your registers.</p>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button className="btn" onClick={() => navigate('/app/onboarding#cameras-step')}>Go to camera setup</button>
              </div>
            </div>
          )}
          {cameras.map((c) => (
            <div key={c.id} className="card" style={{ padding: '0.75rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <p className="eyebrow">{c.name || 'Camera'}</p>
                  <p className="muted" style={{ margin: 0 }}>Linked register: {registers.find((r) => r.id === c.registerId)?.name || 'Unknown register'}</p>
                  <label className="muted" style={{ display: 'block', marginTop: '0.35rem' }}>
                    Stream URL (optional)
                  </label>
                  <input style={{ marginBottom: '0.35rem', width: '100%' }} value={c.streamUrl || ''} onChange={(e) => setCameras((prev) => prev.map((cam) => (cam.id === c.id ? { ...cam, streamUrl: e.target.value } : cam)))} />
                  <p className="muted" style={{ margin: 0 }}>Status: <Pill tone={c.status === 'online' ? 'success' : 'warn'}>{c.status || 'unknown'}</Pill></p>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button className="btn btn-secondary" onClick={() => testCamera(c.id)}>Test</button>
                  <button className="btn btn-secondary" onClick={async () => {
                    try {
                      await apiRequest(`/api/cameras/${c.id}`, { method: 'PATCH', token: auth.token, body: { streamUrl: c.streamUrl } });
                      loadMappings();
                    } catch (err) {
                      setError(getErrorMessage(err, 'Failed to save camera'));
                    }
                  }}
                  >
                    Save
                  </button>
                </div>
              </div>
              <div style={{ marginTop: '0.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <div>
                  <p className="muted" style={{ margin: 0 }}>Ingest key</p>
                  <p className="pill pill-contrast" style={{ margin: 0 }}>
                    {hideKeys ? 'Hidden on trial plan' : (cameraKeyVisible[c.id] ? c.ingestKey : maskKey(c.ingestKey || ''))}
                  </p>
                  <p className="muted" style={{ margin: 0 }}>Copy this ingest key into your camera or NVR system. Sentinel will use it to receive the stream.</p>
                </div>
                {!hideKeys && (
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button className="btn btn-secondary" onClick={() => setCameraKeyVisible((prev) => ({ ...prev, [c.id]: !prev[c.id] }))}>
                      {cameraKeyVisible[c.id] ? 'Hide key' : 'Show key'}
                    </button>
                    <button className="btn btn-secondary" onClick={() => handleCopyCameraKey(c)}>Copy key</button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {snapshot && (
            <div>
              <p className="muted">Last test snapshot</p>
              <img src={snapshot} alt="snapshot" style={{ width: 320, borderRadius: 6 }} />
            </div>
          )}
        </div>
      </Card>

      <Card title="Register Mapping" subtitle="Map Sentinel registers to your POS registers">
        <p className="muted" style={{ marginBottom: '0.75rem' }}>
          Cameras are already tied to Sentinel registers from onboarding. Here you just tell Sentinel which POS register ID belongs to each Sentinel register.
        </p>
        <table className="table">
          <thead>
            <tr>
              <th>Sentinel Register</th>
              <th>Linked Camera</th>
              <th>POS register ID / label</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {displayRegisters.map((reg) => {
              const linkedCamera = cameras.find((c) => c.registerId === reg.id);
              return (
                <tr key={reg.id}>
                  <td>{reg.name}</td>
                  <td>{linkedCamera?.name || 'No camera linked'}</td>
                  <td>
                    <input
                      value={posMapping[reg.id] ?? ''}
                      onChange={(e) => setPosMapping((prev) => ({ ...prev, [reg.id]: e.target.value }))}
                      placeholder="POS register ID / label"
                      />
                  </td>
                  <td>
                    <button className="btn btn-secondary" onClick={() => handleSavePosMapping(reg.id)} disabled={reg.isDemo}>Save</button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}



