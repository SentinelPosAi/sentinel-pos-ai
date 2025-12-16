// Stripe price ↔ plan mapping. Prices are injected via env to avoid hardcoding secrets.
module.exports = {
  'plan-starter': {
    priceId: process.env.STRIPE_PRICE_STARTER,
  },
  'plan-pro': {
    priceId: process.env.STRIPE_PRICE_PRO,
  },
  'plan-pro-vision': {
    priceId: process.env.STRIPE_PRICE_ENTERPRISE || process.env.STRIPE_PRICE_PRO_VISION,
  },
};
