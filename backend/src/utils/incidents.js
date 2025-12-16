function normalizeIncident(incident = {}) {
  const startRaw = incident.startOffsetSeconds ?? incident.startOffsetSec ?? 0;
  const endRaw = incident.endOffsetSeconds ?? incident.endOffsetSec ?? null;
  const startOffsetSeconds = Number.isFinite(Number(startRaw)) ? Number(startRaw) : 0;
  let endOffsetSeconds = Number.isFinite(Number(endRaw)) ? Number(endRaw) : null;
  if (endOffsetSeconds !== null && endOffsetSeconds < startOffsetSeconds) {
    endOffsetSeconds = startOffsetSeconds;
  }
  const severity = String(incident.riskCategory || incident.riskLevel || incident.severity || 'LOW').toUpperCase();
  return {
    ...incident,
    startOffsetSeconds,
    endOffsetSeconds,
    severity,
  };
}

function mergeOverlappingIncidents(incidents) {
  if (!Array.isArray(incidents)) return [];
  const normalized = incidents.map((i) => normalizeIncident(i));
  normalized.sort((a, b) => a.startOffsetSeconds - b.startOffsetSeconds);
  const merged = [];
  normalized.forEach((incident) => {
    const last = merged[merged.length - 1];
    const lastEnd = last?.endOffsetSeconds ?? last?.startOffsetSeconds ?? 0;
    const nextEnd = incident.endOffsetSeconds ?? incident.startOffsetSeconds;
    const overlaps = last && incident.startOffsetSeconds <= lastEnd;
    const sameSeverity = last && last.severity === incident.severity;
    const behaviorMatches = last && incident.behaviorType && last.behaviorType
      ? last.behaviorType === incident.behaviorType
      : true;
    if (last && overlaps && sameSeverity && behaviorMatches) {
      const combinedLabel = (() => {
        const labels = [];
        if (last.label) labels.push(...String(last.label).split(',').map((l) => l.trim()));
        if (incident.label) labels.push(...String(incident.label).split(',').map((l) => l.trim()));
        const unique = Array.from(new Set(labels.filter(Boolean)));
        return unique.length ? unique.join(', ') : last.label || incident.label || null;
      })();
      merged[merged.length - 1] = {
        ...last,
        label: combinedLabel,
        endOffsetSeconds: Math.max(lastEnd, nextEnd),
      };
    } else {
      merged.push({ ...incident, endOffsetSeconds: nextEnd ?? incident.startOffsetSeconds });
    }
  });
  return merged;
}

module.exports = {
  mergeOverlappingIncidents,
  normalizeIncident,
};
