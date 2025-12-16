// NOTE: Clip review with incident snippet playback. Incidents include start/end offsets and
// playback should bound to that window when triggered from incidents. This pass hardens snippet
// playback (metadata gating, bounds validation, safe fallbacks) without changing full-clip playback.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { apiRequest, getErrorMessage } from '../api.js';
import { useAuth } from '../auth.jsx';
import {
  Card, ErrorBanner, Pill, Spinner, Table,
} from '../components/Layout.jsx';
import { useToolUsage } from '../useToolUsage.js';
import { useToasts } from '../notifications.jsx';
import { behaviorLabel, riskTone, RISK_LEVELS } from '../constants/aiIncidents.js';
import { hasCapability } from '../utils/planCapabilities.js';
import { mergeOverlappingIncidents } from '../utils/incidents.js';
import UpgradeBanner from '../components/UpgradeBanner.jsx';

const buildSnippetLabel = ({ behaviorType, tier, confidence } = {}) => {
  const behaviorText = behaviorType ? (behaviorLabel(behaviorType) || behaviorType) : 'Flagged snippet';
  const tierText = tier ? String(tier).toUpperCase() : '';
  const parts = [behaviorText];
  if (tierText) parts.push(tierText);
  if (Number.isFinite(confidence)) parts.push(`${Math.round(confidence * 100)}%`);
  const label = parts.filter(Boolean).join(' | ');
  return label || 'Flagged snippet';
};

