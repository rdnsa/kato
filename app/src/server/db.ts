/**
 * D1 persistence. Writes that belong together go through `db.batch`, which D1 runs as one
 * transaction; the ticket version trigger makes a stale write abort the whole batch.
 */
import type { TelegramOwner } from "./crypto";
import type { components } from "../shared/api-contract";
import {
  AppError,
  type Assignment,
  type IssueCategory,
  type OperationalSettings,
  type Ticket,
  type TicketEvent,
  type ToiletKind,
  DEFAULT_SETTINGS,
  invalid,
  validateSettings,
} from "./domain";

type S = components["schemas"];
type Value = string | number | null;

export interface Toilet {
  id: string;
  area_id: string;
  building: string;
  floor: number;
  kind: ToiletKind;
  label: string;
  qr_token: string;
  is_active: boolean;
  created_at: string;
}

export interface Area {
  id: string;
  name: string;
  created_at: string;
}

export interface Staff {
  id: string;
  name: string;
  /** Contact number only; tasks go to `telegram_chat_id`. */
  whatsapp: string;
  telegram_chat_id: string | null;
  area_ids: string[];
  is_active: boolean;
  created_at: string;
}

export interface Supervisor {
  id: string;
  name: string;
  email: string;
  whatsapp: string;
  telegram_chat_id: string | null;
  password_hash: string;
  created_at: string;
}

export interface Photo {
  id: string;
  storage_key: string;
  /** Hash of the uploaded bytes; identical re-uploads are refused as proof (BR-21). */
  sha256: string;
  width: number;
  height: number;
  size_bytes: number;
  created_at: string;
}

export type PromptAction = { type: "accept" } | { type: "decline" } | { type: "reassign"; staff_id: string };
export interface PromptOption {
  label: string;
  action: PromptAction;
}

/** A Telegram message whose buttons wait for a tap. */
export interface Prompt {
  /** `<chat id>:<message id>`; Telegram numbers messages per chat. */
  message_id: string;
  ticket_id: string;
  assignment_id: string | null;
  recipient: string;
  options: PromptOption[];
  answered_at: string | null;
  created_at: string;
}

export type Job =
  | { kind: "validate_ticket"; ticket_id: string }
  | { kind: "notify_assignment"; assignment_id: string }
  | { kind: "expire_assignment"; assignment_id: string }
  | { kind: "notify_escalation"; ticket_id: string }
  | { kind: "send_accepted_message"; assignment_id: string }
  | { kind: "send_monthly_report"; year: number; month: number; supervisor_id?: string };

export interface ScheduledJob {
  job: Job;
  run_at: string;
  /** Enqueueing a second job with the same key is a no-op. */
  dedupe_key?: string;
  max_attempts?: number;
}

/** Everything one use case changed about one ticket, written atomically. */
export interface TicketCommit {
  ticket: Ticket;
  isNew: boolean;
  photos: Photo[];
  assignments: Assignment[];
  events: TicketEvent[];
  jobs: ScheduledJob[];
}

export const newCommit = (ticket: Ticket, isNew = false): TicketCommit => ({
  ticket,
  isNew,
  photos: [],
  assignments: [],
  events: [],
  jobs: [],
});

