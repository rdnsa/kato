# Architecture

## System

```mermaid
flowchart LR
  subgraph phone[Phones]
    R[Pelapor browser]
    S[Petugas WhatsApp + browser]
    V[Supervisor browser / WhatsApp]
  end

  subgraph cf[Cloudflare]
    W[Worker<br/>static app + /api proxy]
    A[Access<br/>service token]
    T[Tunnel]
  end

  subgraph vps[VPS · docker compose]
    API[kato-api<br/>Axum]
    PG[(Postgres<br/>data + job queue)]
    RD[(Redis<br/>cache · sessions · rate limit · pub/sub)]
    WA[OpenWA<br/>WhatsApp Web]
    CFD[cloudflared]
    PH[(photos volume)]
  end

  G[Gemini API]
  RS[Resend]

  R & S & V -->|HTTPS| W
  W -->|/api/* + X-Client-IP| A --> T --> CFD --> API
  API --- PG
  API --- RD
  API --- PH
  API <-->|REST + webhooks| WA
  WA <-->|WhatsApp| S & V
  API --> G
  API --> RS
```

No VPS port is open to the internet. The Worker is the only way in: it serves the built app from its assets and forwards `/api/*` through Cloudflare Access (a service token the Worker adds as headers) and the Tunnel. It also passes the visitor IP as `X-Client-IP` for rate limiting, and it refuses `/api/v1/webhooks/*`, which only OpenWA calls from inside the compose network.

## Backend layers

```mermaid
flowchart TB
  api[api<br/>Axum routes, OpenAPI, SSE, config] --> application
  api --> infrastructure
  infrastructure[infrastructure<br/>Postgres, Redis, OpenWA, Gemini, Resend, storage, crypto] --> application
  application[application<br/>use cases, ports, job handlers] --> domain
  domain[domain<br/>entities, state machine, validation]
```

`domain` and `application` have no I/O dependencies. Every external system sits behind a port trait in `application::ports`, implemented once in `infrastructure`. `api/src/main.rs` wires them together.

The OpenAPI document is generated from the handlers with utoipa and served at `/api/openapi.json`. The web client types in `frontend/src/api/schema.d.ts` come from it.

## Ticket lifecycle

```mermaid
stateDiagram-v2
  [*] --> validating: report submitted
  validating --> rejected: AI says not a valid report
  validating --> duplicate: AI matches an open ticket for the same toilet
  validating --> escalated: AI still unavailable after retries
  validating --> awaiting_acceptance: PIC picked by area, WhatsApp sent
  awaiting_acceptance --> in_progress: PIC votes "Saya Kerjakan"
  awaiting_acceptance --> escalated: deadline passed or PIC declined
  escalated --> awaiting_acceptance: supervisor reassigns (WhatsApp poll or dashboard)
  in_progress --> resolved: PIC uploads a proof photo
  rejected --> [*]
  duplicate --> [*]
  resolved --> [*]
```

Every transition writes a `ticket_events` row (the "Riwayat" timeline) and publishes a Redis message, which the supervisor dashboard receives over Server-Sent Events.

## Background work

Side effects never run inside the request. A use case inserts a row into `jobs` in the same transaction as the state change (transactional outbox). Workers claim due jobs with `FOR UPDATE SKIP LOCKED` and retry with backoff.

| Job | Does |
|---|---|
| `ValidateTicket` | Gemini checks photo and text, suggests categories and the task, and matches duplicates against the toilet's open tickets |
| `NotifyAssignment` | WhatsApp the PIC: task, link, and the "Saya Kerjakan" poll |
| `ExpireAssignment` | Runs at the response deadline and escalates when nobody accepted |
| `NotifyEscalation` | WhatsApp supervisors with a poll to pick another staff member |
| `SendAcceptedMessage` | Confirms acceptance and sends the proof-upload link |
| `SendMonthlyReport` | E-mails the monthly recap with the Excel file |

Because the queue lives in Postgres, a WhatsApp or Gemini outage delays work without losing it.

## Integrations

- **Gemini:** keys from `GEMINI_API_KEYS` are tried in order. A key that hits a rate limit cools down and the next one is used.
- **OpenWA:** one WhatsApp Web session (`OPENWA_SESSION`). Votes on polls come back as signed webhooks (`OPENWA_WEBHOOK_SECRET`). Supervisors link the phone by scanning the QR in Manajemen → Pengaturan.
- **Resend:** the monthly recap e-mail.

## Security

- Supervisor passwords: Argon2id ([ADR 0005](adr/0005-argon2id-passwords.md)). Sessions are random tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie, stored in Redis under a hash.
- Staff task links are HMAC-signed with `APP_SECRET` and expire with the assignment. Rotating `APP_SECRET` invalidates them all.
- Each toilet's QR holds a random token that can be rotated from Manajemen without reprinting the others.
- Reporter device ids are stored hashed. Reports are rate limited per device and per IP.
- Photos are served only to logged-in supervisors, or through the task link to the assigned staff.

## Frontend

- File-based routes in `frontend/src/routes`. The admin pages sit under the pathless `admin/_panel` layout, which checks the session in `beforeLoad`.
- Server state uses TanStack Query. SSE events invalidate the ticket, summary and recap queries.
- Reports are queued in IndexedDB when the phone is offline and sent once it is back online, with a `client_request_id` that makes the retry idempotent.
- Photos come from the live camera (`getUserMedia`), with the system camera through `<input capture>` as fallback.
