-- KATO schema for Cloudflare D1 (SQLite). Maps to the proposal's data stores:
--   D1 Tiket Laporan  -> tickets, assignments, ticket_events, photos, wa_prompts
--   D2 Data Petugas   -> staff, staff_areas, areas, toilets
--   D3 Akun Supervisor -> supervisors
-- Ids are UUID text, timestamps are ISO 8601 UTC text from Date.toISOString() (so they sort as text),
-- booleans are 0/1 and lists are JSON text.

CREATE TABLE areas (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    created_at  TEXT NOT NULL
);
CREATE UNIQUE INDEX areas_name_key ON areas (lower(name));

CREATE TABLE toilets (
    id          TEXT PRIMARY KEY,
    area_id     TEXT NOT NULL REFERENCES areas (id),
    building    TEXT NOT NULL,
    floor       INTEGER NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('male', 'female', 'accessible', 'guest', 'unisex')),
    label       TEXT NOT NULL,
    -- BR-01: one unguessable QR token per toilet; rotating it invalidates printed codes.
    qr_token    TEXT NOT NULL UNIQUE,
    is_active   INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
);
CREATE INDEX toilets_area_idx ON toilets (area_id);
-- Two toilets with the same place would print indistinguishable QR stickers; also keeps the seed idempotent.
CREATE UNIQUE INDEX toilets_place_key ON toilets (lower(building), floor, kind, lower(label));

CREATE TABLE staff (
    id          TEXT PRIMARY KEY,
    name        TEXT NOT NULL,
    -- Several staff may share one number (a team phone); votes are matched by poll message, not number.
    whatsapp    TEXT NOT NULL,
    -- BR-29: staff are deactivated, never deleted.
    is_active   INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL
);
CREATE INDEX staff_whatsapp_idx ON staff (whatsapp);

CREATE TABLE staff_areas (
    staff_id    TEXT NOT NULL REFERENCES staff (id) ON DELETE CASCADE,
    area_id     TEXT NOT NULL REFERENCES areas (id) ON DELETE CASCADE,
    PRIMARY KEY (staff_id, area_id)
);
CREATE INDEX staff_areas_area_idx ON staff_areas (area_id);

CREATE TABLE supervisors (
    id             TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    email          TEXT NOT NULL,
    whatsapp       TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    created_at     TEXT NOT NULL
);
CREATE UNIQUE INDEX supervisors_email_key ON supervisors (lower(email));
CREATE INDEX supervisors_whatsapp_idx ON supervisors (whatsapp);

CREATE TABLE sessions (
    -- SHA-256 of the cookie token, so a database dump does not hand out live sessions.
    token_hash     TEXT PRIMARY KEY,
    supervisor_id  TEXT NOT NULL REFERENCES supervisors (id) ON DELETE CASCADE,
    expires_at     TEXT NOT NULL
);

CREATE TABLE rate_limits (
    key       TEXT PRIMARY KEY,
    count     INTEGER NOT NULL,
    reset_at  TEXT NOT NULL
);

CREATE TABLE photos (
    id           TEXT PRIMARY KEY,
    storage_key  TEXT NOT NULL UNIQUE,
    -- BR-21: hash of the uploaded bytes, used to refuse re-submitted proof photos.
    sha256       TEXT NOT NULL,
    width        INTEGER NOT NULL,
    height       INTEGER NOT NULL,
    size_bytes   INTEGER NOT NULL,
    created_at   TEXT NOT NULL
);
CREATE INDEX photos_sha256_idx ON photos (sha256);

CREATE TABLE counters (
    name   TEXT PRIMARY KEY,
    value  INTEGER NOT NULL
);
INSERT INTO counters (name, value) VALUES ('ticket_number', 0);

