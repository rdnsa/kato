/**
 * KATO domain: entities of the toilet-report workflow and the business rules from the system
 * proposal (BR-xx references). Nothing here performs I/O; use cases feed in time and data.
 */
import type { components } from "../shared/api-contract";

type S = components["schemas"];
export type TicketStatus = S["TicketStatus"];
export type AssignmentStatus = S["AssignmentStatus"];
export type EscalationReason = S["EscalationReason"];
export type IssueCategory = S["IssueCategory"];
export type ToiletKind = S["ToiletKind"];
export type OperationalSettings = S["OperationalSettings"];

// Errors ----------------------------------------------------------------------------------

export type Rule =
  | "invalid_transition"
  | "assignment_not_current"
  | "assignment_closed"
  | "deadline_passed"
  | "deadline_not_reached";

export type Failure =
  | { kind: "not_found"; resource: string }
  | { kind: "gone"; message: string }
  | { kind: "validation"; field: string; message: string }
  | { kind: "rule"; rule: Rule }
  | { kind: "conflict" }
  | { kind: "unauthorized" }
  | { kind: "rate_limited"; retryAfterSecs: number }
  | { kind: "unavailable"; service: string; detail: string };

/** Every expected failure a use case can report; the HTTP layer maps each kind to one status. */
export class AppError extends Error {
  constructor(readonly failure: Failure) {
    super("detail" in failure ? `${failure.kind}: ${failure.detail}` : failure.kind === "rule" ? failure.rule : failure.kind);
  }
}

export const notFound = (resource: string) => new AppError({ kind: "not_found", resource });
export const invalid = (field: string, message: string) => new AppError({ kind: "validation", field, message });
export const ruleError = (rule: Rule) => new AppError({ kind: "rule", rule });
export const unavailable = (service: string, detail: string) => new AppError({ kind: "unavailable", service, detail });
export const isFailure = (e: unknown, kind: Failure["kind"]): e is AppError =>
  e instanceof AppError && e.failure.kind === kind;

// Labels ----------------------------------------------------------------------------------

export const ISSUE_CATEGORIES: Record<IssueCategory, string> = {
  dirty_floor: "Lantai kotor",
  wet_floor: "Lantai becek",
  odor: "Bau tidak sedap",
  no_soap: "Sabun habis",
  no_tissue: "Tisu habis",
  water_problem: "Gangguan air",
  clogged_toilet: "Kloset tersumbat/tidak bisa flush",
  broken_fixture: "Fasilitas rusak",
  trash_full: "Tempat sampah penuh",
  other: "Lainnya",
};

export const TOILET_KINDS: Record<ToiletKind, string> = {
  male: "Laki-laki",
  female: "Perempuan",
  accessible: "Disabilitas",
  guest: "Tamu",
  unisex: "Gabungan",
};

export const STATUS_LABELS: Record<TicketStatus, string> = {
  validating: "Divalidasi",
  rejected: "Ditolak",
  duplicate: "Duplikat",
  awaiting_acceptance: "Menunggu Petugas",
  escalated: "Dieskalasi",
  in_progress: "Dikerjakan",
  resolved: "Selesai",
};

export const ESCALATION_LABELS: Record<EscalationReason, string> = {
  no_active_pic: "Tidak ada petugas aktif yang bisa dihubungi lewat Telegram",
  response_timeout: "PIC tidak merespons sebelum batas waktu",
  declined: "PIC menolak tugas",
  ai_unavailable: "Validasi AI tidak tersedia, perlu keputusan supervisor",
};

/** Not finished yet. Duplicate detection compares against these (BR-12). */
export const ACTIVE_STATUSES: TicketStatus[] = ["validating", "awaiting_acceptance", "escalated", "in_progress"];
export const OPEN_ASSIGNMENT: AssignmentStatus[] = ["pending", "notified", "accepted"];

/** "Gedung C · Lt 4 · Laki-laki · WC 2": the kind is included because a floor often has a men's and a women's "WC 1". */
export const locationLabel = (building: string, floor: number, kind: ToiletKind, label: string) =>
  `${building} · Lt ${floor} · ${TOILET_KINDS[kind]} · ${label}`;

