# 8. Telegram instead of WhatsApp

Status: accepted, supersedes ADR 4

## Context

OpenWA needs a process that is always on. The team wants neither a VPS nor a campus PC running for it, and nothing that costs money (December 2026). Until this change no task ever reached staff in production.

## Decision

Tasks and escalations go out through a Telegram bot. The Worker calls the Bot API over HTTPS and gets button taps back on a webhook, so everything stays on Cloudflare. The monthly recap stays an e-mail through Resend.

## Consequences

- Free and official: no phone to keep online and no ban risk.
- Staff must install Telegram and press Start once through their personal link. The bot cannot message a phone number.
- Staff who are not connected get no tasks; their area escalates to the supervisor instead.
- Phone numbers stay as contact details, still in columns and API fields named `whatsapp`.
