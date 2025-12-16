# Stripe Billing Setup (Sentinel POS AI)

## Environment Variables
- `STRIPE_SECRET_KEY`: Stripe API secret (test or live).
- `STRIPE_WEBHOOK_SECRET`: Webhook signing secret for the configured endpoint.
- `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_PRO`, `STRIPE_PRICE_ENTERPRISE`: Price IDs that map to plans in `src/config/stripePlans.js`.
- Add any additional `STRIPE_PRICE_*` entries you introduce for new plans.

See `.env.example` for placeholders. Never commit real secrets.

## Webhook Endpoint
- Dev: `http://localhost:4000/api/billing/stripe/webhook`
- Prod: `https://your-domain.com/api/billing/stripe/webhook` (replace with your domain)

### Events to Enable
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`
- `invoice.payment_succeeded`
- `invoice.payment_failed`

### Flow
Stripe sends events → `/api/billing/stripe/webhook` → `stripeService.handleWebhookEvent` → tenant billing fields updated (`billingMode`, `billingStatus`, `planId`, `stripeCustomerId`, `stripeSubscriptionId`).

Security: keep webhook secret in env vars; do not log secrets.

## Testing a Full Stripe Upgrade Flow
1) Ensure schema is applied:
```bash
cd backend
npm run db:migrate
```
2) Start backend:
```bash
npm run dev
```
3) Ensure a test tenant exists (seeded demo or create manually). Log in via frontend.
4) In the frontend, open Usage & Plan. Confirm billing mode defaults to manual for pilot tenants.
5) Click “Upgrade via Stripe” and complete checkout with a Stripe test card.
6) After redirect, verify:
   - `billingMode` is `stripe`
   - `billingStatus` is `active`/`trialing`
   - `planId` matches the selected plan
7) In Stripe dashboard, simulate a failed payment or cancel the subscription; confirm `billingStatus` becomes `past_due`/`canceled` and gated features return 402 billing errors (see middleware).
8) Automated gating test:
```bash
cd backend
node --test tests/securityFeatures.test.js
```
