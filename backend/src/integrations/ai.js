const AI_READY = Boolean(process.env.AI_API_KEY);
const { callChatModel } = require('../services/aiService');

async function annotateClip(clip) {
  if (!AI_READY) {
    return { demoOnly: true, labels: ['demo', 'cash-handling'], summary: 'AI annotations are in demo mode.' };
  }
  return { labels: ['person', 'drawer_open'], summary: 'Potential drawer open event' };
}

async function summarizeRegisterDay({ tenantId, registerId, date }) {
  if (!AI_READY) {
    return {
      demoOnly: true,
      summary: `Incident summary for register ${registerId || 'any'} on ${date}: demo insights only.`,
      suggestions: ['Review high-risk alerts', 'Correlate with CCTV around flagged timestamps'],
    };
  }
  const prompt = `You are Sentinel Incident Summary AI. Summarize surveillance/security events for register ${registerId || 'any'} on ${date}.
Focus on: anomalies, alerts, POS discrepancies, after-hours movements, and behavioral patterns. 
Return a concise, structured summary with: Incident overview, What happened, When, Severity, Possible cause, Entities involved, Risk level, Recommendations, and key timestamps.`;
  const ai = await callChatModel({
    tenantId,
    messages: [{ role: 'user', content: prompt }],
    maxTokens: 200,
  });
  if (!ai.ok) return { summary: 'AI incident summary unavailable', suggestions: [], error: ai.error };
  return { summary: ai.data.content, suggestions: ['Check CCTV around flagged times', 'Escalate critical anomalies per SOP'] };
}

async function generateSmartSuggestions({ tenantId }) {
  if (!AI_READY) return { demoOnly: true, suggestions: ['Enable alerts', 'Monitor high-refund registers'] };
  const ai = await callChatModel({
    tenantId,
    messages: [{
      role: 'user',
      content: 'Provide three concise next-step recommendations for security incidents, based on surveillance and POS anomalies. Keep it operational and security-focused.',
    }],
    maxTokens: 120,
  });
  if (!ai.ok) return { suggestions: ['Suggestions unavailable'], error: ai.error };
  return { suggestions: ai.data.content.split('\n').filter(Boolean) };
}

module.exports = {
  annotateClip,
  summarizeRegisterDay,
  generateSmartSuggestions,
  AI_READY,
};
