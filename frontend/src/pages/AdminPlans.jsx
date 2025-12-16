import { useEffect, useState } from 'react';
import { apiRequest, formatCurrency, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { Card, Pill, Table, Spinner } from '../components/Layout.jsx';

const emptyForm = {
  id: '',
  name: '',
  price: 0,
  features: '',
  isActive: true,
  canUseAnalyze: false,
  canUseTwelveLabs: false,
  canUseWhatsAppAlerts: false,
  canUseKnowledgeBase: false,
  canUseReports: false,
  canUseAiSummaries: false,
  maxLocations: '',
  maxCameraPerLocation: '',
  maxRegistersPerLocation: '',
  maxUsers: '',
  monthlyAnalyzeLimit: '',
  monthlyTwelveLabsMinutes: '',
};

const capabilityKeys = [
  'canUseAnalyze',
  'canUseTwelveLabs',
  'canUseWhatsAppAlerts',
  'canUseKnowledgeBase',
  'canUseReports',
  'canUseAiSummaries',
];

const limitKeys = [
  'maxLocations',
  'maxCameraPerLocation',
  'maxRegistersPerLocation',
  'maxUsers',
  'monthlyAnalyzeLimit',
  'monthlyTwelveLabsMinutes',
];

function parseFeatures(features) {
  if (Array.isArray(features)) return features;
  if (typeof features === 'string') {
    try {
      const parsed = JSON.parse(features);
      if (Array.isArray(parsed)) return parsed;
    } catch (err) {
      /* ignore */
    }
    return features
      .split(',')
      .map((f) => f.trim())
      .filter(Boolean);
  }
  return [];
}

function toCsv(features) {
  return parseFeatures(features).join(', ');
}

export default function AdminPlans() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const [plans, setPlans] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [edit, setEdit] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const data = await apiRequest('/api/admin/plans', { token: auth.token });
      setPlans(data || []);
    } catch (err) {
      addToast({ type: 'error', message: getErrorMessage(err, 'Could not load plans') });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (auth?.token) load();
  }, [auth]);

  const payloadFromForm = (state) => ({
    name: state.name,
    price: Number(state.price) || 0,
    features: parseFeatures(state.features),
    isActive: Boolean(state.isActive),
    ...capabilityKeys.reduce((acc, key) => ({ ...acc, [key]: Boolean(state[key]) }), {}),
    ...limitKeys.reduce((acc, key) => {
      const num = state[key] === '' ? null : Number(state[key]);
      acc[key] = Number.isFinite(num) ? num : null;
      return acc;
    }, {}),
    limits: {
      locations: state.maxLocations ? Number(state.maxLocations) : undefined,
      registers: state.maxRegistersPerLocation ? Number(state.maxRegistersPerLocation) : undefined,
      cameras: state.maxCameraPerLocation ? Number(state.maxCameraPerLocation) : undefined,
      users: state.maxUsers ? Number(state.maxUsers) : undefined,
      monthlyAnalyzeLimit: state.monthlyAnalyzeLimit ? Number(state.monthlyAnalyzeLimit) : undefined,
      monthlyTwelveLabsMinutes: state.monthlyTwelveLabsMinutes ? Number(state.monthlyTwelveLabsMinutes) : undefined,
    },
  });

  const resetForm = () => setForm(emptyForm);

  const createPlan = async () => {
    if (!form.name || Number.isNaN(Number(form.price))) {
      addToast({ type: 'error', message: 'Name and price are required' });
      return;
    }
    try {
      setLoading(true);
      await apiRequest('/api/admin/plans', {
        method: 'POST',
        token: auth.token,
        body: payloadFromForm(form),
      });
      resetForm();
      addToast({ type: 'success', message: 'Plan created' });
      load();
    } catch (err) {
      addToast({ type: 'error', message: getErrorMessage(err, 'Could not create plan') });
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (plan) => {
    setEdit({
      ...emptyForm,
      ...plan,
      features: toCsv(plan.features),
    });
  };

  const saveEdit = async () => {
    if (!edit?.id || !edit.name || Number.isNaN(Number(edit.price))) {
      addToast({ type: 'error', message: 'Name and price are required' });
      return;
    }
    try {
      setLoading(true);
      await apiRequest(`/api/admin/plans/${edit.id}`, {
        method: 'PATCH',
        token: auth.token,
        body: payloadFromForm(edit),
      });
      addToast({ type: 'success', message: 'Plan updated' });
      setEdit(null);
      load();
    } catch (err) {
      addToast({ type: 'error', message: getErrorMessage(err, 'Could not update plan') });
    } finally {
      setLoading(false);
    }
  };

  const toggleActive = async (plan) => {
    try {
      await apiRequest(`/api/admin/plans/${plan.id}`, {
        method: 'PATCH',
        token: auth.token,
        body: { isActive: !plan.isActive },
      });
      load();
    } catch (err) {
      addToast({ type: 'error', message: getErrorMessage(err, 'Could not toggle plan status') });
    }
  };

  const deletePlan = async (plan) => {
    if (!window.confirm(`Delete plan ${plan.name}?`)) return;
    try {
      await apiRequest(`/api/admin/plans/${plan.id}`, {
        method: 'DELETE',
        token: auth.token,
      });
      addToast({ type: 'success', message: 'Plan deleted' });
      load();
    } catch (err) {
      addToast({ type: 'error', message: getErrorMessage(err, 'Could not delete plan (may be in use)') });
    }
  };

  if (loading) return <Spinner />;

  const renderPlanRow = (plan) => {
    const featureList = parseFeatures(plan.features);
    return {
      ...plan,
      price: formatCurrency(plan.price || 0),
      features: featureList.join(', '),
      limits: (
        <div className="muted">
          <div>Loc: {plan.maxLocations ?? '—'}</div>
          <div>Regs/Loc: {plan.maxRegistersPerLocation ?? '—'}</div>
          <div>Cams/Loc: {plan.maxCameraPerLocation ?? plan.maxCamerasPerLocation ?? '—'}</div>
          <div>Users: {plan.maxUsers ?? '—'}</div>
        </div>
      ),
      status: <Pill tone={plan.isActive ? 'contrast' : 'warn'}>{plan.isActive ? 'Active' : 'Inactive'}</Pill>,
      actions: (
        <div className="stack" style={{ gap: '0.25rem' }}>
          <button className="btn btn-secondary" onClick={() => startEdit(plan)}>Edit</button>
          <button className="btn btn-secondary" onClick={() => toggleActive(plan)}>{plan.isActive ? 'Deactivate' : 'Activate'}</button>
          <button className="btn btn-secondary" onClick={() => deletePlan(plan)}>Delete</button>
        </div>
      ),
    };
  };

  const capabilityInputs = (
    <div className="stack">
      <p className="muted">Capabilities</p>
      <div className="grid two">
        {capabilityKeys.map((key) => (
          <label key={key} className="checkbox">
            <input
              type="checkbox"
              checked={edit ? edit[key] : form[key]}
              onChange={(e) => (edit ? setEdit((f) => ({ ...f, [key]: e.target.checked })) : setForm((f) => ({ ...f, [key]: e.target.checked })))}
            />
            {key}
          </label>
        ))}
      </div>
    </div>
  );

  const limitInputs = (
    <div className="stack">
      <p className="muted">Limits</p>
      <div className="grid two">
        {limitKeys.map((key) => (
          <label key={key}>
            {key}
            <input
              type="number"
              value={(edit ? edit[key] : form[key]) ?? ''}
              onChange={(e) => (edit ? setEdit((f) => ({ ...f, [key]: e.target.value })) : setForm((f) => ({ ...f, [key]: e.target.value })))}
            />
          </label>
        ))}
      </div>
    </div>
  );

  const activeForm = edit || form;
  const setActiveForm = edit ? setEdit : setForm;

  return (
    <div className="stack">
      <Card title={edit ? 'Edit plan' : 'Create plan'} subtitle={edit ? edit.id : 'Super Admin'}>
        <div className="form-grid">
          <label>Name
            <input value={activeForm.name} onChange={(e) => setActiveForm((f) => ({ ...f, name: e.target.value }))} />
          </label>
          <label>Price
            <input type="number" value={activeForm.price} onChange={(e) => setActiveForm((f) => ({ ...f, price: e.target.value }))} />
          </label>
          <label>Features (comma separated)
            <input value={activeForm.features} onChange={(e) => setActiveForm((f) => ({ ...f, features: e.target.value }))} />
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={Boolean(activeForm.isActive)} onChange={(e) => setActiveForm((f) => ({ ...f, isActive: e.target.checked }))} />
            Active
          </label>
        </div>
        {capabilityInputs}
        {limitInputs}
        <div className="stack" style={{ marginTop: '1rem' }}>
          {edit ? (
            <>
              <button className="btn" onClick={saveEdit}>Save</button>
              <button className="btn btn-secondary" onClick={() => setEdit(null)}>Cancel</button>
            </>
          ) : (
            <button className="btn" onClick={createPlan}>Create plan</button>
          )}
        </div>
      </Card>

      <Card title="Plans" subtitle="Available plans">
        <Table
          columns={[
            { key: 'name', label: 'Name' },
            { key: 'price', label: 'Price' },
            { key: 'status', label: 'Status' },
            { key: 'features', label: 'Features' },
            { key: 'limits', label: 'Limits' },
            { key: 'actions', label: 'Actions' },
          ]}
          data={plans.map(renderPlanRow)}
        />
      </Card>
    </div>
  );
}
