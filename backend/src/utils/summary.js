const { behaviorLabelFor, normalizeRiskCategory } = require('../config/behaviorTypes');

/**
 * Build a human summary from incidents.
 */
function buildAnalysisSummary(items = []) {
  if (!items.length) {
    return 'No high- or medium-risk behaviors detected in this clip after scanning.';
  }
  const counts = { HIGH: 0, MEDIUM: 0, LOW: 0 };
  const byBehavior = {};
  items.forEach((i) => {
    const risk = normalizeRiskCategory(i.riskCategory);
    counts[risk] = (counts[risk] || 0) + 1;
    const label = behaviorLabelFor(i.behaviorType);
    byBehavior[label] = (byBehavior[label] || 0) + 1;
  });
  const parts = [];
  if (counts.HIGH) parts.push(`${counts.HIGH} high-risk`);
  if (counts.MEDIUM) parts.push(`${counts.MEDIUM} medium-risk`);
  if (counts.LOW) parts.push(`${counts.LOW} low-risk`);
  const behaviorParts = Object.entries(byBehavior)
    .sort((a, b) => b[1] - a[1])
    .map(([label, count]) => `${count}× ${label}`);
  return `Detected ${parts.join(', ')} incidents: ${behaviorParts.join('; ')}.`;
}

module.exports = { buildAnalysisSummary };
