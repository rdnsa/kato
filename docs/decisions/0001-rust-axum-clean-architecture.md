# 1. Rust + Axum API with a layered workspace

Status: superseded by [ADR 7](0007-cloudflare-only.md)

## Context

KATO handles photos, AI calls, WhatsApp messages and timers on a small VPS that should stay up without attention. The proposal asks for maintainable code that other developers can extend.

## Decision

Write the API in Rust with Axum and split it into four crates: `domain` (entities, ticket state machine, validation), `application` (use cases and port traits), `infrastructure` (Postgres, Redis, OpenWA, Gemini, Resend, storage, crypto) and `api` (HTTP, OpenAPI, wiring). Dependencies point inward only.

## Consequences

- One static binary of about 120 MB in a slim image, with low memory use on a 1 to 2 GB VPS.
- Business rules are unit tested without a database or network.
- Swapping a provider (for example the official WhatsApp Cloud API) means a new adapter behind the same port.
- Rust has a smaller hiring pool than Node or PHP. The layering and OpenAPI document are meant to keep the learning curve short.