const bool = (v: unknown) => v === 1 || v === true;
const json = <T>(v: unknown, fallback: T): T => {
  try {
    return typeof v === "string" ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
};
const isUniqueViolation = (e: unknown) => String(e).includes("UNIQUE constraint failed");
const isConflict = (e: unknown) => isUniqueViolation(e) || String(e).includes("ticket version conflict");

type Row = Record<string, unknown>;

const toTicket = (r: Row): Ticket => ({ ...(r as unknown as Ticket), issue_categories: json<IssueCategory[]>(r.issue_categories, []) });
const toToilet = (r: Row): Toilet => ({ ...(r as unknown as Toilet), is_active: bool(r.is_active) });
const toStaff = (r: Row): Staff => ({ ...(r as unknown as Staff), is_active: bool(r.is_active), area_ids: json<string[]>(r.area_ids, []) });
const toPrompt = (r: Row): Prompt => ({ ...(r as unknown as Prompt), options: json<PromptOption[]>(r.options, []) });

const STAFF_SELECT = `SELECT s.id, s.name, s.whatsapp, s.telegram_chat_id, s.is_active, s.created_at,
  (SELECT json_group_array(area_id) FROM (SELECT area_id FROM staff_areas WHERE staff_id = s.id ORDER BY area_id)) AS area_ids
  FROM staff s`;

const minutes = (later: string, earlier: string) => `(julianday(${later}) - julianday(${earlier})) * 1440`;

export class Db {
  constructor(private readonly d1: D1Database) {}

  private async first<T>(sql: string, ...params: Value[]) {
    return (await this.d1.prepare(sql).bind(...params).first<T>()) ?? null;
  }

  private async all<T>(sql: string, ...params: Value[]) {
    return (await this.d1.prepare(sql).bind(...params).all<T>()).results;
  }

  private async run(sql: string, ...params: Value[]) {
    return this.d1.prepare(sql).bind(...params).run();
  }

  ping() {
    return this.first("SELECT 1 AS ok");
  }

  // Tickets ------------------------------------------------------------------------------

  /** Human-friendly unique ticket number such as `KTO-000123` (BR-10). */
  async nextNumber() {
    const row = await this.first<{ value: number }>(
      "UPDATE counters SET value = value + 1 WHERE name = 'ticket_number' RETURNING value",
    );
    return `KTO-${String(row?.value ?? 0).padStart(6, "0")}`;
  }

  async ticket(id: string) {
    const row = await this.first<Row>("SELECT * FROM tickets WHERE id = ?", id);
    return row && toTicket(row);
  }

  async ticketByClientRequest(clientRequestId: string) {
    const row = await this.first<Row>("SELECT * FROM tickets WHERE client_request_id = ?", clientRequestId);
    return row && toTicket(row);
  }

  /** Active tickets at a toilet created before `before`, for duplicate detection (BR-12). */
  async activeAtToilet(toiletId: string, excludeId: string, before: string) {
    const rows = await this.all<Row>(
      `SELECT * FROM tickets WHERE toilet_id = ? AND id <> ? AND created_at <= ?
         AND status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress')
       ORDER BY created_at DESC LIMIT 20`,
      toiletId,
      excludeId,
      before,
    );
    return rows.map(toTicket);
  }

  assignment(id: string) {
    return this.first<Assignment>("SELECT * FROM assignments WHERE id = ?", id);
  }

  /** Open assignments per staff member, for load balancing. */
  async openAssignmentCounts(staffIds: string[]) {
    if (!staffIds.length) return new Map<string, number>();
    const rows = await this.all<{ staff_id: string; n: number }>(
      `SELECT staff_id, count(*) AS n FROM assignments
       WHERE staff_id IN (${staffIds.map(() => "?").join(",")}) AND status IN ('pending', 'notified', 'accepted')
       GROUP BY staff_id`,
      ...staffIds,
    );
    return new Map(rows.map((r) => [r.staff_id, r.n]));
  }

  /** Throws `conflict` when the ticket changed since it was read or an idempotency key was reused. */
  async commit(c: TicketCommit) {
    const t = c.ticket;
    const statements: D1PreparedStatement[] = c.photos.map((p) =>
      this.d1
        .prepare("INSERT INTO photos (id, storage_key, sha256, width, height, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(p.id, p.storage_key, p.sha256, p.width, p.height, p.size_bytes, p.created_at),
    );
    if (c.isNew) {
      statements.push(
        this.d1
          .prepare(
            `INSERT INTO tickets (id, number, toilet_id, description, report_photo_id, status, device_hash, client_request_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(t.id, t.number, t.toilet_id, t.description, t.report_photo_id, t.status, t.device_hash, t.client_request_id, t.created_at),
      );
    } else {
      statements.push(
        this.d1
          .prepare(
            `UPDATE tickets SET status = ?, parent_ticket_id = ?, rejection_reason = ?, escalation_reason = ?, issue_categories = ?,
               task_suggestion = ?, validated_at = ?, current_assignment_id = ?, proof_photo_id = ?, accepted_at = ?, resolved_at = ?,
               version = ? WHERE id = ?`,
          )
          .bind(
            t.status,
            t.parent_ticket_id,
            t.rejection_reason,
            t.escalation_reason,
            JSON.stringify(t.issue_categories),
            t.task_suggestion,
            t.validated_at,
            t.current_assignment_id,
            t.proof_photo_id,
            t.accepted_at,
            t.resolved_at,
            t.version + 1,
            t.id,
          ),
      );
    }
    // Order matters: a superseded assignment must be closed before its replacement is inserted.
    for (const a of c.assignments) {
      statements.push(
        this.d1
          .prepare(
            `INSERT INTO assignments (id, ticket_id, staff_id, assigned_by, status, notified_at, deadline_at, accepted_at, closed_at, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET status = excluded.status, notified_at = excluded.notified_at,
               deadline_at = excluded.deadline_at, accepted_at = excluded.accepted_at, closed_at = excluded.closed_at`,
          )
          .bind(a.id, a.ticket_id, a.staff_id, a.assigned_by, a.status, a.notified_at, a.deadline_at, a.accepted_at, a.closed_at, a.created_at),
      );
    }
    for (const e of c.events) {
      const { type, ...rest } = e.kind;
      statements.push(
        this.d1
          .prepare("INSERT INTO ticket_events (ticket_id, kind, actor_type, actor_id, status_after, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(e.ticket_id, type, e.actor.type, "id" in e.actor ? e.actor.id : null, e.status_after, JSON.stringify({ type, ...rest }), e.at),
      );
    }
    statements.push(...c.jobs.map((j) => this.jobStatement(j)));
    try {
      await this.d1.batch(statements);
    } catch (e) {
      if (isConflict(e)) throw new AppError({ kind: "conflict" });
      throw e;
    }
    if (!c.isNew) t.version += 1;
  }

  photo(id: string) {
    return this.first<Photo>("SELECT * FROM photos WHERE id = ?", id);
  }

  async photoHashExists(sha256: string) {
    return (await this.first("SELECT 1 AS hit FROM photos WHERE sha256 = ? LIMIT 1", sha256)) !== null;
  }

  // Toilets and areas --------------------------------------------------------------------

  async toilet(id: string) {
    const row = await this.first<Row>("SELECT * FROM toilets WHERE id = ?", id);
    return row && toToilet(row);
  }

  async toiletByQr(qrToken: string) {
    const row = await this.first<Row>("SELECT * FROM toilets WHERE qr_token = ?", qrToken);
    return row && toToilet(row);
  }

  async toilets() {
    return (await this.all<Row>("SELECT * FROM toilets ORDER BY building, floor, label")).map(toToilet);
  }

  async saveToilet(t: Toilet, isNew: boolean) {
    const duplicate = "toilet dengan gedung, lantai, peruntukan dan zona ini sudah ada";
    try {
      if (isNew) {
        await this.run(
          "INSERT INTO toilets (id, area_id, building, floor, kind, label, qr_token, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
          t.id, t.area_id, t.building, t.floor, t.kind, t.label, t.qr_token, t.is_active ? 1 : 0, t.created_at,
        );
      } else {
        await this.run(
          "UPDATE toilets SET area_id = ?, building = ?, floor = ?, kind = ?, label = ?, qr_token = ?, is_active = ? WHERE id = ?",
          t.area_id, t.building, t.floor, t.kind, t.label, t.qr_token, t.is_active ? 1 : 0, t.id,
        );
      }
    } catch (e) {
      if (isUniqueViolation(e)) throw invalid("label", duplicate);
      throw e;
    }
  }

  areas() {
    return this.all<Area>("SELECT id, name, created_at FROM areas ORDER BY name");
  }

  area(id: string) {
    return this.first<Area>("SELECT id, name, created_at FROM areas WHERE id = ?", id);
  }

  async saveArea(a: Area, isNew: boolean) {
    try {
      if (isNew) await this.run("INSERT INTO areas (id, name, created_at) VALUES (?, ?, ?)", a.id, a.name, a.created_at);
      else await this.run("UPDATE areas SET name = ? WHERE id = ?", a.name, a.id);
    } catch (e) {
      if (isUniqueViolation(e)) throw invalid("name", "nama area sudah dipakai");
      throw e;
    }
  }

  // Staff --------------------------------------------------------------------------------

  async staffList() {
    return (await this.all<Row>(`${STAFF_SELECT} ORDER BY s.name`)).map(toStaff);
  }

  async staff(id: string) {
    const row = await this.first<Row>(`${STAFF_SELECT} WHERE s.id = ?`, id);
    return row && toStaff(row);
  }

  /** Staff who can receive a task: active, in the area and connected to Telegram. */
  async reachableStaffForArea(areaId: string) {
    const rows = await this.all<Row>(
      `${STAFF_SELECT} WHERE s.is_active = 1 AND s.telegram_chat_id IS NOT NULL AND s.id IN (SELECT staff_id FROM staff_areas WHERE area_id = ?) ORDER BY s.name`,
      areaId,
    );
    return rows.map(toStaff);
  }

  async saveStaff(s: Staff, isNew: boolean) {
    const write = isNew
      ? this.d1
          .prepare("INSERT INTO staff (id, name, whatsapp, is_active, created_at) VALUES (?, ?, ?, ?, ?)")
          .bind(s.id, s.name, s.whatsapp, s.is_active ? 1 : 0, s.created_at)
      : this.d1.prepare("UPDATE staff SET name = ?, whatsapp = ?, is_active = ? WHERE id = ?").bind(s.name, s.whatsapp, s.is_active ? 1 : 0, s.id);
    await this.d1.batch([
      write,
      this.d1.prepare("DELETE FROM staff_areas WHERE staff_id = ?").bind(s.id),
      ...s.area_ids.map((area) => this.d1.prepare("INSERT INTO staff_areas (staff_id, area_id) VALUES (?, ?)").bind(s.id, area)),
    ]);
  }

  // Supervisors and sessions ------------------------------------------------------------

  supervisors() {
    return this.all<Supervisor>("SELECT * FROM supervisors ORDER BY name");
  }

  supervisor(id: string) {
    return this.first<Supervisor>("SELECT * FROM supervisors WHERE id = ?", id);
  }

  supervisorByEmail(email: string) {
    return this.first<Supervisor>("SELECT * FROM supervisors WHERE lower(email) = lower(?)", email);
  }

  supervisorByChat(chatId: string) {
    return this.first<Supervisor>("SELECT * FROM supervisors WHERE telegram_chat_id = ? ORDER BY created_at LIMIT 1", chatId);
  }

  // Telegram connections ----------------------------------------------------------------

  /** Connects the chat unless another one already is; returns the person and the chat now in force. */
  async linkTelegram(owner: TelegramOwner, id: string, chatId: string) {
    await this.run(`UPDATE ${owner} SET telegram_chat_id = ? WHERE id = ? AND telegram_chat_id IS NULL`, chatId, id);
    return this.first<{ name: string; telegram_chat_id: string }>(`SELECT name, telegram_chat_id FROM ${owner} WHERE id = ?`, id);
  }

  /** Sets the phone number of everyone connected on this chat; returns how many were updated. */
  async setPhoneByChat(chatId: string, phone: string) {
    const results = await this.d1.batch(
      ["staff", "supervisors"].map((t) => this.d1.prepare(`UPDATE ${t} SET whatsapp = ? WHERE telegram_chat_id = ?`).bind(phone, chatId)),
    );
    return results.reduce((n, r) => n + (r.meta.changes ?? 0), 0);
  }

  async unlinkTelegram(owner: TelegramOwner, id: string) {
    await this.run(`UPDATE ${owner} SET telegram_chat_id = NULL WHERE id = ?`, id);
  }

  /** The person blocked the bot: everyone on this chat has to press Start again. */
  async forgetChat(chatId: string) {
    await this.d1.batch(
      ["staff", "supervisors"].map((t) => this.d1.prepare(`UPDATE ${t} SET telegram_chat_id = NULL WHERE telegram_chat_id = ?`).bind(chatId)),
    );
  }

  async insertSupervisor(s: Supervisor) {
    try {
      await this.run(
        "INSERT INTO supervisors (id, name, email, whatsapp, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        s.id, s.name, s.email, s.whatsapp, s.password_hash, s.created_at,
      );
    } catch (e) {
      if (isUniqueViolation(e)) throw invalid("email", "e-mail sudah terdaftar");
      throw e;
    }
  }

  async createSession(tokenHash: string, supervisorId: string, expiresAt: string) {
    await this.run("INSERT INTO sessions (token_hash, supervisor_id, expires_at) VALUES (?, ?, ?)", tokenHash, supervisorId, expiresAt);
  }

  /** Resolves and slides the idle timeout in one statement (BR-05). */
  async touchSession(tokenHash: string, now: string, expiresAt: string) {
    const row = await this.first<{ supervisor_id: string }>(
      "UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? RETURNING supervisor_id",
      expiresAt,
      tokenHash,
      now,
    );
    return row?.supervisor_id ?? null;
  }

  async deleteSession(tokenHash: string) {
    await this.run("DELETE FROM sessions WHERE token_hash = ?", tokenHash);
  }

  /** Fixed window: the first hit opens the window; returns the count inside it and when it resets. */
  async hitRateLimit(key: string, now: string, resetAt: string) {
    return (await this.first<{ count: number; reset_at: string }>(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN reset_at <= ? THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ? THEN excluded.reset_at ELSE reset_at END
       RETURNING count, reset_at`,
      key,
      resetAt,
      now,
      now,
    ))!;
  }

  // Settings (BR-30) -------------------------------------------------------------------

  async settings(): Promise<OperationalSettings> {
    const row = await this.first<{ value: string }>("SELECT value FROM settings_revisions ORDER BY id DESC LIMIT 1");
    if (!row) return DEFAULT_SETTINGS;
    try {
      return validateSettings(JSON.parse(row.value));
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  async saveSettings(settings: OperationalSettings, by: string, now: string) {
    await this.run("INSERT INTO settings_revisions (value, created_by, created_at) VALUES (?, ?, ?)", JSON.stringify(settings), by, now);
  }

  // Message buttons ---------------------------------------------------------------------

  async insertPrompt(p: Prompt) {
    await this.run(
      `INSERT INTO prompts (message_id, ticket_id, assignment_id, recipient, options, answered_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (message_id) DO NOTHING`,
      p.message_id, p.ticket_id, p.assignment_id, p.recipient, JSON.stringify(p.options), p.answered_at, p.created_at,
    );
  }

  async prompt(messageId: string) {
    const row = await this.first<Row>("SELECT * FROM prompts WHERE message_id = ?", messageId);
    return row && toPrompt(row);
  }

  /** False when another tap already answered the prompt. */
  async markPromptAnswered(messageId: string, at: string) {
    const result = await this.run("UPDATE prompts SET answered_at = ? WHERE message_id = ? AND answered_at IS NULL", at, messageId);
    return result.meta.changes === 1;
  }

  /** Lets the person tap again after a failure that changed nothing. */
  async reopenPrompt(messageId: string) {
    await this.run("UPDATE prompts SET answered_at = NULL WHERE message_id = ?", messageId);
  }

  // Jobs -------------------------------------------------------------------------------

  private jobStatement(j: ScheduledJob) {
    return this.d1
      .prepare(
        `INSERT INTO jobs (kind, payload, run_at, max_attempts, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (dedupe_key) DO NOTHING`,
      )
      .bind(j.job.kind, JSON.stringify(j.job), j.run_at, j.max_attempts ?? 8, j.dedupe_key ?? null, new Date().toISOString());
  }

  async enqueue(j: ScheduledJob) {
    await this.jobStatement(j).run();
  }

  /** Leases the oldest due job for two minutes (longer than any job's timeouts); an interrupted job reruns after that. */
  claimJob(now: string) {
    const lease = new Date(Date.parse(now) + 2 * 60_000).toISOString();
    return this.first<{ id: number; payload: string; attempts: number; max_attempts: number }>(
      `UPDATE jobs SET attempts = attempts + 1, locked_until = ?
       WHERE id = (SELECT id FROM jobs WHERE completed_at IS NULL AND failed_at IS NULL AND run_at <= ?
                     AND (locked_until IS NULL OR locked_until < ?) ORDER BY run_at LIMIT 1)
       RETURNING id, payload, attempts, max_attempts`,
      lease,
      now,
      now,
    );
  }

  async completeJob(id: number, now: string) {
    await this.run("UPDATE jobs SET completed_at = ?, locked_until = NULL, last_error = NULL WHERE id = ?", now, id);
  }

  async failJob(id: number, attempt: number, maxAttempts: number, error: string, now: string) {
    const message = error.slice(0, 2000);
    if (attempt >= maxAttempts) {
      await this.run("UPDATE jobs SET failed_at = ?, locked_until = NULL, last_error = ? WHERE id = ?", now, message, id);
    } else {
      const delayMs = Math.min(5 * 2 ** Math.min(attempt, 20), 30 * 60) * 1000;
      const runAt = new Date(Date.parse(now) + delayMs).toISOString();
      await this.run("UPDATE jobs SET run_at = ?, locked_until = NULL, last_error = ? WHERE id = ?", runAt, message, id);
    }
  }

  /** Housekeeping: finished jobs after 45 days, expired sessions and rate-limit windows. */
  async prune(now: string) {
    const cutoff = new Date(Date.parse(now) - 45 * 86_400_000).toISOString();
    await this.d1.batch([
      this.d1.prepare("DELETE FROM jobs WHERE coalesce(completed_at, failed_at) < ?").bind(cutoff),
      this.d1.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(now),
      this.d1.prepare("DELETE FROM rate_limits WHERE reset_at <= ?").bind(now),
    ]);
  }

  // Read models --------------------------------------------------------------------------

  private static LIST_COLUMNS = `t.id, t.number, t.status, o.id AS toilet_id, o.building, o.floor, o.kind, o.label,
    t.description, t.issue_categories, t.escalation_reason, s.name AS staff_name, t.created_at, t.accepted_at, t.resolved_at, t.report_photo_id, t.task_suggestion`;
  private static LIST_FROM = `FROM tickets t JOIN toilets o ON o.id = t.toilet_id
    LEFT JOIN assignments a ON a.id = t.current_assignment_id LEFT JOIN staff s ON s.id = a.staff_id`;

  private static listItem(r: Row): S["TicketListItem"] {
    return {
      id: r.id as string,
      number: r.number as string,
      status: r.status as S["TicketStatus"],
      toilet: { id: r.toilet_id as string, building: r.building as string, floor: r.floor as number, kind: r.kind as ToiletKind, label: r.label as string },
      description: r.description as string,
      issue_categories: json<IssueCategory[]>(r.issue_categories, []),
      escalation_reason: (r.escalation_reason as S["EscalationReason"] | null) ?? null,
      staff_name: (r.staff_name as string | null) ?? null,
      created_at: r.created_at as string,
      accepted_at: (r.accepted_at as string | null) ?? null,
      resolved_at: (r.resolved_at as string | null) ?? null,
      report_photo_id: r.report_photo_id as string,
      task_suggestion: (r.task_suggestion as string | null) ?? null,
    };
  }

  async listTickets(f: { status?: string; building?: string; toilet_id?: string; from?: string; to?: string; search?: string; page: number; per_page: number }) {
    const where: string[] = [];
    const params: Value[] = [];
    const add = (sql: string, value: Value) => {
      where.push(sql);
      params.push(value);
    };
    if (f.status) add("t.status = ?", f.status);
    if (f.building?.trim()) add("o.building = ?", f.building.trim());
    if (f.toilet_id) add("t.toilet_id = ?", f.toilet_id);
    if (f.from) add("t.created_at >= ?", f.from);
    if (f.to) add("t.created_at < ?", f.to);
    const search = f.search?.trim();
    if (search) {
      const pattern = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      where.push("(t.number LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')");
      params.push(pattern, pattern);
    }
    const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = await this.first<{ n: number }>(`SELECT count(*) AS n ${Db.LIST_FROM} ${filter}`, ...params);
    const rows = await this.all<Row>(
      `SELECT ${Db.LIST_COLUMNS} ${Db.LIST_FROM} ${filter} ORDER BY t.created_at DESC, t.id LIMIT ? OFFSET ?`,
      ...params,
      f.per_page,
      (f.page - 1) * f.per_page,
    );
    return { items: rows.map(Db.listItem), total: total?.n ?? 0, page: f.page, per_page: f.per_page } satisfies S["Page_TicketListItem"];
  }

  async ticketDetail(id: string): Promise<S["TicketDetail"] | null> {
    const row = await this.first<Row>(
      `SELECT ${Db.LIST_COLUMNS}, t.proof_photo_id, p.number AS parent_ticket_number, t.rejection_reason
         ${Db.LIST_FROM} LEFT JOIN tickets p ON p.id = t.parent_ticket_id WHERE t.id = ?`,
      id,
    );
    if (!row) return null;
    const [assignments, events] = await Promise.all([
      this.all<S["AssignmentInfo"]>(
        `SELECT a.id, a.staff_id, s.name AS staff_name, s.whatsapp AS staff_whatsapp, sup.name AS assigned_by, a.status,
           a.notified_at, a.deadline_at, a.accepted_at, a.closed_at
         FROM assignments a JOIN staff s ON s.id = a.staff_id LEFT JOIN supervisors sup ON sup.id = a.assigned_by
         WHERE a.ticket_id = ? ORDER BY a.created_at`,
        id,
      ),
      this.all<Row>(
        `SELECT e.kind, e.actor_type, coalesce(s.name, sup.name) AS actor_name, e.status_after, e.data, e.created_at
         FROM ticket_events e
         LEFT JOIN staff s ON e.actor_type = 'staff' AND s.id = e.actor_id
         LEFT JOIN supervisors sup ON e.actor_type = 'supervisor' AND sup.id = e.actor_id
         WHERE e.ticket_id = ? ORDER BY e.id`,
        id,
      ),
    ]);
    return {
      ...Db.listItem(row),
      report_photo_id: row.report_photo_id as string,
      proof_photo_id: (row.proof_photo_id as string | null) ?? null,
      parent_ticket_number: (row.parent_ticket_number as string | null) ?? null,
      rejection_reason: (row.rejection_reason as string | null) ?? null,
      task_suggestion: (row.task_suggestion as string | null) ?? null,
      assignments,
      events: events.map((e) => ({
        kind: e.kind as string,
        actor_type: e.actor_type as string,
        actor_name: (e.actor_name as string | null) ?? null,
        status_after: e.status_after as S["TicketStatus"],
        data: json<unknown>(e.data, {}),
        at: e.created_at as string,
      })),
    };
  }

  publicStatusRow(number: string) {
    return this.first<Row>(
      `SELECT t.number, t.status, o.building, o.floor, o.kind, o.label, p.number AS parent_number, t.rejection_reason,
         t.created_at, t.accepted_at, t.resolved_at
       FROM tickets t JOIN toilets o ON o.id = t.toilet_id LEFT JOIN tickets p ON p.id = t.parent_ticket_id WHERE t.number = ?`,
      number,
    );
  }

  async summary(todayStart: string, weekStart: string): Promise<S["DashboardSummary"]> {
    const [open, row] = await Promise.all([
      this.all<S["StatusCount"]>(
        `SELECT status, count(*) AS count FROM tickets
         WHERE status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress') GROUP BY status`,
      ),
      this.first<{ received: number; resolved: number; avg_response: number | null; avg_resolution: number | null }>(
        `SELECT count(*) FILTER (WHERE created_at >= ?1) AS received,
                count(*) FILTER (WHERE resolved_at >= ?1) AS resolved,
                avg(${minutes("accepted_at", "created_at")}) FILTER (WHERE accepted_at >= ?2) AS avg_response,
                avg(${minutes("resolved_at", "created_at")}) FILTER (WHERE resolved_at >= ?2) AS avg_resolution
         FROM tickets WHERE created_at >= ?2 OR accepted_at >= ?2 OR resolved_at >= ?2`,
        todayStart,
        weekStart,
      ),
    ]);
    return {
      open,
      received_today: row?.received ?? 0,
      resolved_today: row?.resolved ?? 0,
      avg_response_minutes_7d: row?.avg_response ?? null,
      avg_resolution_minutes_7d: row?.avg_resolution ?? null,
    };
  }

  /** Ticket figures follow the cohort reported in [from, to); escalations and late responses count events in range. */
  async recap(from: string, to: string) {
    const [totals, events, byBuilding, byCategory, byToilet, byStaff, received, resolved] = await Promise.all([
      this.first<Row>(
        `SELECT count(*) AS received,
                count(*) FILTER (WHERE status = 'rejected') AS rejected,
                count(*) FILTER (WHERE status = 'duplicate') AS duplicate,
                count(*) FILTER (WHERE status = 'resolved') AS resolved,
                count(*) FILTER (WHERE status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress')) AS still_open,
                avg(${minutes("accepted_at", "created_at")}) AS avg_response,
                avg(${minutes("resolved_at", "created_at")}) AS avg_resolution
         FROM tickets WHERE created_at >= ?1 AND created_at < ?2`,
        from,
        to,
      ),
      this.first<{ escalations: number; late: number }>(
        `SELECT count(*) FILTER (WHERE kind = 'escalated') AS escalations, count(*) FILTER (WHERE kind = 'assignment_expired') AS late
         FROM ticket_events WHERE created_at >= ?1 AND created_at < ?2`,
        from,
        to,
      ),
      // Rejected reports are not real problems, so they never count against a building or toilet.
      this.all<S["NamedCount"]>(
        `SELECT o.building AS name, count(*) AS count FROM tickets t JOIN toilets o ON o.id = t.toilet_id
         WHERE t.created_at >= ?1 AND t.created_at < ?2 AND t.status <> 'rejected'
         GROUP BY o.building ORDER BY count DESC, o.building`,
        from,
        to,
      ),
      this.all<S["CategoryCount"]>(
        `SELECT c.value AS category, count(*) AS count FROM tickets t, json_each(t.issue_categories) c
         WHERE t.created_at >= ?1 AND t.created_at < ?2 GROUP BY c.value ORDER BY count DESC, c.value`,
        from,
        to,
      ),
      this.all<{ id: string; building: string; floor: number; kind: ToiletKind; label: string; reports: number; resolved: number }>(
        `SELECT o.id, o.building, o.floor, o.kind, o.label, count(*) AS reports, count(*) FILTER (WHERE t.status = 'resolved') AS resolved
         FROM tickets t JOIN toilets o ON o.id = t.toilet_id
         WHERE t.created_at >= ?1 AND t.created_at < ?2 AND t.status <> 'rejected'
         GROUP BY o.id ORDER BY reports DESC, o.building, o.floor, o.label`,
        from,
        to,
      ),
      this.all<S["StaffRecapRow"]>(
        `SELECT s.id AS staff_id, s.name, count(*) AS assigned,
                count(*) FILTER (WHERE a.accepted_at IS NOT NULL) AS accepted,
                count(*) FILTER (WHERE a.status = 'completed') AS completed,
                count(*) FILTER (WHERE a.status = 'expired') AS expired,
                count(*) FILTER (WHERE a.status = 'declined') AS declined,
                avg(${minutes("a.accepted_at", "a.notified_at")}) AS avg_response_minutes
         FROM assignments a JOIN staff s ON s.id = a.staff_id
         WHERE a.created_at >= ?1 AND a.created_at < ?2 GROUP BY s.id, s.name ORDER BY s.name`,
        from,
        to,
      ),
      this.all<{ day: string; n: number }>(
        `SELECT date(created_at, '+7 hours') AS day, count(*) AS n FROM tickets WHERE created_at >= ?1 AND created_at < ?2 GROUP BY day`,
        from,
        to,
      ),
      this.all<{ day: string; n: number }>(
        `SELECT date(resolved_at, '+7 hours') AS day, count(*) AS n FROM tickets WHERE resolved_at >= ?1 AND resolved_at < ?2 GROUP BY day`,
        from,
        to,
      ),
    ]);
    const receivedByDay = new Map(received.map((r) => [r.day, r.n]));
    const resolvedByDay = new Map(resolved.map((r) => [r.day, r.n]));
    const daily: S["DailyRow"][] = [];
    // Day buckets in WIB: shifting by 7 hours turns UTC calendar math into WIB calendar math.
    for (let t = Date.parse(from) + 7 * 3600_000; t < Date.parse(to) + 7 * 3600_000; t += 86_400_000) {
      const day = new Date(t).toISOString().slice(0, 10);
      daily.push({ date: day, received: receivedByDay.get(day) ?? 0, resolved: resolvedByDay.get(day) ?? 0 });
    }
    return {
      totals: {
        received: Number(totals?.received ?? 0),
        rejected: Number(totals?.rejected ?? 0),
        duplicate: Number(totals?.duplicate ?? 0),
        resolved: Number(totals?.resolved ?? 0),
        still_open: Number(totals?.still_open ?? 0),
        escalations: events?.escalations ?? 0,
        late_responses: events?.late ?? 0,
      },
      avg_response_minutes: (totals?.avg_response as number | null) ?? null,
      avg_resolution_minutes: (totals?.avg_resolution as number | null) ?? null,
      by_building: byBuilding,
      by_category: byCategory,
      byToilet,
      by_staff: byStaff,
      daily,
    };
  }
}
