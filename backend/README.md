# Sentinel POS AI Backend

## Setup
```bash
cd backend
npm install
```

## Database (Prisma)
- Apply migrations: `npm run db:migrate` (or `npm run db:push` for schema sync)
- Prisma Studio: `npm run db:studio`
- Helper script: `scripts/migrate.sh` (runs `npx prisma migrate dev`)

## Stripe Billing
- Requires Stripe SDK (listed in dependencies).
- Env vars: see `.env.example` for `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_*` placeholders.
- Webhook + setup guide: `docs/stripe-billing-setup.md`

## Tests
```bash
cd backend
npm test
```
Security/billing gating coverage: `node --test tests/securityFeatures.test.js`

## TwelveLabs Connectivity Debug
- Optional envs: `TWELVELABS_DNS_SERVERS=1.1.1.1,8.8.8.8`, `HTTPS_PROXY`/`HTTP_PROXY` for proxied dev.
- Verify DNS reachability: `nslookup api.12labs.com`.
- Dev diagnostics: hit `/api/debug/network` and `/api/debug/twelvelabs` to view DNS, proxy, cooldown, and connectivity classification.
- Quick unit check: `node --test tests/networkDiagnostics.test.js`.

## Docker / Compose
- Build backend image: `docker build -t sentinel-backend ./backend`
- Run with Postgres via compose (from repo root): `docker-compose up --build`
- Backend listens on `4000` inside the container; compose maps to host `4000`.

## Local Dev Checklist
See `docs/local-dev-checklist.md` for step-by-step setup (install, migrate, run dev server, health check, frontend/CORS, rate limits, security notifications/overview, Usage & Plan, Stripe webhook presence).
