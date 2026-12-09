# KATO: Kato Report

Toilet cleanliness reporting for UPI Kampus Tasikmalaya. A visitor scans the QR sticker in a toilet, describes the problem and sends a photo. Gemini checks the report, the cleaning staff for that area get the task on WhatsApp, and the supervisor follows every ticket from a dashboard.

- **Pelapor** (reporter): no account. `/scan` → `/r/{qr}` → `/s/{ticket}` to follow the status.
- **Petugas** (staff): no account. Tasks arrive on WhatsApp with a signed link to `/t/{token}` to accept and upload proof.
- **Supervisor**: logs in at `/admin` for the dashboard, recaps with Excel export, staff, toilets and QR stickers, areas, rules and the WhatsApp connection.

Product context and design principles live in [PRODUCT.md](PRODUCT.md).

## Repository

| Path | What |
|---|---|
| `backend/` | Rust (Axum) API, Cargo workspace: `domain` → `application` → `infrastructure` → `api` |
| `backend/migrations/` | Postgres schema, applied automatically at startup |
| `frontend/` | React 19 + Vite 8 + TanStack Router/Query + Tailwind v4 web app |
| `frontend/worker/` | Cloudflare Worker: serves the app and proxies `/api/*` to the VPS |
| `deploy/` | Docker Compose for the VPS (api, postgres, redis, openwa, cloudflared), `bootstrap.sh`, and campus seeds in `seed/` |
| `docs/` | [Architecture](docs/architecture.md), [deployment](docs/deployment.md), [decisions](docs/adr/) |

## Local development

Needs Rust 1.90+, Node 22.12+ and Docker or Podman.

```sh
# Postgres and Redis
docker run -d --name kato-pg -e POSTGRES_USER=kato -e POSTGRES_PASSWORD=kato -e POSTGRES_DB=kato -p 55432:5432 postgres:18-alpine
docker run -d --name kato-redis -p 56379:6379 redis:8-alpine

# API on 127.0.0.1:8080
cp deploy/.env.example backend/.env   # then edit, see below
cd backend && cargo run -p kato-api

# Web app on localhost:5173, proxies /api to the API
cd frontend && npm install && npm run dev
```

For `backend/.env` in development set `DATABASE_URL=postgres://kato:kato@127.0.0.1:55432/kato`, `REDIS_URL=redis://127.0.0.1:56379`, `PUBLIC_BASE_URL=http://localhost:5173`, `COOKIE_SECURE=false`, `LOG_FORMAT=pretty`, `PHOTO_DIR=./data/photos`, `OPENWA_URL=http://127.0.0.1:2785`, any `SUPERVISOR_SIGNUP_CODE`, and real `GEMINI_API_KEYS`. WhatsApp and e-mail calls fail without OpenWA and Resend, and the job queue retries them, so reporting and the dashboard still work.

`backend/.env` is git-ignored. Never commit API keys.

## Checks

```sh
cd backend  && cargo fmt --check && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace
cd frontend && npx vite build && npx tsc -b && npx vitest run
```

`npx vite build` regenerates `src/routeTree.gen.ts`, which the type check needs. After changing the API, regenerate the client types with `npm run api:types` while the API is running.

CI (`.github/workflows/ci.yml`) runs the same checks, publishes the multi-arch API image to GHCR on `main` and tags, and deploys the Worker on `v*` tags.

## Deployment

One VPS behind Cloudflare Tunnel plus one Cloudflare Worker. Step by step: [docs/deployment.md](docs/deployment.md).
