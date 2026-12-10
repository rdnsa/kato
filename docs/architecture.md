# Architecture

## System

```mermaid
flowchart LR
  subgraph phone[Phones]
    R[Pelapor browser]
    S[Petugas Telegram + browser]
    V[Supervisor browser / Telegram]
  end

  subgraph cf[Cloudflare]
    W[Worker kato<br/>web app + /api + cron]
    D1[(D1 kato-upi<br/>data, sessions, rate limits, job queue)]
    R2[(R2 kato-upi-photos<br/>photos)]
  end

  TG[Telegram Bot API]
  G[Gemini API]
  RS[Resend]

  R & S & V -->|HTTPS| W
  W --- D1
  W --- R2
  W -->|messages| TG
  TG -->|webhook with secret| W
  TG <--> S & V
  W --> G
  W --> RS
```

One Worker does everything. Requests for the web app are answered from its static assets without running any code (`run_worker_first` covers only `/api/*`). API requests run the router in `frontend/worker/index.ts`. A cron trigger runs the same Worker once a minute for background work. [ADR 7](adr/0007-cloudflare-only.md) explains why there is no server.

## Worker layout

| File | Holds |
|---|---|
| `worker/index.ts` | Routes, the error envelope, session cookie, security headers, the `scheduled` handler |
| `worker/api/app.ts` | Use cases: report, AI validation, Telegram dispatch, task link, auth, dashboard, master data, recaps, the job runner |
| `worker/api/domain.ts` | Ticket state machine, field validation, settings defaults, labels. No I/O |
| `worker/api/db.ts` | D1 queries, the atomic ticket commit, job queue, sessions, rate limits, read models |
| `worker/api/integrations.ts` | Gemini, Telegram and Resend clients |
| `worker/api/crypto.ts` | Task-link signatures, device fingerprints, PBKDF2 passwords |
| `worker/api/jpeg.ts`, `xlsx.ts` | Upload check and metadata stripping; the recap workbook |
| `migrations/` | D1 schema, applied with `npm run db:migrate` |

Response types come from `src/api/schema.d.ts`, the contract the web client is built on. It was generated from the former Rust API; edit it by hand when an endpoint changes.

## Ticket lifecycle

```mermaid
stateDiagram-v2
  [*] --> validating: report submitted
  validating --> rejected: AI says not a valid report
  validating --> duplicate: AI matches an open ticket for the same toilet
  validating --> escalated: AI still unavailable after retries, or no reachable PIC
  validating --> awaiting_acceptance: PIC picked by area, Telegram sent
  awaiting_acceptance --> in_progress: PIC taps "Saya Kerjakan"
  awaiting_acceptance --> escalated: deadline passed, PIC declined or message undeliverable
  escalated --> awaiting_acceptance: supervisor reassigns (Telegram button or dashboard)
  in_progress --> resolved: PIC uploads a proof photo
  rejected --> [*]
  duplicate --> [*]
  resolved --> [*]
```

Every transition writes a `ticket_events` row, the Riwayat timeline on the ticket page. Triggers make that table append-only.

A use case reads the ticket, applies the transition in `domain.ts` and hands `db.commit` everything that changed: the ticket, assignments, events, photos and new jobs. The commit is one D1 batch, so it lands completely or not at all. The update sets `version` to the value read plus one, and a trigger aborts the batch when another writer got there first. The use case then reloads and retries, up to three times.

## Background work

Side effects never run inside the state change. The jobs a change needs are inserted in the same batch (transactional outbox), then run in two places:

- right after a write request, `ctx.waitUntil` drains up to three due jobs, so a report is usually validated and the PIC messaged within seconds;
- the cron trigger drains up to 20 jobs every minute. It also fires response deadlines and enqueues the monthly recap.

A claimed job is leased for two minutes, so a job cut off mid-run is picked up again. Failures retry with backoff from 10 seconds up to 30 minutes, 8 attempts by default.

| Job | Does |
|---|---|
| `validate_ticket` | Gemini checks photo and text, suggests categories and the task, and matches duplicates against the toilet's open tickets. On the last failed attempt the ticket escalates with reason `ai_unavailable` |
| `notify_assignment` | Telegram the PIC: task, link, and the "Saya Kerjakan" / "Tidak Bisa" buttons. Schedules `expire_assignment` at the deadline. Escalates when the PIC is disconnected, blocked the bot, or every attempt failed |
| `expire_assignment` | Escalates when nobody accepted before the deadline |
| `notify_escalation` | Telegram connected supervisors with a button per reachable staff member |
| `send_accepted_message` | Confirms acceptance and sends the proof-upload link |
| `send_monthly_report` | Fans out to one job per supervisor, each e-mailing the monthly recap with the Excel file, 12 attempts |

A Telegram or Gemini outage delays work without losing it.

## Integrations

- **Gemini:** keys from `GEMINI_API_KEYS` are tried in order. A key that hits a rate limit cools down and the next one is used ([ADR 6](adr/0006-gemini-key-fallback.md)).
- **Telegram:** one bot ([ADR 8](adr/0008-telegram.md)). A bot cannot write first, so every staff member and supervisor has a signed `t.me` link; pressing Start there stores their chat id. Only connected staff are picked for tasks. Updates arrive at `/api/v1/webhooks/telegram` and need the `TELEGRAM_WEBHOOK_SECRET` header. Telegram has no idempotency key, so a job cut off right after sending can repeat a message.
- **Resend:** the monthly recap e-mail. Sends carry an idempotency key, so a retried job does not mail twice.

## Security

- Supervisor passwords: PBKDF2-SHA256, 100,000 iterations, per-user salt. Sessions are random tokens in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie; D1 stores only their SHA-256 and expires them after 30 idle minutes.
- Staff task links are HMAC-signed with `APP_SECRET` and stop working when the assignment closes or moves. Changing `APP_SECRET` invalidates every link already sent.
- Each toilet's QR holds a random token that can be rotated from Manajemen without reprinting the others.
- Reporter device ids are stored as keyed hashes. Reports are rate limited per device (setting) and per IP (60 an hour); logins per e-mail (10) and per IP (30) every 15 minutes.
- Uploaded photos lose their EXIF, XMP and comment segments before they are stored, even if a client skipped the canvas step.
- Photos are served only to logged-in supervisors, or through the task link to the assigned staff.

## Frontend

- File-based routes in `frontend/src/routes`. The admin pages sit under the pathless `admin/_panel` layout, which checks the session in `beforeLoad`.
- Server state uses TanStack Query. While a dashboard tab is visible it refetches tickets, summary and recap every 20 seconds.
- Reports are queued in IndexedDB when the phone is offline and sent once it is back online, with a `client_request_id` that makes the retry idempotent.
- Photos come from the live camera (`getUserMedia`), with the system camera through `<input capture>` as fallback. Both paths re-encode through a canvas before upload.