CREATE TABLE tickets (
    id                     TEXT PRIMARY KEY,
    number                 TEXT NOT NULL UNIQUE,
    toilet_id              TEXT NOT NULL REFERENCES toilets (id),
    description            TEXT NOT NULL,
    report_photo_id        TEXT NOT NULL REFERENCES photos (id),
    status                 TEXT NOT NULL CHECK (status IN (
                               'validating', 'rejected', 'duplicate', 'awaiting_acceptance',
                               'escalated', 'in_progress', 'resolved')),
    parent_ticket_id       TEXT REFERENCES tickets (id),
    rejection_reason       TEXT,
    escalation_reason      TEXT CHECK (escalation_reason IN (
                               'no_active_pic', 'response_timeout', 'declined', 'ai_unavailable')),
    issue_categories       TEXT NOT NULL DEFAULT '[]',
    task_suggestion        TEXT,
    validated_at           TEXT,
    current_assignment_id  TEXT REFERENCES assignments (id) DEFERRABLE INITIALLY DEFERRED,
    proof_photo_id         TEXT REFERENCES photos (id),
    -- BR-31: keyed hash of the reporter's device id; no personal data is stored.
    device_hash            TEXT NOT NULL,
    -- BR-32: client idempotency key so offline retries never create a second ticket.
    client_request_id      TEXT NOT NULL UNIQUE,
    created_at             TEXT NOT NULL,
    accepted_at            TEXT,
    resolved_at            TEXT,
    version                INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX tickets_toilet_status_idx ON tickets (toilet_id, status);
CREATE INDEX tickets_status_created_idx ON tickets (status, created_at);
CREATE INDEX tickets_created_idx ON tickets (created_at);
CREATE INDEX tickets_resolved_idx ON tickets (resolved_at) WHERE resolved_at IS NOT NULL;

-- Optimistic locking: an update must set version to exactly one more than the stored value, so a
-- writer that read a stale row aborts the whole D1 batch instead of overwriting someone else's change.
CREATE TRIGGER tickets_version_check BEFORE UPDATE OF version ON tickets
    WHEN NEW.version <> OLD.version + 1
BEGIN
    SELECT RAISE(ABORT, 'ticket version conflict');
END;

CREATE TABLE assignments (
    id           TEXT PRIMARY KEY,
    ticket_id    TEXT NOT NULL REFERENCES tickets (id),
    staff_id     TEXT NOT NULL REFERENCES staff (id),
    assigned_by  TEXT REFERENCES supervisors (id),
    status       TEXT NOT NULL CHECK (status IN (
                     'pending', 'notified', 'accepted', 'expired', 'declined', 'superseded', 'completed')),
    notified_at  TEXT,
    deadline_at  TEXT,
    accepted_at  TEXT,
    closed_at    TEXT,
    created_at   TEXT NOT NULL
);
CREATE INDEX assignments_ticket_idx ON assignments (ticket_id, created_at);
CREATE INDEX assignments_staff_idx ON assignments (staff_id, created_at);
-- At most one open assignment per ticket, enforced by the database as a last line of defense.
CREATE UNIQUE INDEX assignments_one_open_per_ticket
    ON assignments (ticket_id) WHERE status IN ('pending', 'notified', 'accepted');

-- BR-25: append-only audit trail; corrections are new rows.
CREATE TABLE ticket_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_id     TEXT NOT NULL REFERENCES tickets (id),
    kind          TEXT NOT NULL,
    actor_type    TEXT NOT NULL CHECK (actor_type IN ('reporter', 'system', 'staff', 'supervisor')),
    actor_id      TEXT,
    status_after  TEXT NOT NULL,
    data          TEXT NOT NULL DEFAULT '{}',
    created_at    TEXT NOT NULL
);
CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, id);
CREATE INDEX ticket_events_kind_created_idx ON ticket_events (kind, created_at);

CREATE TRIGGER ticket_events_no_update BEFORE UPDATE ON ticket_events
BEGIN
    SELECT RAISE(ABORT, 'ticket_events is append-only');
END;
CREATE TRIGGER ticket_events_no_delete BEFORE DELETE ON ticket_events
BEGIN
    SELECT RAISE(ABORT, 'ticket_events is append-only');
END;

-- WhatsApp polls waiting for a vote ("Saya Kerjakan", supervisor reassignment).
CREATE TABLE wa_prompts (
    message_id     TEXT PRIMARY KEY,
    ticket_id      TEXT NOT NULL REFERENCES tickets (id),
    assignment_id  TEXT REFERENCES assignments (id),
    recipient      TEXT NOT NULL,
    options        TEXT NOT NULL,
    answered_at    TEXT,
    created_at     TEXT NOT NULL
);
CREATE INDEX wa_prompts_ticket_idx ON wa_prompts (ticket_id);

-- BR-30: every settings save is a new revision; the latest row is in force.
CREATE TABLE settings_revisions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    value       TEXT NOT NULL,
    created_by  TEXT REFERENCES supervisors (id),
    created_at  TEXT NOT NULL
);

-- Durable job queue (outbox): written in the same batch as the state change that needs it.
CREATE TABLE jobs (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    kind          TEXT NOT NULL,
    payload       TEXT NOT NULL,
    run_at        TEXT NOT NULL,
    attempts      INTEGER NOT NULL DEFAULT 0,
    max_attempts  INTEGER NOT NULL DEFAULT 8,
    dedupe_key    TEXT UNIQUE,
    locked_until  TEXT,
    last_error    TEXT,
    completed_at  TEXT,
    failed_at     TEXT,
    created_at    TEXT NOT NULL
);
CREATE INDEX jobs_due_idx ON jobs (run_at) WHERE completed_at IS NULL AND failed_at IS NULL;
