const { whatsappReady } = require('./whatsapp');

const baseProvidersReady = {
  email: Boolean(process.env.SMTP_HOST),
  sms: Boolean(process.env.SMS_API_KEY),
};

function getProvidersReady() {
  const wa = whatsappReady();
  return { ...baseProvidersReady, whatsapp: wa.ready };
}

async function sendNotification({ channel, to, subject, body }) {
  const readyMap = getProvidersReady();
  if (!readyMap[channel]) {
    // In demo mode, just pretend success
    return { status: 'queued-demo' };
  }
  // This is a placeholder; real provider integrations would go here.
  return { status: 'queued', channel, to, subject, body };
}

module.exports = { sendNotification, getProvidersReady };
