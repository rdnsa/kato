# KATO: Kato Report

Toilet cleanliness reporting for UPI Kampus Tasikmalaya. A visitor scans the QR sticker in a toilet, describes the problem and sends a photo. Gemini checks the report, the cleaning staff for that area get the task on Telegram, and the supervisor follows every ticket from a dashboard.

- **Pelapor** (reporter): no account. `/scan` → `/r/{qr}` → `/s/{ticket}` to follow the status.
- **Petugas** (staff): no account. Tasks arrive on Telegram with a signed link to `/t/{token}` to accept and upload proof.
- **Supervisor**: logs in at `/admin` for the dashboard, recaps with Excel export, staff, toilets and QR stickers, areas, rules and the Telegram connection.

Product context lives in [docs/product.md](docs/product.md), the visual system in [docs/design-system.md](docs/design-system.md).

## Repository

| Path | What |
|---|---|
| `app/` | The deployable: one Cloudflare Worker that serves the web app, runs the API (`/api/*`) and the per-minute cron |
| `app/src/web/` | React 19 + Vite 8 + TanStack Router/Query + Tailwind v4 web app, grouped by feature |
| `app/src/server/` | The Worker, in layers: `domain`, `application`, `infrastructure`, `http` (Express) |
| `app/src/shared/` | The API contract both sides compile against |
| `app/database/` | D1 migrations and seed data (campus areas, toilets, staff) |
| `docs/` | [Architecture](docs/architecture.md), [deployment](docs/deployment.md), [decisions](docs/decisions/), the user guide site (`docs/site/`) |

Until December 2026 the API was a Rust service on a VPS; it lives in git history before the Cloudflare-only move ([ADR 7](docs/decisions/0007-cloudflare-only.md)).

## Local development

Needs Node 22.12+. Everything runs locally: Wrangler simulates D1 and R2 in `app/.wrangler/`.

```sh
cd app
npm install
cp .dev.vars.example .dev.vars    # fill in APP_SECRET, GEMINI_API_KEYS, SUPERVISOR_SIGNUP_CODE
npm run db:migrate:local
npx wrangler d1 execute kato-upi --local --file database/seeds/campus.sql
npm run build                     # the Worker serves dist/ for non-API paths

npm run dev:api                   # API on 127.0.0.1:8787
npm run dev                       # web app on localhost:5173, proxies /api to the API
```

Without a Telegram bot and Resend key, tasks escalate to the dashboard and e-mail jobs fail and retry, so reporting still works. The cron does not fire under `wrangler dev`; open `http://127.0.0.1:8787/cdn-cgi/handler/scheduled` to run it once. `.dev.vars` is git-ignored. Never commit API keys.

## Checks

```sh
cd app && npx vite build && npx tsc -b && npx vitest run
```

`npx vite build` regenerates `src/web/routeTree.gen.ts`, which the type check needs. The Worker tests in `src/server/main.test.ts` run the Express API end to end against local D1 and R2, with Gemini and Telegram stubbed. In Node, `src/server/testing/cloudflare-node.ts` stands in for Cloudflare's Node HTTP bridge.

CI (`.github/workflows/ci.yml`) runs the same checks and deploys on `v*` tags.

## Deployment

One Cloudflare Worker with D1, R2 and a cron trigger: [docs/deployment.md](docs/deployment.md).
