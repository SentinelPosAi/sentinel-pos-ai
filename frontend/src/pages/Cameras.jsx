import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { Card, Pill } from '../components/Layout.jsx';
import { derivePlanCapabilities } from '../utils/planCapabilities.js';

export default function Cameras() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const [cameras, setCameras] = useState([]);
  const [mappings, setMappings] = useState([]);
  const [lastTests, setLastTests] = useState({});
  const [registers, setRegisters] = useState([]);
  const [form, setForm] = useState({ name: '', streamUrl: '', locationId: '', registerId: '' });
  const [mappingForm, setMappingForm] = useState({ cameraId: '', registerId: '', registerLabel: '', notes: '' });
  const [editDrafts, setEditDrafts] = useState({});
  const [snapshot, setSnapshot] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [planId, setPlanId] = useState(auth?.capabilities?.planId || '');
  const planCapabilities = useMemo(
    () => derivePlanCapabilities({ planId: planId || auth?.capabilities?.planId, fallback: auth?.capabilities || {} }),
    [auth?.capabilities, planId],
  );
  const cameraLocked = !planCapabilities.canLinkCameras;
  const trialCameraMessage = "Camera linking is disabled on the trial plan. Upgrade your plan to connect cameras to Sentinel.";
  const trialCameraMappingMessage = 'Camera-to-register mapping is locked on the trial plan. Upgrade to configure mappings.';

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [cams, regs, maps] = await Promise.all([
        apiRequest('/api/cameras', { token: auth.token }),
        apiRequest('/api/registers', { token: auth.token }),
        apiRequest('/api/camera-mappings', { token: auth.token }).catch(() => []),
      ]);
      setCameras(cams || []);
      setRegisters(regs || []);
      setMappings(maps || []);
      const usedRegisters = new Set((maps || []).map((m) => m.registerId).filter(Boolean));
      const firstAvailable = (regs || []).find((r) => !usedRegisters.has(r.id));
      if (!form.registerId && firstAvailable) {
        setForm((prev) => ({ ...prev, registerId: firstAvailable.id }));
      }
      const drafts = {};
      (cams || []).forEach((cam) => {
        drafts[cam.id] = {
          name: cam.name || '',
          streamUrl: cam.streamUrl || cam.rtspUrl || '',
          locationId: cam.locationId || '',
          registerId: cam.registerId || '',
          status: cam.status || '',
        };
      });
      setEditDrafts(drafts);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load cameras'));
    } finally {
      setLoading(false);
    }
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

  useEffect(() => {
    if (auth?.capabilities?.planId) {
      setPlanId(auth.capabilities.planId);
    }
  }, [auth?.capabilities?.planId]);

  useEffect(() => {
    if (auth?.token) {
      loadProfile();
      load();
    }
  }, [auth]);

  const submitCamera = async () => {
    if (cameraLocked) {
      setError(trialCameraMessage);
      navigate('/app/billing?from=cameras');
      return;
    }
    try {
      await apiRequest('/api/cameras', {
        method: 'POST',
        token: auth.token,
        body: {
          name: form.name,
          locationId: form.locationId,
          registerId: form.registerId || null,
          rtspUrl: form.streamUrl || undefined,
          streamUrl: form.streamUrl || undefined,
        },
      });
      setForm({ name: '', streamUrl: '', locationId: '', registerId: '' });
      load();
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to create camera'));
    }
  };

  const submitMapping = async () => {
    if (cameraLocked) {
      setError(trialCameraMappingMessage);
      navigate('/app/billing?from=cameras-mapping');
      return;
    }
    if (!mappingForm.cameraId || !mappingForm.registerId) {
      setError('Select both a camera and a register to map.');
      return;
    }
    try {
      const created = await apiRequest('/api/camera-mappings', { method: 'POST', token: auth.token, body: mappingForm });
      setMappings((prev) => {
        if (!created?.id) return prev;
        const exists = prev.find((m) => m.id === created.id);
        if (exists) return prev.map((m) => (m.id === created.id ? created : m));
        return [...prev, created];
      });
      setMappingForm({ cameraId: '', registerId: '', registerLabel: '', notes: '' });
      setError('');
    } catch (err) {
      if (err?.status === 409) {
        setError('This camera is already mapped to that register.');
      } else {
        setError(getErrorMessage(err, 'Failed to create mapping'));
      }
    }
  };

  const testStream = async (cameraId) => {
    if (cameraLocked) {
      setError(trialCameraMessage);
      navigate('/app/billing?from=cameras');
      return;
    }
    setSnapshot(null);
    try {
      const res = await apiRequest(`/api/cameras/${cameraId}/test`, { method: 'POST', token: auth.token });
      setSnapshot(res.details?.snapshot || res.snapshot || null);
      setError('');
      setLastTests((prev) => ({
        ...prev,
        [cameraId]: {
          ok: res.ok,
          status: res.status,
          message: res.message,
          at: new Date().toISOString(),
        },
      }));
      if (!res.ok || res.status !== 'success') {
        setError(res.message || 'Stream test failed');
      }
    } catch (err) {
      setError(getErrorMessage(err, 'Stream test failed'));
    }
  };

  const handleDraftChange = (cameraId, field, value) => {
    setEditDrafts((prev) => ({
      ...prev,
      [cameraId]: { ...(prev[cameraId] || {}), [field]: value },
    }));
  };

  const handleUpdateCamera = async (cameraId) => {
    if (cameraLocked) {
      setError(trialCameraMessage);
      navigate('/app/billing?from=cameras');
      return;
    }
    const draft = editDrafts[cameraId] || {};
    try {
      const updated = await apiRequest(`/api/cameras/${cameraId}`, {
        method: 'PATCH',
        token: auth.token,
        body: {
          name: draft.name,
          streamUrl: draft.streamUrl || undefined,
          rtspUrl: draft.streamUrl || undefined,
          locationId: draft.locationId || undefined,
          registerId: draft.registerId || null,
          status: draft.status || undefined,
        },
      });
      setCameras((prev) => prev.map((c) => (c.id === cameraId ? updated : c)));
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to update camera'));
    }
  };

  return (
    <div className="stack">
      <Card title="Cameras" subtitle="Configure camera streams and health">
        {error && <p className="muted" style={{ color: 'var(--warn)' }}>{error}</p>}
        {loading && <p className="muted">Loading...</p>}
        {cameraLocked && (
          <Pill tone="warn" style={{ marginBottom: '0.5rem' }}>
            {trialCameraMessage}
          </Pill>
        )}
        <div className="form-grid" style={{ marginBottom: '1rem' }}>
          <input placeholder="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={cameraLocked} />
          <input placeholder="Stream URL (RTSP/HTTP)" value={form.streamUrl} onChange={(e) => setForm({ ...form, streamUrl: e.target.value })} disabled={cameraLocked} />
          <input placeholder="Location ID" value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })} disabled={cameraLocked} />
          <select value={form.registerId} onChange={(e) => setForm({ ...form, registerId: e.target.value })} disabled={cameraLocked}>
            <option value="">Assign register (required)</option>
            {registers.filter((reg) => !(mappings || []).some((m) => m.registerId === reg.id)).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button className="btn" onClick={submitCamera} disabled={cameraLocked || !form.registerId}>Add camera</button>
        </div>
        <div className="stack">
          {cameras.map((c) => {
            const draft = editDrafts[c.id] || {};
            const cameraMappings = mappings.filter((m) => m.cameraId === c.id);
            return (
              <div key={c.id} className="card" style={{ padding: '0.75rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
                  <div style={{ flex: 1, minWidth: 220 }}>
                    <label className="eyebrow">Name</label>
                    <input value={draft.name} onChange={(e) => handleDraftChange(c.id, 'name', e.target.value)} />
                    <label className="eyebrow" style={{ marginTop: '0.35rem' }}>Stream / RTSP URL</label>
                    <input value={draft.streamUrl} onChange={(e) => handleDraftChange(c.id, 'streamUrl', e.target.value)} />
                    <label className="eyebrow" style={{ marginTop: '0.35rem' }}>Location ID</label>
                    <input value={draft.locationId} onChange={(e) => handleDraftChange(c.id, 'locationId', e.target.value)} />
                  </div>
                  <div style={{ minWidth: 220 }}>
                    <label className="eyebrow">Register</label>
                    <select value={draft.registerId || ''} onChange={(e) => handleDraftChange(c.id, 'registerId', e.target.value)}>
                      <option value="">Not mapped</option>
                      {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                    <p className="muted" style={{ marginTop: '0.35rem' }}>
                      Status: <Pill tone={c.status === 'online' ? 'success' : c.status === 'offline' ? 'warn' : 'contrast'}>{c.status || 'unknown'}</Pill>
                    </p>
                    {c.lastHeartbeatAt && <p className="muted">Last heartbeat: {new Date(c.lastHeartbeatAt).toLocaleString()}</p>}
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', alignItems: 'flex-end' }}>
                    <button className="btn btn-secondary" onClick={() => testStream(c.id)}>Test stream</button>
                    <button className="btn" onClick={() => handleUpdateCamera(c.id)}>Save</button>
                    {lastTests[c.id] && (
                      <p className="muted" style={{ margin: 0 }}>
                        Last test: {lastTests[c.id].status} {lastTests[c.id].message ? `- ${lastTests[c.id].message}` : ''}
                      </p>
                    )}
                  </div>
                </div>
                <div>
                  <strong>Mappings:</strong>
                  <ul>
                    {cameraMappings.map((m) => {
                      const reg = registers.find((r) => r.id === m.registerId);
                      return (
                        <li key={m.id}>{reg?.name || m.registerLabel || m.registerId || 'Unlabeled register'}</li>
                      );
                    })}
                    {!cameraMappings.length && <li className="muted">No mappings yet</li>}
                  </ul>
                </div>
              </div>
            );
          })}
        </div>
        {snapshot && (
          <div style={{ marginTop: '1rem' }}>
            <p className="muted">Last test snapshot:</p>
            <img src={snapshot} alt="snapshot" style={{ width: 320, borderRadius: 6 }} />
          </div>
        )}
      </Card>

      <Card title="Camera to POS mapping" subtitle="Link cameras to registers for precise POS sync">
        {cameraLocked && (
          <Pill tone="warn" style={{ marginBottom: '0.5rem' }}>
            {trialCameraMappingMessage}
          </Pill>
        )}
        <div className="form-grid" style={{ marginBottom: '0.5rem' }}>
          <select value={mappingForm.cameraId} onChange={(e) => setMappingForm({ ...mappingForm, cameraId: e.target.value })} disabled={cameraLocked}>
            <option value="">Select camera</option>
            {cameras.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select value={mappingForm.registerId} onChange={(e) => setMappingForm({ ...mappingForm, registerId: e.target.value })} disabled={cameraLocked}>
            <option value="">Select register (or leave blank to label)</option>
            {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <input placeholder="Register label (optional)" value={mappingForm.registerLabel} onChange={(e) => setMappingForm({ ...mappingForm, registerLabel: e.target.value })} disabled={cameraLocked} />
          <input placeholder="Notes" value={mappingForm.notes} onChange={(e) => setMappingForm({ ...mappingForm, notes: e.target.value })} disabled={cameraLocked} />
          <button className="btn" onClick={submitMapping} disabled={cameraLocked}>Add mapping</button>
        </div>
      </Card>
    </div>
  );
}



