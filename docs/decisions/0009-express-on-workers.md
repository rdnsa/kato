# 9. Express for the HTTP layer

Status: accepted

## Context

The API had a hand-written router of about 60 lines: a table of method and regex pairs. The team asked for Express, the framework most of them know, while staying on Cloudflare and keeping every endpoint's behaviour (December 2026).

## Decision

`app/src/server/http/` is an Express 5 app. The Worker's `fetch` handler serves static files as before and hands `/api/*` to Express through Cloudflare's Node HTTP bridge (`handleAsNodeRequest` from `cloudflare:node`, with the `nodejs_compat` flag). Routes, the session guard and the error envelope are Express routers and middleware. The `domain`, `application` and `infrastructure` layers did not change.

- Photo uploads are read with the platform's own `FormData` parser, so there is no `multer`.
- Each request still gets fresh services, through `res.locals.app`.
- The cron handler and the job drain after writes stay in `main.ts`, outside Express.
- Tests run in Node: `vitest` swaps `cloudflare:node` for a small stand-in that forwards the request to the Express server on a local port (`src/server/testing/cloudflare-node.ts`).

## Consequences

- Familiar routing and middleware for the team. The API contract, status codes and headers are unchanged, and all 37 tests pass.
- The Worker bundle is larger and runs Node compatibility code. That is acceptable at this traffic.
- A wrong HTTP method on an existing path now answers 404 instead of 405.
- Hono would have fit Workers more natively; Express was chosen for familiarity.
