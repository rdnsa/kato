# KATO: Kato Report

Toilet cleanliness reporting for UPI Kampus Tasikmalaya. A visitor scans the QR sticker in a toilet, describes the problem and sends a photo. Gemini checks the report, the cleaning staff for that area get the task on Telegram, and the supervisor follows every ticket from a dashboard.

- **Pelapor** (reporter): no account. `/scan` → `/r/{qr}` → `/s/{ticket}` to follow the status.
- **Petugas** (staff): no account. Tasks arrive on Telegram with a signed link to `/t/{token}` to accept and upload proof.
- **Supervisor**: logs in at `/admin` for the dashboard, recaps with Excel export, staff, toilets and QR stickers, areas, rules and the Telegram connection.

Product context and design principles live in [PRODUCT.md](PRODUCT.md).

## Repository

| Path | What |
|---|---|
| `frontend/` | React 19 + Vite 8 + TanStack Router/Query + Tailwind v4 web app |
| `frontend/worker/` | Cloudflare Worker: serves the app, runs the API (`/api/*`) and the per-minute cron |
| `frontend/migrations/` | D1 schema |
| `deploy/seed/` | Campus areas, toilets and staff for D1 |
| `docs/` | [Architecture](docs/architecture.md), [deployment](docs/deployment.md), [decisions](docs/adr/) |

Until December 2026 the API was a Rust service on a VPS; it lives in git history before the Cloudflare-only move ([ADR 7](docs/adr/0007-cloudflare-only.md)).

## Local development

Needs Node 22.12+. Everything runs locally: Wrangler simulates D1 and R2 in `frontend/.wrangler/`.

```sh
cd frontend
npm install
cp .dev.vars.example .dev.vars    # fill in APP_SECRET, GEMINI_API_KEYS, SUPERVISOR_SIGNUP_CODE
npm run db:migrate:local
npx wrangler d1 execute kato-upi --local --file ../deploy/seed/campus.sql
npm run build                     # the Worker serves dist/ for non-API paths

npm run dev:api                   # API on 127.0.0.1:8787
npm run dev                       # web app on localhost:5173, proxies /api to the API
```

Without a Telegram bot and Resend key, tasks escalate to the dashboard and e-mail jobs fail and retry, so reporting still works. The cron does not fire under `wrangler dev`; open `http://127.0.0.1:8787/cdn-cgi/handler/scheduled` to run it once. `.dev.vars` is git-ignored. Never commit API keys.

## Checks

```sh
cd frontend && npx vite build && npx tsc -b && npx vitest run
```

`npx vite build` regenerates `src/routeTree.gen.ts`, which the type check needs. The Worker tests in `worker/index.test.ts` run the API end to end against local D1 and R2, with Gemini and Telegram stubbed.

CI (`.github/workflows/ci.yml`) runs the same checks and deploys on `v*` tags.

## Deployment

One Cloudflare Worker with D1, R2 and a cron trigger: [docs/deployment.md](docs/deployment.md).
