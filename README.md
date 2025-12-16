## Sentinel POS AI – Web Platform

This repo contains a lightweight multi-tenant SaaS scaffold for Sentinel POS AI:
- **Backend:** Node.js + Express with JWT auth, business vs super admin roles. Defaults to Postgres (Prisma) for persistence, with an in-memory/JSON fallback for tests and explicit dev overrides.
- **Frontend:** React + Vite SPA with business and super admin dashboards.

### Quick start
1. **Backend**
   ```bash
   cd backend
   npm install
   npm run dev
   ```
   - Defaults: `PORT=4000`, Postgres driver unless `PERSISTENCE_DRIVER=memory` is set.
   - For dev/prod set `DATABASE_URL` and `JWT_SECRET` in `.env`. Tests default to in-memory persistence.

2. **Frontend**
   ```bash
   cd frontend
   npm install
   npm run dev  # opens on http://localhost:5173
   ```
   - Set `VITE_API_URL` in `.env` if your API runs on a different host/port (defaults to `http://localhost:4000`).

### Sample accounts
- Super admin: `admin@sentinel.local` / `admin123`
- Demo business owner: `owner@demomart.test` / `owner123`
- You can also sign up a new business from the web app (creates a new tenant).

### Notable endpoints
- Auth: `POST /api/auth/login`, `POST /api/auth/register`, `GET /api/auth/me`
- Business: `GET/POST /api/locations`, `GET/POST /api/registers`, `GET /api/events`, `GET/POST /api/suspicious-events`, `GET /api/reports/overview`, `GET /api/billing`
- Ingestion (API key or bearer token):
  - `POST /api/pos-events`
  - `POST /api/suspicious-events`
  - Provide `X-API-Key: <register.apiKey>` to ingest without a user token.
- Live feed (SSE): `GET /api/live?token=<JWT>`
- Super admin: `GET/POST /api/admin/tenants`, `PATCH /api/admin/tenants/:id`, `GET/POST /api/admin/plans`, `GET /api/admin/analytics`

### Frontend surfaces
- **Business:** onboarding wizard, locations/registers, live feed (SSE), suspicious review, alert rules, reports/charts, integration guide with API keys, billing snapshot.
- **Super admin:** tenant list/detail, plan management, platform analytics, system health heartbeat.

### Persistence
- Postgres (Prisma) is the default for dev/prod. Set `DATABASE_URL` and optionally `PERSISTENCE_DRIVER=pg` (defaults to pg when unset). For quick demos or tests you can opt into the in-memory store with `PERSISTENCE_DRIVER=memory`.
- In-memory/JSON datastore at `backend/data/db.json` remains available for fast local testing; it seeds demo tenants, plans, and events and will auto-recreate if deleted.
- Auth safety checks: on startup the backend backfills missing password hashes for any legacy users (if a `password` field exists) and ensures core collections/plans exist. Auth routes log successes/failures to help debug sign-up/login issues.

## Database Setup (Prisma + Postgres)
1. Copy env and configure:
   ```bash
   cd backend
   cp .env.example .env
   ```
   - Set `DATABASE_URL` to your Postgres connection string.
   - Choose the driver: `PERSISTENCE_DRIVER=pg` (for Prisma/Postgres) or `memory` (in-memory/JSON). Dev/prod default to Postgres when unset.
2. Install dependencies (if not already):
   ```bash
   npm install
   ```
3. Run migrations:
   ```bash
   npm run prisma:migrate
   ```
4. Seed demo data (tenant, location, register, camera + mapping, admin user):
   ```bash
   npm run prisma:seed
   ```
5. Start the API (honours `PERSISTENCE_DRIVER`):
   ```bash
   npm run dev
   ```

### Seeded demo/admin access (Postgres driver)
- Super admin: `admin@sentinel.local` / `admin123`
- Demo tenant: **Sentinel Demo Retailer**
  - Location: **Main Store**
  - Register: **Register 1** (apiKey: `demo-register-api-key`)
  - Camera: **Front Counter Camera** (ingestKey: `demo-ingest-key`)
  - Mapping: camera → register

## Environment configuration
- `DATABASE_URL` (required for Postgres): Postgres connection string.
- `PERSISTENCE_DRIVER`: optional; defaults to `pg` for dev/prod and `memory` for tests. Do not use `memory` in production.
- `JWT_SECRET` (required outside tests): long random string used to sign access tokens.
- `CORS_ORIGIN`: comma-separated list of allowed origins (e.g. `http://localhost:5173`).
- `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_EMBED_MODEL`: AI summarization/embedding keys.
- `TWELVELABS_API_KEY`, `TWELVELABS_MODEL`, `TWELVELABS_API_BASE`: AI video analysis keys.
- Feature flags: `ENABLE_LIVE_SSE`, `ENABLE_DEMO_CONNECTOR`, `VISION_ANALYSIS_ENABLED`, `TWELVELABS_ANALYZE_ENABLED`, etc.
- See `backend/.env.example` for a complete, commented list.

## Logging
- Structured logging is emitted to stdout/stderr with levels `debug`, `info`, `warn`, and `error`. Development logs are human-readable; production logs are JSON-friendly for collectors.
- Startup logs include environment, port, and selected persistence driver. Global error handling logs uncaught errors with request metadata to aid debugging.