export const isOneOf = <T extends string>(values: readonly T[] | Record<T, unknown>, value: unknown): value is T =>
  typeof value === "string" && (Array.isArray(values) ? values.includes(value as T) : value in values);

// Field rules -----------------------------------------------------------------------------

export function requiredText(field: string, value: unknown, maxChars: number): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed) throw invalid(field, "wajib diisi");
  if ([...trimmed].length > maxChars) throw invalid(field, `maksimal ${maxChars} karakter`);
  return trimmed;
}

/** International digits, e.g. `6281234567890`, from the formats people type in Indonesia. */
export function parsePhone(input: unknown, field = "whatsapp"): string {
  const digits = String(input ?? "").replace(/[\s\-().+]/g, "");
  if (!/^\d+$/.test(digits)) throw invalid(field, "nomor hanya boleh berisi angka");
  const international = digits.startsWith("0") ? `62${digits.slice(1)}` : digits.startsWith("8") ? `62${digits}` : digits;
  if (international.length < 10 || international.length > 15) throw invalid(field, "panjang nomor tidak valid");
  return international;
}

export function parseEmail(input: unknown): string {
  const value = String(input ?? "").trim().toLowerCase();
  const at = value.indexOf("@");
  const local = value.slice(0, at);
  const domain = value.slice(at + 1);
  const valid =
    value.length <= 254 &&
    at > 0 &&
    local.length > 0 &&
    !domain.includes("@") &&
    domain.includes(".") &&
    !domain.startsWith(".") &&
    !domain.endsWith(".") &&
    !/\s/.test(value);
  if (!valid) throw invalid("email", "format email tidak valid");
  return value;
}

/** Length over composition rules, per NIST SP 800-63B. */
export function validatePassword(password: unknown) {
  const chars = [...String(password ?? "")].length;
  if (chars < 10) throw invalid("password", "minimal 10 karakter");
  if (chars > 128) throw invalid("password", "maksimal 128 karakter");
}

export const REPORT_MAX_CHARS = 1000;

/** BR-08: complaint text length after trimming. */
export function parseDescription(input: unknown, minChars: number): string {
  const trimmed = String(input ?? "").trim();
  const chars = [...trimmed].length;
  if (chars < minChars) throw invalid("description", `minimal ${minChars} karakter`);
  if (chars > REPORT_MAX_CHARS) throw invalid("description", `maksimal ${REPORT_MAX_CHARS} karakter`);
  return trimmed;
}

export function validateToilet(input: { building: unknown; floor: unknown; kind: unknown; label: unknown }) {
  const floor = Number(input.floor);
  if (!Number.isInteger(floor) || floor < -5 || floor > 50) throw invalid("floor", "lantai di luar rentang wajar");
  if (!isOneOf(TOILET_KINDS, input.kind)) throw invalid("kind", "peruntukan tidak dikenal");
  return {
    building: requiredText("building", input.building, 80),
    floor,
    kind: input.kind,
    label: requiredText("label", input.label, 80),
  };
}

export function validateAreaIds(ids: unknown): string[] {
  const unique = [...new Set(Array.isArray(ids) ? ids.map(String) : [])].sort();
  if (unique.length === 0) throw invalid("area_ids", "pilih minimal satu wilayah kerja");
  return unique;
}

// Settings (BR-30) ------------------------------------------------------------------------

export const DEFAULT_SETTINGS: OperationalSettings = {
  response_timeout_minutes: 10,
  min_description_chars: 15,
  reports_per_device_per_hour: 5,
  problem_toilet_threshold: 5,
  monthly_report_day: 1,
  monthly_report_hour: 7,
  templates: {
    assignment:
      "*Tugas kebersihan baru* ({ticket})\n\n📍 {location}\n⚠️ Masalah: {issues}\n\n*Saran tugas:*\n{task}\n\n" +
      "Detail tiket: {link}\n\nKetuk *Saya Kerjakan* di bawah dalam {minutes} menit.",
    accepted:
      "Terima kasih, tugas {ticket} tercatat sedang Anda kerjakan.\n\n📍 {location}\n{task}\n\n" +
      "Setelah selesai, buka tautan ini dan ambil foto bukti langsung dengan kamera:\n{link}",
    escalation:
      "*Eskalasi tiket {ticket}*\n\n📍 {location}\n⚠️ Masalah: {issues}\nAlasan: {reason}\nPIC: {staff} {staff_phone}\n\n" +
      "Dashboard: {link}\n\nKetuk nama petugas di bawah untuk meneruskan tugas.",
  },
};

