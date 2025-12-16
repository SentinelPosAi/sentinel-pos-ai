import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { API_URL, apiRequest, formatCurrency, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  Card, Pill, Spinner, StatGrid, Table, ErrorBanner,
} from '../components/Layout.jsx';
import UpgradeBanner from '../components/UpgradeBanner.jsx';
import { hasCapability } from '../utils/planCapabilities.js';

const MAX_EVENTS = 30;
const BASE_RETRY = 2000;
const MAX_RETRY = 30000;

export default function Live() {
  const { auth } = useAuth();
  const navigate = useNavigate();
  const planId = auth?.capabilities?.planId || auth?.tenant?.planId || auth?.planId || '';
  const canViewLive = hasCapability(planId, 'live.dashboard', { fallback: auth?.capabilities || {} });

  const [liveData, setLiveData] = useState(null);
  const [events, setEvents] = useState([]);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const [connectionError, setConnectionError] = useState('');
  const [initialLoading, setInitialLoading] = useState(false);
  const [initialError, setInitialError] = useState('');
  const [connectVersion, setConnectVersion] = useState(0);

  const normalizeEvent = (event, type) => {
    if (!event) return null;
    const ts = event.timestamp || event.occurredAt || event.createdAt || new Date().toISOString();
    const kind = event.kind || event.channel || type || 'pos';
    const eventType = event.eventType || event.type || type || 'event';
    return {
      ...event,
      id: event.id || `${eventType}-${ts}-${Math.random().toString(36).slice(2, 6)}`,
      eventType,
      timestamp: ts,
      kind,
      amount: event.amount ?? event.total ?? event.value ?? event.posAmount ?? null,
    };
  };

  const loadInitialEvents = () => {
    if (!auth?.token || !canViewLive) return;
    setInitialLoading(true);
    setInitialError('');
    apiRequest('/api/events', { token: auth.token })
      .then((data) => {
        const rows = (data || []).slice(0, MAX_EVENTS).map((evt) => normalizeEvent(evt));
        setEvents(rows.filter(Boolean));
      })
      .catch((err) => setInitialError(getErrorMessage(err, 'Could not load recent events')))
      .finally(() => setInitialLoading(false));
  };

  useEffect(() => {
    loadInitialEvents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth?.token, canViewLive]);

  useEffect(() => {
    if (!auth?.token || !canViewLive) {
      setConnectionStatus(canViewLive ? 'connecting' : 'error');
      return undefined;
    }

    let eventSource = null;
    let retryTimeout = null;
    let retryDelay = BASE_RETRY;

    const connect = () => {
      setConnectionStatus('connecting');
      setConnectionError('');
      const liveUrl = `${API_URL}/api/live${auth?.token ? `?token=${auth.token}` : ''}`;
      eventSource = new EventSource(liveUrl, { withCredentials: true });

      eventSource.onopen = () => {
        setConnectionStatus('connected');
        retryDelay = BASE_RETRY;
      };

      eventSource.onmessage = (msg) => {
        try {
          const parsed = JSON.parse(msg.data);
          const payload = parsed?.payload || parsed || {};
          const nextEvents = [];
          if (payload.event) nextEvents.push(payload.event);
          if (payload.latestEvent) nextEvents.push(payload.latestEvent);
          if (Array.isArray(payload.events)) nextEvents.push(...payload.events);
          if (nextEvents.length) {
            setEvents((prev) => {
              const incoming = nextEvents.map((evt) => normalizeEvent(evt, parsed.type));
              return [...incoming, ...prev].filter(Boolean).slice(0, MAX_EVENTS);
            });
          }
          if (payload.stats || payload.summary || payload.registers || payload.cameras || payload.totalSales !== undefined) {
            setLiveData((prev) => ({
              ...(prev || {}),
              ...(payload.stats || {}),
              ...payload,
            }));
          }
        } catch (_err) {
          // ignore malformed keepalive events
        }
      };

      eventSource.onerror = () => {
        setConnectionStatus('disconnected');
        setConnectionError('Live connection lost. Reconnecting...');
        if (eventSource) {
          eventSource.close();
          eventSource = null;
        }
        retryTimeout = window.setTimeout(() => {
          retryDelay = Math.min(retryDelay * 2, MAX_RETRY);
          connect();
        }, retryDelay);
      };
    };

    connect();

    return () => {
      if (eventSource) eventSource.close();
      if (retryTimeout) window.clearTimeout(retryTimeout);
    };
  }, [auth?.token, canViewLive, connectVersion]);

  const openIncident = (event) => {
    if (!event?.id) return;
    navigate(`/app/clips?clipId=${event.id}`);
  };

  const connectionTone = useMemo(() => {
    if (connectionStatus === 'connected') return 'contrast';
    if (connectionStatus === 'connecting') return 'warn';
    return 'critical';
  }, [connectionStatus]);

  const stats = useMemo(() => {
    const summary = liveData?.stats || liveData?.summary || liveData || {};
    const fallbackTotal = events.reduce((sum, evt) => (Number.isFinite(Number(evt.amount)) ? sum + Number(evt.amount) : sum), 0);
    const totalSales = summary.totalSales ?? summary.salesTotal ?? summary.totalAmount ?? null;
    const saleCount = summary.saleCount ?? summary.salesCount ?? summary.totalSalesCount ?? null;
    const suspiciousCount = summary.suspiciousCount ?? summary.alertCount ?? summary.riskyEvents ?? null;
    const registersOnline = Array.isArray(summary.registers)
      ? summary.registers.length
      : summary.registerCount ?? summary.registersOnline ?? null;
    const camerasOnline = Array.isArray(summary.cameras)
      ? summary.cameras.filter((c) => c.status === 'online').length
      : summary.camerasOnline ?? summary.activeCameras ?? null;

    return [
      {
        label: 'Total sales',
        value: formatCurrency(totalSales ?? fallbackTotal),
        sub: `${saleCount ?? '—'} sales`,
      },
      {
        label: 'Suspicious events',
        value: suspiciousCount ?? 0,
        sub: 'Across POS + cameras',
      },
      {
        label: 'Registers streaming',
        value: registersOnline ?? '—',
        sub: 'Active registers',
      },
      {
        label: 'Cameras online',
        value: camerasOnline ?? '—',
        sub: 'Heartbeat status',
      },
    ];
  }, [events, liveData]);

  const isSuspicious = (event) => event?.kind === 'suspicious' || event?.channel === 'suspicious' || event?.suspicious;

  const emptyState = !events.length && !initialLoading;

  return (
    <div className="stack">
      <Card title="Live dashboard" subtitle="Real-time POS + camera signals">
        {!canViewLive ? (
          <UpgradeBanner
            title="Live dashboard is locked on your plan"
            description="Upgrade to monitor POS and camera activity in real time with automatic suspicious-event linking."
            onAction={() => navigate('/app/billing?from=live-dashboard')}
            onSecondary={() => navigate('/app/onboarding')}
          />
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <Pill tone={connectionTone}>{connectionStatus === 'connected' ? 'Live' : connectionStatus === 'connecting' ? 'Connecting' : 'Disconnected'}</Pill>
                {connectionStatus === 'connecting' && <Spinner />}
                {connectionStatus === 'disconnected' && <button className="btn btn-secondary" onClick={() => setConnectVersion((v) => v + 1)}>Retry now</button>}
              </div>
              {connectionError && <ErrorBanner message={connectionError} />}
            </div>

            {initialError && (
              <div style={{ marginBottom: '0.75rem' }}>
                <ErrorBanner message={initialError} />
                <button className="btn btn-secondary" style={{ marginTop: '0.35rem' }} onClick={loadInitialEvents}>
                  Retry loading events
                </button>
              </div>
            )}

            {initialLoading && (
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                <Spinner />
                <p className="muted">Loading latest activity...</p>
              </div>
            )}

            <StatGrid items={stats} />

            <div style={{ marginTop: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem' }}>
                <p className="eyebrow">Recent events</p>
                {emptyState && <Pill tone="warn">Waiting for events</Pill>}
              </div>
              {emptyState && (
                <p className="muted" style={{ marginBottom: '0.5rem' }}>
                  No live events yet. We will show POS and suspicious activity here as it streams in.
                </p>
              )}
              <Table
                columns={[
                  { key: 'eventType', label: 'Type' },
                  {
                    key: 'amount',
                    label: 'Amount',
                    render: (val) => (Number.isFinite(Number(val)) ? formatCurrency(val) : val || '-'),
                  },
                  {
                    key: 'timestamp',
                    label: 'Timestamp',
                    render: (val) => (val ? new Date(val).toLocaleTimeString() : '-'),
                  },
                  { key: 'kind', label: 'Channel' },
                  {
                    key: 'action',
                    label: 'Action',
                    render: (_val, row) => (isSuspicious(row) && row.id
                      ? <button className="btn btn-secondary" onClick={() => openIncident(row)}>Open clip</button>
                      : '-'),
                  },
                ]}
                data={events}
              />
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
