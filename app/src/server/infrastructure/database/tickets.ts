/**
 * Tickets, their assignments and photos. Writes that belong together go through `d1.batch`, which D1
 * runs as one transaction; the ticket version trigger makes a stale write abort the whole batch.
 */
import { AppError } from "../../domain/errors";
import type { Assignment, IssueCategory, Photo, Ticket, TicketEvent } from "../../domain/ticket";
import { jobStatement, type ScheduledJob } from "./jobs";
import { isUniqueViolation, json, type Row, type Sql } from "./sql";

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

const isConflict = (e: unknown) => isUniqueViolation(e) || String(e).includes("ticket version conflict");

const toTicket = (r: Row): Ticket => ({ ...(r as unknown as Ticket), issue_categories: json<IssueCategory[]>(r.issue_categories, []) });

export class Tickets {
  constructor(private readonly sql: Sql) {}

  /** Human-friendly unique ticket number such as `KTO-000123` (BR-10). */
  async nextNumber() {
    const row = await this.sql.first<{ value: number }>(
      "UPDATE counters SET value = value + 1 WHERE name = 'ticket_number' RETURNING value",
    );
    return `KTO-${String(row?.value ?? 0).padStart(6, "0")}`;
  }

  async get(id: string) {
    const row = await this.sql.first<Row>("SELECT * FROM tickets WHERE id = ?", id);
    return row && toTicket(row);
  }

  async byClientRequest(clientRequestId: string) {
    const row = await this.sql.first<Row>("SELECT * FROM tickets WHERE client_request_id = ?", clientRequestId);
    return row && toTicket(row);
  }

  /** Active tickets at a toilet created before `before`, for duplicate detection (BR-12). */
  async activeAtToilet(toiletId: string, excludeId: string, before: string) {
    const rows = await this.sql.all<Row>(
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
    return this.sql.first<Assignment>("SELECT * FROM assignments WHERE id = ?", id);
  }

  /** Open assignments per staff member, for load balancing. */
  async openAssignmentCounts(staffIds: string[]) {
    if (!staffIds.length) return new Map<string, number>();
    const rows = await this.sql.all<{ staff_id: string; n: number }>(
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
    const d1 = this.sql.d1;
    const statements: D1PreparedStatement[] = c.photos.map((p) =>
      d1
        .prepare("INSERT INTO photos (id, storage_key, sha256, width, height, size_bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
        .bind(p.id, p.storage_key, p.sha256, p.width, p.height, p.size_bytes, p.created_at),
    );
    if (c.isNew) {
      statements.push(
        d1
          .prepare(
            `INSERT INTO tickets (id, number, toilet_id, description, report_photo_id, status, device_hash, client_request_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(t.id, t.number, t.toilet_id, t.description, t.report_photo_id, t.status, t.device_hash, t.client_request_id, t.created_at),
      );
    } else {
      statements.push(
        d1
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
        d1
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
        d1
          .prepare("INSERT INTO ticket_events (ticket_id, kind, actor_type, actor_id, status_after, data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
          .bind(e.ticket_id, type, e.actor.type, "id" in e.actor ? e.actor.id : null, e.status_after, JSON.stringify({ type, ...rest }), e.at),
      );
    }
    statements.push(...c.jobs.map((j) => jobStatement(d1, j)));
    try {
      await d1.batch(statements);
    } catch (e) {
      if (isConflict(e)) throw new AppError({ kind: "conflict" });
      throw e;
    }
    if (!c.isNew) t.version += 1;
  }

  photo(id: string) {
    return this.sql.first<Photo>("SELECT * FROM photos WHERE id = ?", id);
  }

  async photoHashExists(sha256: string) {
    return (await this.sql.first("SELECT 1 AS hit FROM photos WHERE sha256 = ? LIMIT 1", sha256)) !== null;
  }
}
