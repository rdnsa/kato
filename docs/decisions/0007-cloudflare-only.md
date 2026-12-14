# 7. Everything on Cloudflare: one Worker with D1, R2 and a cron trigger

Status: accepted, supersedes ADRs 1, 2, 3 and 5. The WhatsApp parts are superseded by [ADR 8](0008-telegram.md)

## Context

The team decided not to run a VPS (December 2026). The Rust API, Postgres, Redis and the local photo volume needed one. The web app already ran as a Cloudflare Worker, and Cloudflare offers a database (D1), object storage (R2) and scheduled invocations (cron triggers) that fit KATO's size: a few hundred reports a month on one campus.

## Decision

The Worker (now `app/src/server/`) serves the web app and the whole API. It is a TypeScript port of the Rust use cases with the same routes, payloads and error envelope, so the web client did not change.

- Postgres becomes D1. Every write that belongs to one ticket goes into one `db.batch`, which D1 runs as a transaction. A trigger aborts the batch when the ticket's `version` is stale, which replaces `SELECT ... FOR UPDATE`.
- Photos go to R2. Workers cannot afford to decode images, so the browser re-encodes every photo through a canvas (rotation applied, metadata dropped, longest edge 1600 px) and the Worker only checks the JPEG structure, the frame size and strips metadata segments.
- Redis goes away. Sessions and rate-limit windows are D1 rows. The dashboard polls every 20 seconds instead of listening to Server-Sent Events.
- The job queue stays a transactional outbox in D1. A request that wrote jobs drains up to three of them after the response (`ctx.waitUntil`); a cron trigger every minute drains the rest, fires response deadlines and schedules the monthly recap.
- Supervisor passwords use PBKDF2-SHA256 with 100,000 iterations, the most WebCrypto allows in Workers. Argon2id is not available there.
- WhatsApp stays on OpenWA (ADR 4), which needs a long-running process. It runs outside Cloudflare and the Worker reaches it at `OPENWA_URL`. The webhook is now public and accepted only with a valid HMAC signature.

## Consequences

- No server to patch, and the free plan covers the expected load. Cloudflare handles TLS, scaling and backups (D1 Time Travel).
- The free plan limits each invocation to 10 ms of CPU. Password hashing is the heaviest step; if login starts failing with error 1102, move to Workers Paid.
- Cron triggers fire once a minute, so a response deadline can pass up to a minute late.
- WhatsApp needs a host for the OpenWA gateway or a switch to the WhatsApp Cloud API. Until one is set, tasks wait in the queue and fail after their retries.
- Recap queries run on demand without a cache. That is fine for one campus; add caching if the dashboard gets slow.