export default function Clips() {
  const { auth } = useAuth();
  const { addToast } = useToasts();
  const location = useLocation();
  const navigate = useNavigate();
  const [clips, setClips] = useState([]);
  const [registers, setRegisters] = useState([]);
  const [filters, setFilters] = useState({ status: '', type: '', registerId: '', cameraId: '', from: '', to: '' });
  const [selected, setSelected] = useState(null);
  const [clipUrl, setClipUrl] = useState(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState('');
  const [aiBusy, setAiBusy] = useState('');
  const [incidentBusy, setIncidentBusy] = useState('');
  const [cameras, setCameras] = useState([]);
  const [analysisData, setAnalysisData] = useState(null);
  const [analysisItems, setAnalysisItems] = useState([]);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisFilters, setAnalysisFilters] = useState({ HIGH: true, MEDIUM: true, LOW: true });
  const [focusAnalysis, setFocusAnalysis] = useState(false);
  const [pendingClipId, setPendingClipId] = useState('');
  const [pendingAnalysisId, setPendingAnalysisId] = useState('');
  const [videoDuration, setVideoDuration] = useState(0);
  const [activeSnippetId, setActiveSnippetId] = useState('');
  const [pendingSnippet, setPendingSnippet] = useState(null);
  const [snippetError, setSnippetError] = useState('');
  const [highlightSnippet, setHighlightSnippet] = useState(null);
  const [videoError, setVideoError] = useState('');
  const videoRef = useRef(null);
  const playerContainerRef = useRef(null);
  const snippetGuardRef = useRef(null);
  const timeUpdateHandlerRef = useRef(null);
  const analysisSectionRef = useRef(null);
  const pendingClipFetchRef = useRef(null);

  useToolUsage('suspicious_events');
  const planId = auth?.capabilities?.planId || '';
  const canUseAiClips = hasCapability(planId, 'ai.clips', { fallback: auth?.capabilities || {} });
  const setMergedAnalysisItems = (items = []) => {
    setAnalysisItems(mergeOverlappingIncidents(items || []));
  };

  const detachSnippetListener = () => {
    const videoEl = videoRef.current;
    if (videoEl && timeUpdateHandlerRef.current) {
      videoEl.removeEventListener('timeupdate', timeUpdateHandlerRef.current);
    }
    timeUpdateHandlerRef.current = null;
  };

  const clearSnippetGuard = () => {
    snippetGuardRef.current = null;
    detachSnippetListener();
    setActiveSnippetId('');
  };

  const handleVideoError = () => {
    if (selected?.id && String(selected.id).startsWith('clip-demo-')) {
      setVideoError(`Demo MP4 not found. Confirm file exists at backend/storage/demo/${selected.id}.mp4`);
    } else {
      setVideoError('Video failed to load. Click Open Stream to test.');
    }
  };

  const buildQuery = (pageValue) => {
    const qs = new URLSearchParams();
    if (pageValue) qs.set('page', pageValue);
    qs.set('limit', 20);
    Object.entries(filters).forEach(([k, v]) => {
      if (v) qs.set(k, v);
    });
    return qs.toString();
  };

  const loadPage = async (pageValue = 1, reset = false) => {
    if (!auth?.token) return;
    reset ? setLoading(true) : setLoadingMore(true);
    setError('');
    try {
      const resp = await apiRequest(`/api/clips?${buildQuery(pageValue)}`, { token: auth.token });
      const items = resp.items || [];
      setClips((prev) => (reset ? items : [...prev, ...items]));
      setPage(resp.nextPage || pageValue + 1);
      setHasMore(Boolean(resp.hasMore));
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load clips'));
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const fetchClipById = async (clipId) => {
    if (!clipId || !auth?.token) return null;
    pendingClipFetchRef.current = clipId;
    try {
      const clip = await apiRequest(`/api/clips/${clipId}`, { token: auth.token });
      return clip || null;
    } catch (err) {
      if (process.env.NODE_ENV === 'development') {
        // eslint-disable-next-line no-console
        console.warn('[clips] clip deep-link fetch failed', { clipId, error: err?.message });
      }
      return null;
    }
  };

  useEffect(() => {
    if (!auth?.token) return;
    apiRequest('/api/registers', { token: auth.token }).then(setRegisters);
    apiRequest('/api/cameras', { token: auth.token }).then(setCameras);
  }, [auth]);

  useEffect(() => {
    loadPage(1, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const clipId = params.get('clipId') || '';
    const wantsAnalysis = params.get('tab') === 'analysis';
    // Capture deep-link snippet bounds when arriving from incidents page.
    const seekStart = parseFloat(params.get('seekStart'));
    const seekEnd = parseFloat(params.get('seekEnd'));
    const behaviorType = params.get('behaviorType') || '';
    const tier = params.get('tier') || '';
    const correlationGroupId = params.get('correlationGroupId') || '';
    const confidenceParam = params.get('confidence');
    const incidentId = params.get('incidentId') || '';
    const analysisIdParam = params.get('analysisId') || '';
    setPendingClipId(clipId);
    setPendingAnalysisId(analysisIdParam);
    setFocusAnalysis(wantsAnalysis);
    if (!Number.isNaN(seekStart) && !Number.isNaN(seekEnd) && seekEnd > seekStart) {
      const confidence = Number.isFinite(Number(confidenceParam)) ? Number(confidenceParam) : undefined;
      setPendingSnippet({
        start: seekStart,
        end: seekEnd,
        incidentId,
        behaviorType,
        tier,
        correlationGroupId,
        confidence,
      });
    } else {
      setPendingSnippet(null);
    }
  }, [location.search]);

  useEffect(() => {
    if (!pendingClipId) return;
    const match = clips.find((c) => c.id === pendingClipId);
    if (match) {
      openClip(match, { focusAnalysis });
      setPendingClipId('');
      pendingClipFetchRef.current = null;
      return;
    }
    // If the clip isn't in the current page, fetch it directly without touching pagination state.
    if (pendingClipFetchRef.current === pendingClipId) return;
    if (loading || loadingMore) return;
    fetchClipById(pendingClipId).then((clip) => {
      if (!clip) {
        pendingClipFetchRef.current = null;
        setPendingClipId('');
        return;
      }
      openClip(clip, { focusAnalysis });
      setPendingClipId('');
      pendingClipFetchRef.current = null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingClipId, clips, loading, loadingMore]);

  useEffect(() => {
    if (!pendingAnalysisId) return;
    const targetClipId = pendingClipId || null;
    loadIncidentAnalysis(pendingAnalysisId, targetClipId);
  }, [pendingAnalysisId]);

  useEffect(() => {
    if (focusAnalysis && analysisSectionRef.current) {
      analysisSectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setFocusAnalysis(false);
    }
  }, [focusAnalysis, analysisData, analysisItems]);

  useEffect(() => {
    if (!selected?.id) return;
    if (pendingAnalysisId) return;
    loadAnalysis(selected.id);
  }, [selected?.id, pendingAnalysisId]);

  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return undefined;
    const handleLoadedMetadata = () => {
      if (!Number.isNaN(videoEl.duration)) {
        setVideoDuration(videoEl.duration || selected?.clipDurationSeconds || 0);
      }
      setVideoError('');
      const guard = snippetGuardRef.current;
      // When metadata loads and we have a pending snippet, seek to its start so playback bounds to incident window.
      if (guard?.start !== undefined && guard.start !== null) {
        try {
          videoEl.currentTime = guard.start;
        } catch (_err) {
          // no-op
        }
      }
    };
    videoEl.addEventListener('loadedmetadata', handleLoadedMetadata);
    return () => {
      videoEl.removeEventListener('loadedmetadata', handleLoadedMetadata);
      detachSnippetListener();
    };
  }, [clipUrl, selected?.id]);

  useEffect(() => {
    if (selected?.clipDurationSeconds) {
      setVideoDuration(Number(selected.clipDurationSeconds));
    } else {
      setVideoDuration(0);
    }
    clearSnippetGuard();
  }, [selected?.id]);

  useEffect(() => {
    if (!pendingSnippet || !clipUrl || !selected) return undefined;
    playSnippetRange(pendingSnippet.start, pendingSnippet.end, pendingSnippet.incidentId || '', {
      behaviorType: pendingSnippet.behaviorType,
      tier: pendingSnippet.tier,
      correlationGroupId: pendingSnippet.correlationGroupId,
      confidence: pendingSnippet.confidence,
      cue: pendingSnippet.cue,
    });
    setPendingSnippet(null);
    return undefined;
  }, [pendingSnippet, clipUrl, selected]);

  useEffect(() => {
    if (!activeSnippetId) return;
    // Autoscroll only when a snippet is active so we don't scroll on every render.
    const el = document.getElementById(`incident-${activeSnippetId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeSnippetId]);

  const closeClipModal = () => {
    clearSnippetGuard();
    setPendingSnippet(null);
    setSnippetError('');
    setVideoDuration(0);
    if (videoRef.current) {
      try {
        videoRef.current.pause();
      } catch (_err) {
        // ignore pause errors
      }
    }
    setClipUrl(null);
    setSelected(null);
  };

  const playSnippetRange = (startSeconds, endSeconds, incidentId = '', meta = {}) => {
    setSnippetError('');
    const videoEl = videoRef.current;
    if (startSeconds === null || startSeconds === undefined || !videoEl) return;
    const numericStart = Number(startSeconds);
    if (!Number.isFinite(numericStart)) return;
    const safeStart = Math.max(0, numericStart);
    const knownDuration = Number.isFinite(videoEl.duration) ? videoEl.duration : (videoDuration || selected?.clipDurationSeconds || 0);
    const hasDuration = Number.isFinite(knownDuration) && knownDuration > 0;
    if (hasDuration && safeStart >= knownDuration) {
      setSnippetError('Unable to play incident snippet, playing full clip instead.');
      if (process.env.NODE_ENV === 'development') {
        // eslint-disable-next-line no-console
        console.warn('[clips] incident snippet start outside duration', { safeStart, knownDuration, incidentId });
      }
      clearSnippetGuard();
      setActiveSnippetId('');
      try {
        videoEl.currentTime = 0;
        videoEl.play().catch(() => {});
      } catch (_err) {
        // Ignore playback errors
      }
      return;
    }
    const safeEnd = Number.isFinite(Number(endSeconds)) ? Number(endSeconds) : null;
    let guardEnd = safeEnd !== null ? Math.max(safeStart, safeEnd) : null;
    if (hasDuration && guardEnd !== null) {
      guardEnd = Math.min(guardEnd, knownDuration);
      if (guardEnd <= safeStart) {
        setSnippetError('Unable to play incident snippet, playing full clip instead.');
        guardEnd = null;
      }
    }
    if (playerContainerRef.current) {
      playerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    const startPlayback = () => {
      detachSnippetListener();
      snippetGuardRef.current = guardEnd !== null ? { start: safeStart, end: guardEnd, incidentId } : null;
      if (guardEnd !== null) {
        setHighlightSnippet({
          start: safeStart,
          end: guardEnd,
          behaviorType: meta.behaviorType || null,
          tier: meta.tier || null,
          correlationGroupId: meta.correlationGroupId || null,
          confidence: meta.confidence,
          cue: meta.cue || null,
        });
      } else {
        setHighlightSnippet(null);
      }
      setActiveSnippetId(guardEnd !== null ? incidentId || '' : '');
      if (guardEnd !== null) {
        // Bound playback to the incident window and pause once the end is reached.
        const handleTimeUpdate = () => {
          const guard = snippetGuardRef.current;
          if (guard && guard.end !== null && guard.end !== undefined && videoEl.currentTime >= guard.end) {
            videoEl.pause();
            videoEl.currentTime = Math.min(guard.end, videoEl.duration || guard.end);
            clearSnippetGuard();
          }
        };
        timeUpdateHandlerRef.current = handleTimeUpdate;
        videoEl.addEventListener('timeupdate', handleTimeUpdate);
      }
      try {
        // Wait for metadata before seeking; if already loaded we seek immediately.
        videoEl.currentTime = safeStart;
        videoEl.play().catch(() => {});
      } catch (_err) {
        // Ignore playback errors (e.g. user gesture required)
      }
    };

    if (videoEl.readyState >= 1) {
      startPlayback();
    } else {
      const onMeta = () => {
        videoEl.removeEventListener('loadedmetadata', onMeta);
        startPlayback();
      };
      videoEl.addEventListener('loadedmetadata', onMeta);
      if (videoEl.load) videoEl.load();
    }
  };

  const markReviewed = async (clip) => {
    await apiRequest(`/api/clips/${clip.id}`, {
      method: 'PATCH',
      token: auth.token,
      body: { status: clip.status === 'reviewed' ? 'new' : 'reviewed' },
    });
    loadPage(1, true);
  };

  const runAi = async (clip) => {
    if (!canUseAiClips) {
      setError('Upgrade your plan to unlock AI labels.');
      return;
    }
    setAiBusy(clip.id);
    try {
      await apiRequest(`/api/clips/${clip.id}/ai-annotate`, { method: 'POST', token: auth.token });
      await apiRequest('/api/usage/tools', { method: 'POST', token: auth.token, body: { toolKey: 'ai_clip_annotations' } });
      loadPage(1, true);
    } catch (err) {
      setError(getErrorMessage(err, 'AI annotation unavailable'));
    } finally {
      setAiBusy('');
    }
  };

  const openClip = async (clip, options = {}) => {
    snippetGuardRef.current = null;
    setActiveSnippetId('');
    setVideoDuration(clip.clipDurationSeconds || 0);
    setSnippetError('');
    setVideoError('');
    setSelected(clip);
    setClipUrl(null);
    setModalError('');
    setAnalysisData(null);
    setAnalysisItems([]);
    setAnalysisError('');
    setFocusAnalysis(Boolean(options.focusAnalysis));
    setModalLoading(true);
    if (process.env.NODE_ENV === 'development') {
      const ctxSnippet = pendingSnippet || highlightSnippet || null;
      const payload = {
        clipId: clip?.id || null,
        incidentId: ctxSnippet?.incidentId || null,
        start: ctxSnippet?.start ?? null,
        end: ctxSnippet?.end ?? null,
        source: ctxSnippet?.source || null,
        investigatorUsed: Boolean(ctxSnippet?.investigatorUsed),
      };
      // eslint-disable-next-line no-console
      console.log('[DEV_CLIP_OPEN]', payload);
    }
    try {
      const resp = await apiRequest(`/api/clips/${clip.id}/url`, { token: auth.token });
      const streamUrl = String(clip.id || '').startsWith('clip-demo-')
        ? `/api/storage/demo/${clip.id}.mp4`
        : `/api/clips/${clip.id}/stream`;
      setClipUrl({ ...resp, videoUrl: streamUrl });
    } catch (err) {
      setModalError(getErrorMessage(err, 'Could not load clip.'));
    } finally {
      setModalLoading(false);
    }
  };

  const loadAnalysis = async (clipId) => {
    if (!canUseAiClips) {
      setAnalysisData(null);
      setAnalysisItems([]);
      setAnalysisError('Upgrade your plan to unlock AI incident insights on clips.');
      return;
    }
    if (!clipId || !auth?.token) return;
    setAnalysisLoading(true);
    setAnalysisError('');
    try {
      const resp = await apiRequest(`/api/suspicious-events/${clipId}/analysis`, { token: auth.token });
      const payload = resp.analysis ? resp : { analysis: resp.analysis || resp, items: resp.items || [] };
      setAnalysisData(payload.analysis || resp.analysis || resp);
      setMergedAnalysisItems(payload.items || resp.items || []);
    } catch (err) {
      if (err.status === 404) {
        setAnalysisData(null);
        setMergedAnalysisItems([]);
      } else {
        const msg = getErrorMessage(err, 'Could not load analysis');
        setAnalysisError(msg);
      }
    } finally {
      setAnalysisLoading(false);
    }
  };

  const loadIncidentAnalysis = async (analysisId, sourceClipId = null) => {
    if (!canUseAiClips) {
      setAnalysisError('Upgrade your plan to unlock AI incident insights on clips.');
      return;
    }
    if (!analysisId || !auth?.token) return;
    setAnalysisLoading(true);
    setAnalysisError('');
    try {
      const resp = await apiRequest(`/api/incidents/${analysisId}`, { token: auth.token });
      setAnalysisData(resp.analysis || null);
      setMergedAnalysisItems(resp.items || []);
      if (sourceClipId) {
        setPendingClipId(sourceClipId);
      } else if (resp.analysis?.sourceId) {
        setPendingClipId(resp.analysis.sourceId);
      }
      setFocusAnalysis(true);
    } catch (err) {
      setAnalysisError(getErrorMessage(err, 'Could not load incident analysis'));
    } finally {
      setAnalysisLoading(false);
    }
  };

  const runIncidentAnalysis = async (clip) => {
    if (!clip) return;
    if (!canUseAiClips) {
      setAnalysisError('Upgrade your plan to unlock AI incident insights on clips.');
      return;
    }
    setIncidentBusy(clip.id);
    setAnalysisLoading(true);
    setAnalysisError('');
    try {
      const resp = await apiRequest(`/api/suspicious-events/${clip.id}/analyze`, {
        method: 'POST',
        token: auth.token,
        body: { forceReanalyze: true },
      });
      setAnalysisData(resp.analysis || resp);
      setMergedAnalysisItems(resp.items || []);
      addToast({ type: 'success', message: 'AI analysis complete' });
      setFocusAnalysis(true);
    } catch (err) {
      const msg = getErrorMessage(err, 'Analysis failed');
      setAnalysisError(msg);
      addToast({ type: 'error', message: msg });
    } finally {
      setIncidentBusy('');
      setAnalysisLoading(false);
    }
  };

  const seekToIncident = (item) => {
    if (!selected) return;
    // Derive [start, end] offsets from incident metadata before handing off to bounded playback.
    const clipStart = new Date(selected.timestamp).getTime() - (selected.clipPreRollMs || 0);
    let targetSeconds = null;
    const startOffset = item.startOffsetSec ?? item.startOffsetSeconds;
    const endOffset = item.endOffsetSec ?? item.endOffsetSeconds;
    if (startOffset !== null && startOffset !== undefined) {
      targetSeconds = startOffset;
    } else if (item.eventTimestamp) {
      const deltaMs = new Date(item.eventTimestamp).getTime() - clipStart;
      targetSeconds = Math.max(0, deltaMs / 1000);
    }
    const snippetEnd = endOffset ?? (targetSeconds !== null ? targetSeconds + 6 : null);
    const duration = videoDuration || selected.clipDurationSeconds || null;
    const clampedEnd = duration && snippetEnd !== null ? Math.min(snippetEnd, duration) : snippetEnd;
    const cues = Array.isArray(item.evidence?.matchedCues) ? item.evidence.matchedCues : [];
    const cueText = cues.find(Boolean) || item.evidence?.notes || null;
    if (targetSeconds !== null && !Number.isNaN(targetSeconds)) {
      playSnippetRange(targetSeconds, clampedEnd, item.id, {
        behaviorType: item.behaviorType,
        tier: item.evidence?.quality?.tier || item.riskLevel || item.riskCategory,
        confidence: item.confidence,
        cue: cueText || null,
      });
    }
  };

  const filteredAnalysisItems = analysisItems.filter((i) => {
    const level = String(i.riskLevel || i.riskCategory || '').toUpperCase();
    return analysisFilters[level] !== false;
  });

  const riskSummary = {
    high: analysisData?.highRiskCount ?? analysisData?.analysis?.highRiskCount ?? 0,
    medium: analysisData?.mediumRiskCount ?? analysisData?.analysis?.mediumRiskCount ?? 0,
    low: analysisData?.lowRiskCount ?? analysisData?.analysis?.lowRiskCount ?? 0,
  };
  if (!riskSummary.high && !riskSummary.medium && !riskSummary.low && analysisItems.length) {
    analysisItems.forEach((i) => {
      const level = String(i.riskLevel || i.riskCategory || 'LOW').toUpperCase();
      if (level === 'HIGH') riskSummary.high += 1;
      else if (level === 'MEDIUM') riskSummary.medium += 1;
      else if (level === 'LOW') riskSummary.low += 1;
    });
  }

  return (
    <div className="stack">
      <Card title="Suspicious clips" subtitle="Camera + POS correlation">
        <div className="form-grid" style={{ marginBottom: '1rem' }}>
          <select value={filters.type} onChange={(e) => setFilters({ ...filters, type: e.target.value })}>
            <option value="">All types</option>
            <option value="excessive_refunds">Excessive refunds</option>
            <option value="drawer_no_sale">Drawer (no sale)</option>
            <option value="unscanned_item">Unscanned item</option>
          </select>
          <select value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">All statuses</option>
            <option value="new">New</option>
            <option value="reviewed">Reviewed</option>
          </select>
          <select value={filters.registerId} onChange={(e) => setFilters({ ...filters, registerId: e.target.value })}>
            <option value="">All registers</option>
            {registers.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select value={filters.cameraId} onChange={(e) => setFilters({ ...filters, cameraId: e.target.value })}>
            <option value="">All cameras</option>
            {cameras.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </div>

        {!canUseAiClips && (
          <UpgradeBanner
            title="AI clip insights are limited on your plan"
            description="Upgrade to unlock AI annotations, markers, and incident analysis for suspicious clips."
            onAction={() => navigate('/app/billing?from=clips')}
            onSecondary={() => navigate('/app/onboarding')}
          />
        )}

        {error && (
          <div style={{ marginBottom: '0.5rem' }}>
            <ErrorBanner message={error} />
            <button className="btn btn-secondary" style={{ marginTop: '0.35rem' }} onClick={() => loadPage(1, true)}>
              Retry
            </button>
          </div>
        )}
        {loading && (
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' }}>
            <Spinner />
            <p className="muted">Loading clips...</p>
          </div>
        )}
        <Table
          columns={[
            { key: 'type', label: 'Event type' },
            { key: 'register', label: 'Register' },
            { key: 'camera', label: 'Camera' },
            { key: 'pos', label: 'POS' },
            { key: 'timestamp', label: 'Time' },
            { key: 'status', label: 'Status' },
            { key: 'actions', label: 'Actions' },
          ]}
          data={clips.map((clip) => ({
            ...clip,
            register: clip.registerName || clip.registerId,
            camera: clip.cameraName || clip.cameraId || 'Unknown',
            pos: clip.posTransactionId || clip.posMetadata
              ? `${clip.posRegisterLabel || clip.posRegisterId || clip.posMetadata?.registerLabel || clip.posMetadata?.registerId || 'Register'} - ${clip.posTransactionId || clip.posMetadata?.transactionId || 'Txn?'} - ${clip.posAmount || clip.posMetadata?.amount || 0}`
              : 'Unknown',
            status: <Pill tone={clip.status === 'reviewed' ? 'contrast' : 'warn'}>{clip.status}</Pill>,
            actions: (
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button className="btn btn-secondary" onClick={() => openClip(clip)}>View</button>
                <button className="btn btn-secondary" onClick={() => markReviewed(clip)}>
                  {clip.status === 'reviewed' ? 'Mark new' : 'Mark reviewed'}
                </button>
                <button className="btn btn-secondary" onClick={() => runAi(clip)} disabled={aiBusy === clip.id || !canUseAiClips}>
                  {aiBusy === clip.id ? 'Annotating...' : canUseAiClips ? 'AI Labels' : 'Upgrade for AI'}
                </button>
              </div>
            ),
          }))}
        />
        {!loading && clips.length === 0 && <p className="muted">No clips match your filters yet.</p>}
        {hasMore && (
          <button className="btn btn-secondary" style={{ marginTop: '0.75rem' }} onClick={() => loadPage(page)} disabled={loadingMore}>
            {loadingMore ? 'Loading...' : 'Load more'}
          </button>
        )}
      </Card>

      {selected && (
        <div className="modal-backdrop" onClick={closeClipModal} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)' }}>
          <div
            className="card"
            style={{ maxWidth: 800, margin: '5vh auto', padding: '1rem', background: '#0f172a', position: 'relative' }}
            onClick={(e) => e.stopPropagation()}
          >
            <p className="eyebrow">{selected.type}</p>
            <h3>{selected.locationName} - {selected.registerName}</h3>
            <p className="muted">Camera: {selected.cameraName || selected.cameraId || 'Unknown'}</p>
            {modalLoading && (
              <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                <Spinner />
                <p className="muted">Loading video...</p>
              </div>
            )}
            {modalError && <ErrorBanner message={modalError} />}
            {!modalLoading && !modalError && (
              clipUrl?.videoUrl ? (
                <div ref={playerContainerRef}>
                  <div
                    style={{
                      aspectRatio: '16 / 9',
                      width: '100%',
                      background: 'black',
                      borderRadius: 8,
                      overflow: 'hidden',
                      marginTop: '0.5rem',
                    }}
                  >
                    <video
                      ref={videoRef}
                      src={clipUrl.videoUrl}
                      controls
                      onError={handleVideoError}
                      onCanPlay={() => setVideoError('')}
                      onLoadedMetadata={() => setVideoError('')}
                      style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                      poster={clipUrl.thumbnailUrl || selected.thumbnailUrl || undefined}
                    />
                  </div>
                  {snippetError && (
                    <p className="muted" style={{ color: 'var(--warn)', marginTop: '0.25rem' }}>
                      {snippetError}
                    </p>
                  )}
                  {highlightSnippet && (
                    <div className="muted" style={{ marginTop: '0.25rem' }}>
                      <div>{buildSnippetLabel(highlightSnippet)}</div>
                      {highlightSnippet.cue ? (
                        <div style={{ opacity: 0.8, fontSize: '0.9em' }}>{highlightSnippet.cue}</div>
                      ) : null}
                    </div>
                  )}
                  {(videoError || (clipUrl?.videoUrl || '').includes('/api/storage/local')) && (
                    <div
                      style={{
                        marginTop: '0.5rem',
                        padding: '0.5rem 0.75rem',
                        borderRadius: 6,
                        background: 'rgba(255,255,255,0.06)',
                      }}
                    >
                      {videoError && <p style={{ margin: 0, color: 'var(--warn)' }}>{videoError}</p>}
                      {(clipUrl?.videoUrl || '').includes('/api/storage/local') && (
                        <p style={{ margin: '0.25rem 0 0', color: 'var(--muted, #ccc)' }}>
                          Preview only (no playable video attached).
                        </p>
                      )}
                      {clipUrl?.videoUrl && (
                        <p style={{ margin: '0.35rem 0 0' }}>
                          <a href={clipUrl.videoUrl} target="_blank" rel="noreferrer">Open stream in new tab</a>
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <img src={clipUrl?.thumbnailUrl || selected.thumbnailUrl} alt="Clip" style={{ width: '100%', borderRadius: 8, marginTop: '0.5rem' }} />
              )
            )}
            {canUseAiClips && clipUrl?.videoUrl && filteredAnalysisItems.length > 0 && (videoDuration || selected.clipDurationSeconds) ? (
              <div style={{ marginTop: '0.35rem' }}>
                <div
                  style={{
                    position: 'relative',
                    height: 10,
                    background: 'rgba(255,255,255,0.1)',
                    borderRadius: 9999,
                    overflow: 'hidden',
                  }}
                >
                  {(() => {
                    const duration = videoDuration || selected.clipDurationSeconds || 0;
                    if (!highlightSnippet || !duration) return null;
                    const start = Math.max(0, Math.min(highlightSnippet.start ?? 0, duration));
                    const end = Math.max(start, Math.min(highlightSnippet.end ?? duration, duration));
                    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
                    const left = Math.min(100, (start / duration) * 100);
                    const width = Math.min(100, Math.max(1, ((end - start) / duration) * 100));
                    const label = buildSnippetLabel(highlightSnippet);
                    const cue = highlightSnippet.cue;
                    return (
                      <>
                        <div
                          style={{
                            position: 'absolute',
                            left: `${left}%`,
                            width: `${width}%`,
                            top: -2,
                            height: 14,
                            background: 'rgba(56,189,248,0.35)',
                            border: '1px solid rgba(56,189,248,0.8)',
                            borderRadius: 6,
                            pointerEvents: 'none',
                          }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            left: `${left}%`,
                            top: -6,
                            width: 2,
                            height: 18,
                            background: '#38bdf8',
                          }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            left: `${Math.min(100, left + width)}%`,
                            top: -6,
                            width: 2,
                            height: 18,
                            background: '#38bdf8',
                          }}
                        />
                        <div
                          style={{
                            position: 'absolute',
                            left: `${Math.min(90, Math.max(0, left + (width / 2))) }%`,
                            top: -26,
                            transform: 'translateX(-50%)',
                            background: 'rgba(0,0,0,0.7)',
                            color: 'white',
                            padding: '2px 6px',
                            borderRadius: 6,
                            fontSize: 12,
                            whiteSpace: 'nowrap',
                            pointerEvents: 'none',
                            minWidth: 120,
                          }}
                          title={cue || label}
                        >
                          <div>{label}</div>
                          {cue ? <div style={{ fontSize: '0.8em', opacity: 0.85 }}>{cue}</div> : null}
                        </div>
                      </>
                    );
                  })()}
                  {filteredAnalysisItems.map((item) => {
                    const duration = videoDuration || selected.clipDurationSeconds || 0;
                    const startRaw = Number(item.startOffsetSec ?? item.startOffsetSeconds ?? 0);
                    const endRawSource = item.endOffsetSec ?? item.endOffsetSeconds;
                    const endRaw = Number.isFinite(Number(endRawSource)) ? Number(endRawSource) : startRaw + 6;
                    if (!duration || Number.isNaN(startRaw) || Number.isNaN(endRaw)) return null;
                    const start = Math.max(0, Math.min(startRaw, duration));
                    const end = Math.max(start, Math.min(endRaw, duration));
                    if (end <= start) return null;
                    const left = Math.min(100, (start / duration) * 100);
                    const width = Math.min(100, Math.max(1, ((end - start) / duration) * 100));
                    const isActive = activeSnippetId === item.id;
                    return (
                      <div
                        key={item.id}
                        style={{
                          position: 'absolute',
                          left: `${left}%`,
                          width: `${width}%`,
                          height: isActive ? 10 : 6,
                          top: isActive ? -1 : 2,
                          background: isActive ? '#38bdf8' : 'rgba(56, 189, 248, 0.5)',
                          borderRadius: 6,
                          boxShadow: isActive ? '0 0 0 1px rgba(255,255,255,0.35)' : 'none',
                        }}
                      />
                    );
                  })}
                </div>
              </div>
            ) : null}
            {clipUrl?.demoOnly && <p className="muted">Running in demo mode - secure storage not configured.</p>}
            {clipUrl?.stillFrameUrls?.length > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '0.5rem', marginTop: '0.75rem' }}>
                {clipUrl.stillFrameUrls.map((s, idx) => (
                  <img
                    key={s}
                    src={s}
                    alt={`Still ${idx + 1}`}
                    style={{
                      width: '100%',
                      height: 140,
                      maxHeight: 140,
                      borderRadius: 6,
                      objectFit: 'cover',
                      objectPosition: 'center',
                    }}
                  />
                ))}
              </div>
            )}
            {(selected.posMetadata || selected.posTransactionId) && (
              <div className="muted" style={{ marginTop: '0.5rem' }}>
                POS: {selected.posTransactionId || selected.posMetadata?.transactionId || 'Txn?'} - {selected.posRegisterLabel || selected.posRegisterId || selected.posMetadata?.registerLabel || selected.posMetadata?.registerId || 'Register'} - {selected.posAmount || selected.posMetadata?.amount || 0} {selected.posCurrency || selected.posMetadata?.currency || ''}
              </div>
            )}
            {selected.aiLabels && selected.aiLabels.length > 0 && (
              <p style={{ marginTop: '0.5rem' }}><strong>AI labels:</strong> {selected.aiLabels.join(', ')}</p>
            )}
            {selected.aiSummary && <p className="muted">{selected.aiSummary}</p>}
            <p className="muted" style={{ marginTop: '0.5rem' }}>
              {selected.timestamp}
              {selected.clipDurationSeconds && ` - ${selected.clipDurationSeconds}s clip`}
            </p>

            {canUseAiClips ? (
              <div
                ref={analysisSectionRef}
                style={{
                  marginTop: '1rem',
                  padding: '0.75rem',
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div>
                    <p className="eyebrow">AI Analysis</p>
                    <h4 style={{ margin: 0 }}>Incident insights</h4>
                    {analysisData?.summaryText && <p className="muted">{analysisData.summaryText}</p>}
                    {analysisData?.summary && <p className="muted">{analysisData.summary}</p>}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                    <button
                      className="btn btn-secondary"
                      onClick={() => runIncidentAnalysis(selected)}
                      disabled={incidentBusy === selected.id || analysisLoading}
                    >
                      {incidentBusy === selected.id ? 'Analyzing...' : 'Analyze'}
                    </button>
                    <button
                      className="btn btn-secondary"
                      onClick={() => runIncidentAnalysis(selected)}
                      disabled={incidentBusy === selected.id || analysisLoading}
                    >
                      {incidentBusy === selected.id || analysisLoading ? 'Refreshing…' : 'Refresh analysis'}
                    </button>
                  </div>
                </div>

                <div className="badge-row" style={{ marginTop: '0.5rem' }}>
                  <Pill tone="critical">High-risk: {riskSummary.high}</Pill>
                  <Pill tone="warn">Medium: {riskSummary.medium}</Pill>
                  <Pill tone="contrast">Low: {riskSummary.low}</Pill>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem', flexWrap: 'wrap' }}>
                  {RISK_LEVELS.map((level) => (
                    <button
                      key={level.value}
                      className="btn btn-secondary"
                      style={{ opacity: analysisFilters[level.value] ? 1 : 0.5 }}
                      onClick={() => setAnalysisFilters((prev) => ({ ...prev, [level.value]: !prev[level.value] }))}
                    >
                      {level.label}
                    </button>
                  ))}
                  <button className="btn btn-secondary" onClick={() => loadAnalysis(selected.id)} disabled={analysisLoading}>
                    Refresh
                  </button>
                </div>

                {analysisError && (
                  <div style={{ marginTop: '0.5rem' }}>
                    <ErrorBanner message={analysisError} />
                    {selected?.id && (
                      <button className="btn btn-secondary" style={{ marginTop: '0.35rem' }} onClick={() => loadAnalysis(selected.id)}>
                        Retry analysis
                      </button>
                    )}
                  </div>
                )}
                {analysisLoading && (
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginTop: '0.5rem' }}>
                    <Spinner />
                    <p className="muted">Analyzing video and POS activity -- this may take a few seconds.</p>
                  </div>
                )}
                {!analysisLoading && filteredAnalysisItems.length === 0 && (
                  <p className="muted" style={{ marginTop: '0.5rem' }}>
                    No analysis yet. Click "Analyze" to generate AI insights.
                  </p>
                )}

                {filteredAnalysisItems.map((item) => {
                  const start = item.startOffsetSec ?? item.startOffsetSeconds ?? 0;
                  const end = item.endOffsetSec ?? item.endOffsetSeconds ?? start + 6;
                  const rangeLabel = `${start.toFixed(1)}s - ${end.toFixed(1)}s`;
                  const isActive = activeSnippetId === item.id;
                  return (
                    <div
                      key={item.id}
                      id={`incident-${item.id}`}
                      style={{
                        marginTop: '0.6rem',
                        padding: '0.6rem 0.5rem',
                        borderBottom: '1px solid rgba(255,255,255,0.05)',
                        background: isActive ? 'rgba(56, 189, 248, 0.08)' : 'transparent',
                        borderRadius: 8,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <Pill tone={riskTone(item.riskLevel || item.riskCategory)}>{item.riskLevel || item.riskCategory}</Pill>
                          <strong>{item.label || item.behaviorLabel || behaviorLabel(item.behaviorType) || 'AI finding'}</strong>
                          <Pill tone="contrast">{rangeLabel}</Pill>
                          {item.notes?.toLowerCase().includes('12labs') && <Pill tone="contrast">12Labs</Pill>}
                        </div>
                        <button className="btn btn-secondary" onClick={() => seekToIncident(item)}>
                          Play snippet
                        </button>
                      </div>
                      <div className="muted" style={{ marginTop: '0.25rem' }}>
                        {new Date(item.eventTimestamp).toLocaleString()} - {item.registerName || selected.registerName || 'Register'} - {item.cameraName || selected.cameraName || 'Camera'}
                      </div>
                      {(item.visionCustomerPresent !== undefined
                        || item.visionCashVisible !== undefined
                        || item.visionHandToPocketOrBody !== undefined
                        || item.visionHandToCustomer !== undefined
                        || item.visionNotes) && (
                          <div className="badge-row" style={{ marginTop: '0.35rem', gap: '0.35rem' }}>
                            {item.visionCustomerPresent !== undefined && (
                              <Pill tone={item.visionCustomerPresent ? 'contrast' : 'warn'}>
                                {item.visionCustomerPresent ? 'Customer present' : 'No customer'}
                              </Pill>
                            )}
                            {item.visionCashVisible !== undefined && (
                              <Pill tone={item.visionCashVisible ? 'contrast' : 'warn'}>
                                {item.visionCashVisible ? 'Cash visible' : 'Cash not visible'}
                              </Pill>
                            )}
                            {item.visionHandToPocketOrBody !== undefined && (
                              <Pill tone={item.visionHandToPocketOrBody ? 'warn' : 'contrast'}>
                                {item.visionHandToPocketOrBody ? 'Hand to pocket/body' : 'No pocket move'}
                              </Pill>
                            )}
                            {item.visionHandToCustomer !== undefined && (
                              <Pill tone="contrast">
                                {item.visionHandToCustomer ? 'Hand to customer' : 'No hand to customer'}
                              </Pill>
                            )}
                            {item.visionNotes && (
                              <Pill tone="contrast">{item.visionNotes}</Pill>
                            )}
                          </div>
                      )}
                      {item.notes && <div className="muted" style={{ marginTop: '0.25rem' }}>{item.notes}</div>}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div
                ref={analysisSectionRef}
                style={{
                  marginTop: '1rem',
                  padding: '0.75rem',
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.04)',
                  border: '1px solid rgba(255,255,255,0.08)',
                }}
              >
                <UpgradeBanner
                  title="Unlock AI-powered clip insights"
                  description="Upgrade to see AI markers, snippets, and incident analysis for this clip."
                  onAction={() => navigate('/app/billing?from=clips-analysis')}
                  onSecondary={() => navigate('/app/onboarding')}
                />
              </div>
            )}

            <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
              <button className="btn" onClick={() => markReviewed(selected)}>
                {selected.status === 'reviewed' ? 'Mark as new' : 'Mark reviewed'}
              </button>
              <button className="btn btn-secondary" onClick={closeClipModal}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
