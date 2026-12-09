-- KATO initial schema. Maps to the proposal's data stores:
--   D1 Tiket Laporan  -> tickets, assignments, ticket_events, photos, wa_prompts
--   D2 Data Petugas   -> staff, staff_areas, areas, toilets
--   D3 Akun Supervisor -> supervisors
-- Status-like columns are TEXT + CHECK instead of enums so adding a value is a one-line migration.

CREATE TABLE areas (
    id          UUID PRIMARY KEY,
    name        TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX areas_name_key ON areas (lower(name));

CREATE TABLE toilets (
    id          UUID PRIMARY KEY,
    area_id     UUID NOT NULL REFERENCES areas (id),
    building    TEXT NOT NULL,
    floor       SMALLINT NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('male', 'female', 'accessible')),
    label       TEXT NOT NULL,
    -- BR-01: one unguessable QR token per toilet; rotating it invalidates printed codes.
    qr_token    TEXT NOT NULL UNIQUE,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX toilets_area_idx ON toilets (area_id);

CREATE TABLE staff (
    id          UUID PRIMARY KEY,
    name        TEXT NOT NULL,
    whatsapp    TEXT NOT NULL UNIQUE,
    -- BR-29: staff are deactivated, never deleted.
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE staff_areas (
    staff_id    UUID NOT NULL REFERENCES staff (id) ON DELETE CASCADE,
    area_id     UUID NOT NULL REFERENCES areas (id) ON DELETE CASCADE,
    PRIMARY KEY (staff_id, area_id)
);
CREATE INDEX staff_areas_area_idx ON staff_areas (area_id);

CREATE TABLE supervisors (
    id             UUID PRIMARY KEY,
    name           TEXT NOT NULL,
    email          TEXT NOT NULL,
    whatsapp       TEXT NOT NULL,
    password_hash  TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX supervisors_email_key ON supervisors (lower(email));
CREATE INDEX supervisors_whatsapp_idx ON supervisors (whatsapp);

CREATE TABLE photos (
    id           UUID PRIMARY KEY,
    storage_key  TEXT NOT NULL UNIQUE,
    -- BR-21: hash of the uploaded bytes, used to refuse re-submitted proof photos.
    sha256       TEXT NOT NULL,
    width        INTEGER NOT NULL,
    height       INTEGER NOT NULL,
    size_bytes   INTEGER NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX photos_sha256_idx ON photos (sha256);

CREATE SEQUENCE ticket_number_seq;

CREATE TABLE tickets (
    id                     UUID PRIMARY KEY,
    number                 TEXT NOT NULL UNIQUE,
    toilet_id              UUID NOT NULL REFERENCES toilets (id),
    description            TEXT NOT NULL,
    report_photo_id        UUID NOT NULL REFERENCES photos (id),
    status                 TEXT NOT NULL CHECK (status IN (
                               'validating', 'rejected', 'duplicate', 'awaiting_acceptance',
                               'escalated', 'in_progress', 'resolved')),
    parent_ticket_id       UUID REFERENCES tickets (id),
    rejection_reason       TEXT,
    escalation_reason      TEXT CHECK (escalation_reason IN (
                               'no_active_pic', 'response_timeout', 'declined', 'ai_unavailable')),
    issue_categories       TEXT[] NOT NULL DEFAULT '{}',
    task_suggestion        TEXT,
    validated_at           TIMESTAMPTZ,
    current_assignment_id  UUID,
    proof_photo_id         UUID REFERENCES photos (id),
    -- BR-31: keyed hash of the reporter's device id; no personal data is stored.
    device_hash            TEXT NOT NULL,
    -- BR-32: client idempotency key so offline retries never create a second ticket.
    client_request_id      UUID NOT NULL UNIQUE,
    created_at             TIMESTAMPTZ NOT NULL,
    accepted_at            TIMESTAMPTZ,
    resolved_at            TIMESTAMPTZ,
    version                INTEGER NOT NULL DEFAULT 0,
    updated_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX tickets_toilet_status_idx ON tickets (toilet_id, status);
CREATE INDEX tickets_status_created_idx ON tickets (status, created_at DESC);
CREATE INDEX tickets_created_idx ON tickets (created_at DESC);
CREATE INDEX tickets_resolved_idx ON tickets (resolved_at) WHERE resolved_at IS NOT NULL;

CREATE TABLE assignments (
    id           UUID PRIMARY KEY,
    ticket_id    UUID NOT NULL REFERENCES tickets (id),
    staff_id     UUID NOT NULL REFERENCES staff (id),
    assigned_by  UUID REFERENCES supervisors (id),
    status       TEXT NOT NULL CHECK (status IN (
                     'pending', 'notified', 'accepted', 'expired', 'declined', 'superseded', 'completed')),
    notified_at  TIMESTAMPTZ,
    deadline_at  TIMESTAMPTZ,
    accepted_at  TIMESTAMPTZ,
    closed_at    TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL
);
CREATE INDEX assignments_ticket_idx ON assignments (ticket_id, created_at);
CREATE INDEX assignments_staff_idx ON assignments (staff_id, created_at);
-- At most one open assignment per ticket, enforced by the database as a last line of defense.
CREATE UNIQUE INDEX assignments_one_open_per_ticket
    ON assignments (ticket_id) WHERE status IN ('pending', 'notified', 'accepted');

ALTER TABLE tickets
    ADD CONSTRAINT tickets_current_assignment_fk
    FOREIGN KEY (current_assignment_id) REFERENCES assignments (id) DEFERRABLE INITIALLY DEFERRED;

-- BR-25: append-only audit trail; corrections are new rows.
CREATE TABLE ticket_events (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    ticket_id     UUID NOT NULL REFERENCES tickets (id),
    kind          TEXT NOT NULL,
    actor_type    TEXT NOT NULL CHECK (actor_type IN ('reporter', 'system', 'staff', 'supervisor')),
    actor_id      UUID,
    status_after  TEXT NOT NULL,
    data          JSONB NOT NULL DEFAULT '{}',
    created_at    TIMESTAMPTZ NOT NULL
);
CREATE INDEX ticket_events_ticket_idx ON ticket_events (ticket_id, id);
CREATE INDEX ticket_events_kind_created_idx ON ticket_events (kind, created_at);

CREATE FUNCTION forbid_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'ticket_events is append-only';
END;
$$;
CREATE TRIGGER ticket_events_append_only
    BEFORE UPDATE OR DELETE ON ticket_events
    FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

-- WhatsApp polls waiting for a vote ("Saya Kerjakan", supervisor reassignment).
CREATE TABLE wa_prompts (
    message_id     TEXT PRIMARY KEY,
    ticket_id      UUID NOT NULL REFERENCES tickets (id),
    assignment_id  UUID REFERENCES assignments (id),
    recipient      TEXT NOT NULL,
    options        JSONB NOT NULL,
    answered_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL
);
CREATE INDEX wa_prompts_ticket_idx ON wa_prompts (ticket_id);

-- BR-30: every settings save is a new revision; the latest row is in force.
CREATE TABLE settings_revisions (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    value       JSONB NOT NULL,
    created_by  UUID REFERENCES supervisors (id),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Durable job queue, consumed with FOR UPDATE SKIP LOCKED.
CREATE TABLE jobs (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kind          TEXT NOT NULL,
    payload       JSONB NOT NULL,
    run_at        TIMESTAMPTZ NOT NULL,
    attempts      INTEGER NOT NULL DEFAULT 0,
    max_attempts  INTEGER NOT NULL DEFAULT 8,
    dedupe_key    TEXT UNIQUE,
    locked_until  TIMESTAMPTZ,
    last_error    TEXT,
    completed_at  TIMESTAMPTZ,
    failed_at     TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX jobs_due_idx ON jobs (run_at) WHERE completed_at IS NULL AND failed_at IS NULL;
