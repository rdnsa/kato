# 2. Cloudflare Worker in front of a VPS behind a Tunnel

Status: superseded by [ADR 7](0007-cloudflare-only.md)

## Context

A fully serverless Cloudflare stack was considered, but OpenWA needs a long-running WhatsApp Web session with a persistent browser state, and that cannot run in Workers. The campus has no public server to spare.

## Decision

Run the stateful services (API, Postgres, Redis, OpenWA) on one VPS with Docker Compose, with no open inbound port. `cloudflared` connects out to Cloudflare. A Worker serves the static web app and proxies `/api/*` to the tunnel hostname, which Cloudflare Access protects with a service token that only the Worker holds.

## Consequences

- The VPS is invisible to scanners, and TLS, caching and DDoS protection come from Cloudflare's free plan.
- The visitor IP reaches the API as `X-Client-IP`, set by the Worker from `CF-Connecting-IP`, so rate limits apply to real clients.
- One VPS is a single point of failure. Backups (see deployment guide) are the recovery plan; the job queue makes short outages lossless.
