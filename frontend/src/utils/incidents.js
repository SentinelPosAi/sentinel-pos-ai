export function mergeOverlappingIncidents(incidents) {
  if (!Array.isArray(incidents)) return [];
  const normalized = incidents
    .map((incident) => {
      const start = Number(incident.startOffsetSeconds ?? incident.startOffsetSec ?? 0);
      const endRaw = incident.endOffsetSeconds ?? incident.endOffsetSec;
      const end = Number.isFinite(Number(endRaw)) ? Number(endRaw) : null;
      const severity = String(incident.riskLevel || incident.riskCategory || incident.severity || 'LOW').toUpperCase();
      return {
        ...incident,
        startOffsetSeconds: Number.isFinite(start) ? start : 0,
        endOffsetSeconds: end !== null ? end : (Number.isFinite(start) ? start + 6 : 6),
        severity,
      };
    })
    .sort((a, b) => (a.startOffsetSeconds ?? 0) - (b.startOffsetSeconds ?? 0));

  const merged = [];
  normalized.forEach((incident) => {
    const last = merged[merged.length - 1];
    const overlaps = last
      && incident.startOffsetSeconds <= (last.endOffsetSeconds ?? last.startOffsetSeconds ?? 0)
      && last.severity === incident.severity;
    if (overlaps) {
      const combinedLabels = [];
      if (last.label) combinedLabels.push(...String(last.label).split(',').map((l) => l.trim()));
      if (incident.label) combinedLabels.push(...String(incident.label).split(',').map((l) => l.trim()));
      merged[merged.length - 1] = {
        ...last,
        endOffsetSeconds: Math.max(last.endOffsetSeconds ?? 0, incident.endOffsetSeconds ?? incident.startOffsetSeconds),
        label: combinedLabels.length ? Array.from(new Set(combinedLabels.filter(Boolean))).join(', ') : last.label || incident.label || null,
      };
    } else {
      merged.push(incident);
    }
  });
  return merged;
}
