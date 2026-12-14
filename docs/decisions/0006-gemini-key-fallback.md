# 6. Ordered Gemini key fallback

Status: accepted

## Context

Reports are validated by Gemini. Free-tier keys have low per-minute and per-day limits, and a burst of reports after a class change can exceed one key.

## Decision

`GEMINI_API_KEYS` holds several keys in priority order. Each call uses the first key that is not cooling down; a rate-limited key cools down and the next one is tried. When every key fails, the validation job retries, and after the last attempt the ticket is escalated to a supervisor instead of being dropped.

## Consequences

- Capacity grows by adding keys, without code changes.
- Cooldowns are kept in process memory. This is correct for one API instance; with several replicas they would move to Redis.
