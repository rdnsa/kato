# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Pelapor (reporter):** students, lecturers and staff at UPI Kampus Tasikmalaya who find a dirty or broken toilet. They scan the QR sticker inside the toilet with their own phone, often standing in the toilet, one-handed, sometimes on weak signal. No account, no app install.
- **Petugas (cleaning staff):** 11 people (six outsourced, five PHL). They receive tasks on Telegram, open a link, accept, and send a proof photo taken on the spot. They never log in.
- **Supervisor kebersihan (management):** monitors tickets, reassigns escalations, manages staff, toilets and QR codes, and exports recaps. Mostly on a phone, sometimes on a desktop.

## Product Purpose

KATO turns a toilet complaint into a tracked ticket in one pass: photo and description in, AI validation, assignment to the staff member responsible for that area over Telegram, a proof photo out. Success means problems are fixed between routine cleaning rounds and the supervisor can see, per toilet and per staff member, what happened and how fast.

## Positioning

One QR per toilet fills the location in without typing; reporters who cannot scan pick the building, floor and toilet from a list instead (added 2026-12-09). Every step (report, validation, assignment, acceptance, proof) lands in one append-only audit trail, so recaps come from evidence instead of paper checklists.

## Operating Context

- Reporting flow: scan QR (or pick the toilet by hand), describe, photograph, send, follow the ticket status page.
- Staff flow: Telegram message with a signed task link and buttons to accept or decline; proof photo must come from the camera and must differ from the report photo.
- Supervisor flow: live ticket list, escalation handling (no PIC, response timeout, declined, AI unavailable), monthly report e-mailed as Excel.
- Campus buildings: Ki Hajar Dewantara (Lt. 2–4), Dewi Sartika (Lt. 1–5), RA. Kartini, Mohamad Yamin, Dr. Sutomo; zones Utara/Selatan; toilets for Laki-laki, Perempuan, Disabilitas.

## Capabilities and Constraints

- One Cloudflare Worker (Express API, cron, React app) with D1 and R2; Telegram bot for tasks, Resend for the monthly e-mail. No server.
- Gemini validates the photo and description; categories and a task suggestion come from it. It blocks only black, unrecognisable or clearly non-toilet photos; when it keeps failing the report goes through without it.
- Areas are one per building floor ("Gedung A – Isola Lt. 2"); a staff member can hold any mix of buildings and floors.
- UI copy is Indonesian; source code is English.
- Routine cleaning checklists ("Tugas per area") are out of scope for this system.

## Brand Commitments

- Name in UI: "Kato Report", with the UPI emblem (`app/public/logo-upi.svg`, taken from the AI-complaint project).
- Approved design: Figma file KATO-PROYEK (frames "Home Page FIX", "Pelapor Page FIX 2", "Login/Create Account Manajemen Page FIX", "Dashboard — …", "Rekap — …", "Manajemen — …", "Petugas take photo …", component section "KaTo - Compnent"). Screen flows come from these frames; colour, type, shape and motion follow docs/design-system.md (adopted 2026-12-09, replacing the "KaTo" library tokens).
- Footer line used across screens: "Kepedulian kecilmu, kenyamanan untuk semua."

## Evidence on Hand

- Proposal PDF (Kelompok 5) with business rules BR-01…BR-25.
- Figma screens listed above. No testimonials, usage numbers or press exist; none may be invented.

## Product Principles

1. The reporter finishes in under a minute without an account.
2. Every state change is visible to the person who caused it and recorded for the supervisor.
3. Staff act from Telegram; the web page is a single task, not an app to learn.
4. Evidence over claims: photos, timestamps and the audit trail are the product.

## Accessibility & Inclusion

Disabilitas toilets are first-class locations. Large touch targets (≥44px) for one-handed use; status never conveyed by colour alone.
