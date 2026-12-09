# 4. OpenWA for WhatsApp

Status: accepted. Since [ADR 7](0007-cloudflare-only.md) the gateway runs outside Cloudflare and the Worker calls it over HTTPS.

## Context

Staff already live in WhatsApp and will not install an app. The official WhatsApp Business Cloud API needs a verified business, template approval and per-conversation fees, which a campus unit cannot set up quickly.

## Decision

Use self-hosted OpenWA (WhatsApp Web, Baileys engine) with one dedicated number. Tasks and escalations are sent as text plus a poll ("Saya Kerjakan", or a list of staff for reassignment); votes come back as HMAC-signed webhooks.

## Consequences

- Free, and polls give staff one-tap answers.
- It is an unofficial client: WhatsApp can rate limit or ban the number, and the session needs the phone to come online occasionally. The number must be dedicated to KATO.
- Messaging sits behind the `WhatsAppGateway` port, so moving to the Cloud API later is a new adapter and new templates, not a rewrite.
