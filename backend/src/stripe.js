const STRIPE_SECRET = process.env.STRIPE_SECRET_KEY;
const STRIPE_WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET;

function getStripe() {
  if (!STRIPE_SECRET) return null;
  try {
    // Lazy require to avoid dependency errors when Stripe is not installed
    // eslint-disable-next-line global-require
    const Stripe = require('stripe');
    return Stripe(STRIPE_SECRET);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.warn('[stripe] SDK not available, staying in demo mode');
    return null;
  }
}

function createCheckoutSession({ tenantId, planId, successUrl, cancelUrl }) {
  const stripe = getStripe();
  if (!stripe) {
    return {
      demo: true,
      url: `${successUrl || 'http://localhost:5173/app/billing'}?demoCheckout=1&plan=${planId}`,
    };
  }
  return stripe.checkout.sessions.create({
    mode: 'subscription',
    success_url: successUrl || 'http://localhost:5173/app/billing?status=success',
    cancel_url: cancelUrl || 'http://localhost:5173/app/billing?status=cancel',
    metadata: { tenantId, planId },
    line_items: [
      {
        price_data: {
          currency: 'usd',
          product_data: { name: `Sentinel plan ${planId}` },
          unit_amount: 1000,
          recurring: { interval: 'month' },
        },
        quantity: 1,
      },
    ],
  });
}

function verifyStripeSignature(req) {
  const stripe = getStripe();
  if (!stripe || !STRIPE_WEBHOOK_SECRET) return null;
  try {
    const raw = req.rawBody || req.body;
    return stripe.webhooks.constructEvent(raw, req.headers['stripe-signature'], STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[stripe] webhook signature failed', err.message);
    return null;
  }
}

module.exports = {
  getStripe,
  createCheckoutSession,
  verifyStripeSignature,
  stripeReady: Boolean(STRIPE_SECRET),
};
