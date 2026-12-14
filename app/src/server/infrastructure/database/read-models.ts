/** Dashboard, public status and recap queries; they read across tables and return API shapes. */
import type { components } from "../../../shared/api-contract";
import type { ToiletKind } from "../../domain/places";
import type { IssueCategory } from "../../domain/ticket";
import { json, type Row, type Sql, type Value } from "./sql";

type S = components["schemas"];

const minutes = (later: string, earlier: string) => `(julianday(${later}) - julianday(${earlier})) * 1440`;

const LIST_COLUMNS = `t.id, t.number, t.status, o.id AS toilet_id, o.building, o.floor, o.kind, o.label,
  t.description, t.issue_categories, t.escalation_reason, s.name AS staff_name, t.created_at, t.accepted_at, t.resolved_at, t.report_photo_id, t.task_suggestion`;
const LIST_FROM = `FROM tickets t JOIN toilets o ON o.id = t.toilet_id
  LEFT JOIN assignments a ON a.id = t.current_assignment_id LEFT JOIN staff s ON s.id = a.staff_id`;

function listItem(r: Row): S["TicketListItem"] {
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

export class ReadModels {
  constructor(private readonly sql: Sql) {}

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
    const total = await this.sql.first<{ n: number }>(`SELECT count(*) AS n ${LIST_FROM} ${filter}`, ...params);
    const rows = await this.sql.all<Row>(
      `SELECT ${LIST_COLUMNS} ${LIST_FROM} ${filter} ORDER BY t.created_at DESC, t.id LIMIT ? OFFSET ?`,
      ...params,
      f.per_page,
      (f.page - 1) * f.per_page,
    );
    return { items: rows.map(listItem), total: total?.n ?? 0, page: f.page, per_page: f.per_page } satisfies S["Page_TicketListItem"];
  }

  async ticketDetail(id: string): Promise<S["TicketDetail"] | null> {
    const row = await this.sql.first<Row>(
      `SELECT ${LIST_COLUMNS}, t.proof_photo_id, p.number AS parent_ticket_number, t.rejection_reason
         ${LIST_FROM} LEFT JOIN tickets p ON p.id = t.parent_ticket_id WHERE t.id = ?`,
      id,
    );
    if (!row) return null;
    const [assignments, events] = await Promise.all([
      this.sql.all<S["AssignmentInfo"]>(
        `SELECT a.id, a.staff_id, s.name AS staff_name, s.whatsapp AS staff_whatsapp, sup.name AS assigned_by, a.status,
           a.notified_at, a.deadline_at, a.accepted_at, a.closed_at
         FROM assignments a JOIN staff s ON s.id = a.staff_id LEFT JOIN supervisors sup ON sup.id = a.assigned_by
         WHERE a.ticket_id = ? ORDER BY a.created_at`,
        id,
      ),
      this.sql.all<Row>(
        `SELECT e.kind, e.actor_type, coalesce(s.name, sup.name) AS actor_name, e.status_after, e.data, e.created_at
         FROM ticket_events e
         LEFT JOIN staff s ON e.actor_type = 'staff' AND s.id = e.actor_id
         LEFT JOIN supervisors sup ON e.actor_type = 'supervisor' AND sup.id = e.actor_id
         WHERE e.ticket_id = ? ORDER BY e.id`,
        id,
      ),
    ]);
    return {
      ...listItem(row),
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
    return this.sql.first<Row>(
      `SELECT t.number, t.status, o.building, o.floor, o.kind, o.label, p.number AS parent_number, t.rejection_reason,
         t.created_at, t.accepted_at, t.resolved_at, t.description, t.task_suggestion, t.issue_categories, t.device_hash, t.report_photo_id
       FROM tickets t JOIN toilets o ON o.id = t.toilet_id LEFT JOIN tickets p ON p.id = t.parent_ticket_id WHERE t.number = ?`,
      number,
    );
  }

  async summary(todayStart: string, weekStart: string): Promise<S["DashboardSummary"]> {
    const [open, row] = await Promise.all([
      this.sql.all<S["StatusCount"]>(
        `SELECT status, count(*) AS count FROM tickets
         WHERE status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress') GROUP BY status`,
      ),
      this.sql.first<{ received: number; resolved: number; avg_response: number | null; avg_resolution: number | null }>(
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
      this.sql.first<Row>(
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
      this.sql.first<{ escalations: number; late: number }>(
        `SELECT count(*) FILTER (WHERE kind = 'escalated') AS escalations, count(*) FILTER (WHERE kind = 'assignment_expired') AS late
         FROM ticket_events WHERE created_at >= ?1 AND created_at < ?2`,
        from,
        to,
      ),
      // Rejected reports are not real problems, so they never count against a building or toilet.
      this.sql.all<S["NamedCount"]>(
        `SELECT o.building AS name, count(*) AS count FROM tickets t JOIN toilets o ON o.id = t.toilet_id
         WHERE t.created_at >= ?1 AND t.created_at < ?2 AND t.status <> 'rejected'
         GROUP BY o.building ORDER BY count DESC, o.building`,
        from,
        to,
      ),
      this.sql.all<S["CategoryCount"]>(
        `SELECT c.value AS category, count(*) AS count FROM tickets t, json_each(t.issue_categories) c
         WHERE t.created_at >= ?1 AND t.created_at < ?2 GROUP BY c.value ORDER BY count DESC, c.value`,
        from,
        to,
      ),
      this.sql.all<{ id: string; building: string; floor: number; kind: ToiletKind; label: string; reports: number; resolved: number }>(
        `SELECT o.id, o.building, o.floor, o.kind, o.label, count(*) AS reports, count(*) FILTER (WHERE t.status = 'resolved') AS resolved
         FROM tickets t JOIN toilets o ON o.id = t.toilet_id
         WHERE t.created_at >= ?1 AND t.created_at < ?2 AND t.status <> 'rejected'
         GROUP BY o.id ORDER BY reports DESC, o.building, o.floor, o.label`,
        from,
        to,
      ),
      this.sql.all<S["StaffRecapRow"]>(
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
      this.sql.all<{ day: string; n: number }>(
        `SELECT date(created_at, '+7 hours') AS day, count(*) AS n FROM tickets WHERE created_at >= ?1 AND created_at < ?2 GROUP BY day`,
        from,
        to,
      ),
      this.sql.all<{ day: string; n: number }>(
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
