# 5. Argon2id for supervisor passwords

Status: accepted, supersedes the earlier PBKDF2 choice

## Context

PBKDF2 through WebCrypto was chosen while the backend was planned to run on Cloudflare Workers, where it is the only native option. The backend now runs as a native Rust service (ADR 2).

## Decision

Hash supervisor passwords with Argon2id (the `argon2` crate defaults: 19 MiB, 2 iterations, the OWASP baseline). Sessions are random tokens stored in Redis under their hash.

## Consequences

- Argon2id is memory-hard and resists GPU cracking far better than PBKDF2.
- Hashing costs a few tens of milliseconds and some memory per login, which login rate limiting keeps bounded.