const RANGES: [keyof OperationalSettings, number, number][] = [
  ["response_timeout_minutes", 1, 120],
  ["min_description_chars", 5, 200],
  ["reports_per_device_per_hour", 1, 100],
  ["problem_toilet_threshold", 1, 1000],
  ["monthly_report_day", 1, 28],
  ["monthly_report_hour", 0, 23],
];

/** Missing fields fall back to defaults, like the stored revisions written by older versions. */
export function validateSettings(input: unknown): OperationalSettings {
  const raw = (input ?? {}) as Partial<OperationalSettings>;
  const settings = { ...DEFAULT_SETTINGS, ...raw, templates: { ...DEFAULT_SETTINGS.templates, ...raw.templates } };
  for (const [field, min, max] of RANGES) {
    const value = settings[field];
    if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
      throw invalid(field, `harus di antara ${min} dan ${max}`);
    }
  }
  for (const name of ["assignment", "accepted", "escalation"] as const) {
    const body = settings.templates[name];
    const field = `templates.${name}`;
    if (typeof body !== "string" || !body.trim() || [...body].length > 2000) {
      throw invalid(field, "wajib diisi, maksimal 2000 karakter");
    }
    if (!body.includes("{link}")) throw invalid(field, "harus memuat {link}");
  }
  return settings;
}

// Tickets and assignments -----------------------------------------------------------------

export interface Ticket {
  id: string;
  number: string;
  toilet_id: string;
  description: string;
  report_photo_id: string;
  status: TicketStatus;
  parent_ticket_id: string | null;
  rejection_reason: string | null;
  escalation_reason: EscalationReason | null;
  issue_categories: IssueCategory[];
  task_suggestion: string | null;
  validated_at: string | null;
  current_assignment_id: string | null;
  proof_photo_id: string | null;
  device_hash: string;
  client_request_id: string;
  created_at: string;
  /** First acceptance; response time = accepted_at - created_at (BR-24). */
  accepted_at: string | null;
  resolved_at: string | null;
  /** Optimistic-locking counter maintained by the repository. */
  version: number;
}

/** One attempt to hand a ticket to a staff member; a reassignment creates a new one (delegation history). */
export interface Assignment {
  id: string;
  ticket_id: string;
  staff_id: string;
  /** Null when the system picked the PIC; the supervisor otherwise (BR-18). */
  assigned_by: string | null;
  status: AssignmentStatus;
  notified_at: string | null;
  deadline_at: string | null;
  accepted_at: string | null;
  closed_at: string | null;
  created_at: string;
}

export type Actor =
  | { type: "reporter" }
  | { type: "system" }
  | { type: "staff"; id: string }
  | { type: "supervisor"; id: string };

/** Event payloads keep the serde shape of the Rust version: `{"type": kind, ...fields}`. */
export type EventKind =
  | { type: "created" }
  | { type: "validated"; categories: IssueCategory[]; task_suggestion: string }
  | { type: "rejected"; reason: string }
  | { type: "marked_duplicate"; parent_ticket_id: string }
  | { type: "assigned"; assignment_id: string; staff_id: string }
  | { type: "notified"; assignment_id: string; deadline_at: string }
  | { type: "accepted"; assignment_id: string }
  | { type: "declined"; assignment_id: string }
  | { type: "assignment_expired"; assignment_id: string }
  | { type: "escalated"; reason: EscalationReason }
  | { type: "proof_rejected"; reason: string }
  | { type: "resolved"; proof_photo_id: string };

/** One append-only history entry (BR-25). */
export interface TicketEvent {
  ticket_id: string;
  actor: Actor;
  kind: EventKind;
  status_after: TicketStatus;
  at: string;
}

const event = (t: Ticket, actor: Actor, kind: EventKind, at: string): TicketEvent => ({
  ticket_id: t.id,
  actor,
  kind,
  status_after: t.status,
  at,
});

