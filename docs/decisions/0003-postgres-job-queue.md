# 3. Background jobs in Postgres (transactional outbox)

Status: superseded by [ADR 7](0007-cloudflare-only.md)

## Context

Most work after a report is a side effect on an unreliable system: Gemini, WhatsApp, e-mail, and timers such as the 10-minute response deadline. A crash between "ticket saved" and "message sent" must not lose the message.

## Decision

Use a `jobs` table. Use cases insert jobs in the same transaction as the state change. Workers in the API process claim due jobs with `SELECT … FOR UPDATE SKIP LOCKED`, run them, and retry with backoff. Deadlines are jobs with a future `run_at`.

## Consequences

- No extra broker to run. Jobs are visible and fixable with SQL.
- Exactly-once delivery is not guaranteed; handlers are idempotent (they check the current ticket and assignment state before acting).
- Throughput is far beyond what one campus needs. A dedicated queue would only matter at many times this load.
