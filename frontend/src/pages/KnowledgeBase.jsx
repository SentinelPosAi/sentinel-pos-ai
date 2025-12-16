import { useEffect, useState } from 'react';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import { useToasts } from '../notifications.jsx';
import { Card, Pill, Table, Spinner } from '../components/Layout.jsx';
import UpgradeModal from '../components/UpgradeModal.jsx';

export default function KnowledgeBase() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const [docs, setDocs] = useState([]);
  const [officialState, setOfficialState] = useState({ status: 'idle', protocols: [] });
  const [form, setForm] = useState({
    title: '',
    content: '',
    protocolCategory: '',
    severityLevel: '',
    isOfficialPolicy: false,
    appliesToRoles: '',
  });
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [sources, setSources] = useState([]);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [showUpgrade, setShowUpgrade] = useState(false);

  const canUseKnowledgeBase = auth?.capabilities?.canUseKnowledgeBase;
  const planId = auth?.capabilities?.planId;
  const hasOfficial = officialState.status === 'loaded' && (officialState.protocols || []).length > 0;

  const loadDocs = async () => {
    try {
      const resp = await apiRequest('/api/ai/knowledge-docs', { token: auth.token });
      const list = Array.isArray(resp?.data) ? resp.data : Array.isArray(resp) ? resp : [];
      setDocs(list);
      setMessage('');
    } catch (err) {
      setMessage(getErrorMessage(err, 'Unable to load knowledge docs'));
    }
  };

  const loadOfficial = async () => {
    if (!auth?.token) return;
    setOfficialState({ status: 'loading', protocols: [] });
    try {
      const resp = await apiRequest('/api/ai/knowledge-docs?scope=official', { token: auth.token });
      const list = Array.isArray(resp?.data) ? resp.data : Array.isArray(resp) ? resp : [];
      if (list.length) {
        setOfficialState({ status: 'loaded', protocols: list });
      } else {
        setOfficialState({ status: 'empty', protocols: [] });
      }
      setMessage('');
    } catch (err) {
      setOfficialState({ status: 'error', protocols: [], errorMessage: getErrorMessage(err, 'Unable to load official protocols') });
    }
  };

  useEffect(() => {
    if (auth?.token && canUseKnowledgeBase) {
      loadDocs();
      loadOfficial();
    }
  }, [auth, canUseKnowledgeBase]);

  const saveDoc = async () => {
    if (!form.title || !form.content) {
      setMessage('Title and content are required');
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const payload = {
        ...form,
        appliesToRoles: form.appliesToRoles
          ? form.appliesToRoles.split(',').map((r) => r.trim()).filter(Boolean)
          : [],
      };
      await apiRequest('/api/ai/knowledge-docs', { method: 'POST', token: auth.token, body: payload });
      setForm({
        title: '',
        content: '',
        protocolCategory: '',
        severityLevel: '',
        isOfficialPolicy: false,
        appliesToRoles: '',
      });
      addToast({ type: 'success', message: 'Protocol document saved' });
      loadDocs();
      loadOfficial();
    } catch (err) {
      const msg = getErrorMessage(err, 'Could not save protocol');
      setMessage(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  const ask = async () => {
    if (!hasOfficial) return;
    if (!question) {
      setMessage('Question required');
      return;
    }
    setLoading(true);
    setMessage('');
    try {
      const resp = await apiRequest('/api/ai/protocol/answer', { method: 'POST', token: auth.token, body: { question } });
      const payload = resp?.data || resp;
      if (!payload?.success) {
        if (payload?.error?.code === 'NO_OFFICIAL_PROTOCOLS') {
          setOfficialState({ status: 'empty', protocols: [] });
          setMessage('');
        } else {
          setMessage(payload?.error?.message || 'No answer available');
        }
        setAnswer('');
        setSources([]);
        return;
      }
      setAnswer(payload.answer);
      setSources(payload.sources || []);
      addToast({ type: 'success', message: 'Answer ready' });
    } catch (err) {
      const msg = getErrorMessage(err, 'Could not get answer');
      setMessage(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setLoading(false);
    }
  };

  if (!canUseKnowledgeBase) {
    return (
      <>
        <Card title="Knowledge Base & AI" subtitle="Plan required">
          <p className="muted">Knowledge Base & AI is locked on Starter and Pro. Upgrade to Ultra Pro, Vision, or Pro Vision to edit protocols and use AI Q&A.</p>
          <button className="btn" style={{ marginTop: '0.75rem' }} onClick={() => setShowUpgrade(true)}>View upgrade options</button>
        </Card>
        {showUpgrade && <UpgradeModal featureKey="knowledge-base-ai" planId={planId} onClose={() => setShowUpgrade(false)} />}
      </>
    );
  }

  return (
    <>
      <div className="stack">
        <Card title="Security protocols" subtitle="Internal SOPs">
          {message && <Pill tone="warn">{message}</Pill>}
            {!hasOfficial && officialState.status === 'empty' && (
              <Pill tone="warn" style={{ marginBottom: '0.5rem' }}>
                No official security protocols configured yet. To use Ask Sentinel Protocol AI, create at least one protocol and mark it as an Official policy.
              </Pill>
            )}
            {officialState.status === 'error' && (
              <Pill tone="critical" style={{ marginBottom: '0.5rem' }}>
                Error loading security protocols. Please refresh or contact support.
              </Pill>
            )}
          <div className="form-grid">
            <input placeholder="Title" value={form.title} onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))} />
            <input placeholder="Category (e.g., Theft, POS discrepancy)" value={form.protocolCategory} onChange={(e) => setForm((f) => ({ ...f, protocolCategory: e.target.value }))} />
            <input placeholder="Severity (Low/Medium/High/Critical)" value={form.severityLevel} onChange={(e) => setForm((f) => ({ ...f, severityLevel: e.target.value }))} />
            <input placeholder="Applies to roles (comma separated)" value={form.appliesToRoles} onChange={(e) => setForm((f) => ({ ...f, appliesToRoles: e.target.value }))} />
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <input type="checkbox" checked={form.isOfficialPolicy} onChange={(e) => setForm((f) => ({ ...f, isOfficialPolicy: e.target.checked }))} />
              Official policy
            </label>
            <textarea placeholder="Content" value={form.content} onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))} />
            <button className="btn" onClick={saveDoc} disabled={loading || !form.title || !form.content}>
              {loading ? <Spinner /> : 'Save doc'}
            </button>
          </div>
          <Table
            columns={[
              { key: 'title', label: 'Title' },
              { key: 'protocolCategory', label: 'Category' },
              { key: 'severityLevel', label: 'Severity' },
              { key: 'isOfficialPolicy', label: 'Official' },
              { key: 'updatedAt', label: 'Updated' },
            ]}
            data={(docs || []).map((d) => ({ ...d, id: d.id, isOfficialPolicy: d.isOfficialPolicy ? 'Yes' : 'No' }))}
          />
        </Card>

        <Card title="Ask Sentinel Protocol AI" subtitle="Answers from your security protocols">
          <p className="muted">Ask how to respond based on Official security protocols.</p>
          <div className="form-grid">
            <input placeholder="Ask about your internal security procedures..." value={question} onChange={(e) => setQuestion(e.target.value)} disabled={!hasOfficial} />
            <button className="btn" onClick={ask} disabled={loading || !question || !hasOfficial}>
              {loading ? <Spinner /> : 'Ask'}
            </button>
          </div>
          {officialState.status === 'empty' && (
            <p className="muted">Ask Sentinel Protocol AI is disabled until at least one protocol is marked as an Official policy.</p>
          )}
          {officialState.status === 'error' && (
            <p className="muted">Ask Sentinel Protocol AI is temporarily unavailable due to an error loading protocols.</p>
          )}
          {answer && <p style={{ whiteSpace: 'pre-wrap' }}>{answer}</p>}
          {!!sources.length && (
            <div>
              <p className="eyebrow">Sources</p>
              <ul>
                {sources.map((s) => <li key={s.docId}><strong>{s.title}</strong>: {s.snippet}</li>)}
              </ul>
            </div>
          )}
        </Card>
      </div>
      {showUpgrade && <UpgradeModal featureKey="knowledge-base-ai" planId={planId} onClose={() => setShowUpgrade(false)} />}
    </>
  );
}

