# Local Dev Checklist (Backend)

1) Install dependencies
```bash
cd backend
npm install
```

2) Run DB migrations
```bash
npm run db:migrate
```

3) Start backend (nodemon → src/index.js)
```bash
npm run dev
```
Expect env loaded from `.env`, helmet/cors/rate limiting/logging active, no missing modules.

4) Health check
- `GET http://localhost:4000/api/health`
- Expect `{ "status": "ok", "env": "development" }` when DB is reachable (5xx on DB failure).

5) Start frontend
- From frontend directory, run your normal dev command (e.g. `npm run dev`).
- Confirm no CORS errors in the browser; API calls to `http://localhost:4000/...` should be 2xx.

6) Rate limiting quick note
- `/api/auth/*` and `/api/billing/*` are rate limited (429 on abuse). Normal usage should not hit limits.

7) Security Notifications & Overview
- Run Analyze on a clip; check Security Notifications feed and Security Overview page for updates and incident deep-links.

8) Usage & Plan
- Open Usage & Plan page; confirm billingMode/status and usage vs limits render. Manual upgrade and Stripe upgrade (if keys set) should be visible; Stripe button may be hidden if keys are absent.

9) Stripe webhook route
- `POST /api/billing/stripe/webhook` exists; without a valid Stripe signature it should return 4xx (not 404). `/api/webhooks/stripe` is also available.

10) Stale auth tokens
- If you see `TokenExpiredError` or repeated 401s in the browser during local dev, clear cookies/localStorage for `localhost:5173` and retry login (demo user: owner@demomart.test / owner123).