function allow(t: Ticket, allowed: TicketStatus[]) {
  if (!allowed.includes(t.status)) throw ruleError("invalid_transition");
}

function requireCurrent(t: Ticket, a: Assignment) {
  if (t.current_assignment_id !== a.id || a.ticket_id !== t.id) throw ruleError("assignment_not_current");
}

function requireNotified(t: Ticket, a: Assignment) {
  requireCurrent(t, a);
  if (a.status !== "notified") throw ruleError("assignment_closed");
}

function close(a: Assignment, status: AssignmentStatus, now: string) {
  a.status = status;
  a.closed_at = now;
}

function escalateOpen(t: Ticket, reason: EscalationReason, now: string) {
  t.status = "escalated";
  t.escalation_reason = reason;
  return event(t, { type: "system" }, { type: "escalated", reason }, now);
}

const minutesAfter = (iso: string, minutes: number) => new Date(Date.parse(iso) + minutes * 60_000).toISOString();

/**
 * Ticket lifecycle (proposal 4.4):
 *   validating -> rejected | duplicate                      (AI verdict, BR-11..13)
 *   validating -> awaiting_acceptance -> in_progress -> resolved
 *   awaiting_acceptance <-> escalated                       (timeout, decline, no PIC, AI down; reassign BR-18)
 */
export const tickets = {
  /** FR-03: the ticket exists as soon as the form is accepted; validation runs afterwards. */
  submit(
    fields: Pick<Ticket, "number" | "toilet_id" | "description" | "report_photo_id" | "device_hash" | "client_request_id">,
    now: string,
  ): [Ticket, TicketEvent] {
    const ticket: Ticket = {
      id: crypto.randomUUID(),
      ...fields,
      status: "validating",
      parent_ticket_id: null,
      rejection_reason: null,
      escalation_reason: null,
      issue_categories: [],
      task_suggestion: null,
      validated_at: null,
      current_assignment_id: null,
      proof_photo_id: null,
      created_at: now,
      accepted_at: null,
      resolved_at: null,
      version: 0,
    };
    return [ticket, event(ticket, { type: "reporter" }, { type: "created" }, now)];
  },

  /** BR-13: invalid reports are kept with the reason but never reach staff. */
  reject(t: Ticket, reason: string, now: string) {
    allow(t, ["validating"]);
    t.status = "rejected";
    t.rejection_reason = reason;
    t.validated_at = now;
    return event(t, { type: "system" }, { type: "rejected", reason }, now);
  },

  /** BR-12: duplicates stay stored (they count towards location frequency) but notify nobody. */
  markDuplicate(t: Ticket, parentId: string, now: string) {
    allow(t, ["validating"]);
    if (parentId === t.id) throw ruleError("invalid_transition");
    t.status = "duplicate";
    t.parent_ticket_id = parentId;
    t.validated_at = now;
    return event(t, { type: "system" }, { type: "marked_duplicate", parent_ticket_id: parentId }, now);
  },

  /** FR-04/05: stores the AI verdict; status stays validating until assigned or escalated. */
  recordValidation(t: Ticket, categories: IssueCategory[], taskSuggestion: string, now: string) {
    allow(t, ["validating"]);
    t.issue_categories = categories;
    t.task_suggestion = taskSuggestion;
    t.validated_at = now;
    return event(t, { type: "system" }, { type: "validated", categories, task_suggestion: taskSuggestion }, now);
  },

  /** Hands the ticket to a staff member; an open current assignment is superseded (BR-18). */
  assign(t: Ticket, staffId: string, assignedBy: string | null, current: Assignment | null, now: string): [Assignment, TicketEvent] {
    allow(t, ["validating", "awaiting_acceptance", "escalated"]);
    if (t.status === "validating" && !t.validated_at) throw ruleError("invalid_transition");
    if (current && t.current_assignment_id === current.id) {
      if (OPEN_ASSIGNMENT.includes(current.status)) close(current, "superseded", now);
    } else if (t.current_assignment_id || current) {
      throw ruleError("assignment_not_current");
    }
    const assignment: Assignment = {
      id: crypto.randomUUID(),
      ticket_id: t.id,
      staff_id: staffId,
      assigned_by: assignedBy,
      status: "pending",
      notified_at: null,
      deadline_at: null,
      accepted_at: null,
      closed_at: null,
      created_at: now,
    };
    t.current_assignment_id = assignment.id;
    t.status = "awaiting_acceptance";
    t.escalation_reason = null;
    const actor: Actor = assignedBy ? { type: "supervisor", id: assignedBy } : { type: "system" };
    return [assignment, event(t, actor, { type: "assigned", assignment_id: assignment.id, staff_id: staffId }, now)];
  },

  /** Escalation before anyone was assigned (no PIC, AI unavailable). */
  escalate(t: Ticket, reason: EscalationReason, now: string) {
    allow(t, ["validating"]);
    return escalateOpen(t, reason, now);
  },

  /** The Telegram message went out; the deadline is fixed now so later settings changes do not apply (BR-30). */
  recordNotified(t: Ticket, a: Assignment, now: string, timeoutMinutes: number) {
    allow(t, ["awaiting_acceptance"]);
    requireCurrent(t, a);
    if (a.status !== "pending") throw ruleError("assignment_closed");
    a.status = "notified";
    a.notified_at = now;
    a.deadline_at = minutesAfter(now, timeoutMinutes);
    return event(t, { type: "system" }, { type: "notified", assignment_id: a.id, deadline_at: a.deadline_at }, now);
  },

  /** The message could not be delivered. Closed as superseded so recaps do not blame the staff member. */
  undeliverable(t: Ticket, a: Assignment, now: string) {
    allow(t, ["awaiting_acceptance"]);
    requireCurrent(t, a);
    if (a.status !== "pending") throw ruleError("assignment_closed");
    close(a, "superseded", now);
    return escalateOpen(t, "no_active_pic", now);
  },

  /** FR-09 / BR-19: "Saya Kerjakan" within the deadline. */
  accept(t: Ticket, a: Assignment, now: string) {
    allow(t, ["awaiting_acceptance"]);
    requireNotified(t, a);
    if (a.deadline_at && Date.parse(now) > Date.parse(a.deadline_at)) throw ruleError("deadline_passed");
    a.status = "accepted";
    a.accepted_at = now;
    t.status = "in_progress";
    t.accepted_at ??= now;
    return event(t, { type: "staff", id: a.staff_id }, { type: "accepted", assignment_id: a.id }, now);
  },

  /** "Tidak Bisa": escalate without waiting for the deadline. */
  decline(t: Ticket, a: Assignment, now: string): TicketEvent[] {
    allow(t, ["awaiting_acceptance"]);
    requireNotified(t, a);
    close(a, "declined", now);
    const declined = event(t, { type: "staff", id: a.staff_id }, { type: "declined", assignment_id: a.id }, now);
    return [declined, escalateOpen(t, "declined", now)];
  },

  /** BR-17: deadline passed without "Saya Kerjakan". */
  expire(t: Ticket, a: Assignment, now: string): TicketEvent[] {
    allow(t, ["awaiting_acceptance"]);
    requireNotified(t, a);
    if (!a.deadline_at || Date.parse(now) < Date.parse(a.deadline_at)) throw ruleError("deadline_not_reached");
    close(a, "expired", now);
    const expired = event(t, { type: "system" }, { type: "assignment_expired", assignment_id: a.id }, now);
    return [expired, escalateOpen(t, "response_timeout", now)];
  },

  /** FR-11 / BR-23: only the accepting PIC completes the ticket, with a proof photo. */
  resolve(t: Ticket, a: Assignment, proofPhotoId: string, now: string) {
    allow(t, ["in_progress"]);
    requireCurrent(t, a);
    if (a.status !== "accepted") throw ruleError("assignment_closed");
    close(a, "completed", now);
    t.status = "resolved";
    t.proof_photo_id = proofPhotoId;
    t.resolved_at = now;
    return event(t, { type: "staff", id: a.staff_id }, { type: "resolved", proof_photo_id: proofPhotoId }, now);
  },

  /** BR-21: a rejected proof is logged without changing state. */
  proofRejected(t: Ticket, staffId: string, reason: string, now: string) {
    return event(t, { type: "staff", id: staffId }, { type: "proof_rejected", reason }, now);
  },
};
