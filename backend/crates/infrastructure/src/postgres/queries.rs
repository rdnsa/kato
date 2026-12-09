//! Read side: dashboard lists, ticket detail, public status and recap aggregates.

use async_trait::async_trait;
use kato_application::{
    AppError, AppResult,
    queries::{
        AssignmentInfo, CategoryCount, DailyRow, DashboardSummary, EventInfo, NamedCount, Page, PublicTicketStatus,
        RecapData, RecapTotals, StaffRecapRow, StatusCount, TicketDetail, TicketFilter, TicketListItem, TicketQueries,
        ToiletRecapRow, ToiletSummary,
    },
};
use kato_domain::{
    AssignmentStatus, EscalationReason, IssueCategory, TicketId, TicketStatus, ToiletKind, location_label,
};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

use sqlx::AssertSqlSafe;

use super::{PgStore, corrupt, db_error, like_pattern};

fn status(value: &str) -> AppResult<TicketStatus> {
    TicketStatus::parse(value).ok_or_else(|| corrupt("ticket status", value))
}

fn location(building: &str, floor: i16, kind: &str, label: &str) -> AppResult<String> {
    let kind = ToiletKind::parse(kind).ok_or_else(|| corrupt("toilet kind", kind))?;
    Ok(location_label(building, floor, kind, label))
}

#[derive(sqlx::FromRow)]
struct ListRow {
    id: Uuid,
    number: String,
    status: String,
    toilet_id: Uuid,
    building: String,
    floor: i16,
    kind: String,
    label: String,
    description: String,
    issue_categories: Vec<String>,
    escalation_reason: Option<String>,
    staff_name: Option<String>,
    created_at: OffsetDateTime,
    accepted_at: Option<OffsetDateTime>,
    resolved_at: Option<OffsetDateTime>,
}

impl TryFrom<ListRow> for TicketListItem {
    type Error = AppError;

    fn try_from(r: ListRow) -> Result<Self, Self::Error> {
        Ok(TicketListItem {
            id: r.id.into(),
            number: r.number,
            status: status(&r.status)?,
            toilet: ToiletSummary {
                id: r.toilet_id.into(),
                building: r.building,
                floor: r.floor,
                kind: ToiletKind::parse(&r.kind).ok_or_else(|| corrupt("toilet kind", &r.kind))?,
                label: r.label,
            },
            description: r.description,
            issue_categories: r
                .issue_categories
                .iter()
                .filter_map(|c| IssueCategory::parse(c))
                .collect(),
            escalation_reason: r.escalation_reason.as_deref().and_then(EscalationReason::parse),
            staff_name: r.staff_name,
            created_at: r.created_at,
            accepted_at: r.accepted_at,
            resolved_at: r.resolved_at,
        })
    }
}

const LIST_COLUMNS: &str = "t.id, t.number, t.status, o.id AS toilet_id, o.building, o.floor, o.kind, o.label, \
    t.description, t.issue_categories, t.escalation_reason, s.name AS staff_name, t.created_at, t.accepted_at, \
    t.resolved_at";

const LIST_FROM: &str = "FROM tickets t \
    JOIN toilets o ON o.id = t.toilet_id \
    LEFT JOIN assignments a ON a.id = t.current_assignment_id \
    LEFT JOIN staff s ON s.id = a.staff_id";

const LIST_FILTER: &str = "WHERE ($1::text IS NULL OR t.status = $1) \
    AND ($2::text IS NULL OR o.building = $2) \
    AND ($3::uuid IS NULL OR t.toilet_id = $3) \
    AND ($4::timestamptz IS NULL OR t.created_at >= $4) \
    AND ($5::timestamptz IS NULL OR t.created_at < $5) \
    AND ($6::text IS NULL OR t.number ILIKE $6 OR t.description ILIKE $6)";

#[derive(sqlx::FromRow)]
struct DetailRow {
    #[sqlx(flatten)]
    item: ListRow,
    report_photo_id: Uuid,
    proof_photo_id: Option<Uuid>,
    parent_ticket_number: Option<String>,
    rejection_reason: Option<String>,
    task_suggestion: Option<String>,
}

#[derive(sqlx::FromRow)]
struct AssignmentInfoRow {
    id: Uuid,
    staff_id: Uuid,
    staff_name: String,
    staff_whatsapp: String,
    assigned_by: Option<String>,
    status: String,
    notified_at: Option<OffsetDateTime>,
    deadline_at: Option<OffsetDateTime>,
    accepted_at: Option<OffsetDateTime>,
    closed_at: Option<OffsetDateTime>,
}

#[derive(sqlx::FromRow)]
struct EventRow {
    kind: String,
    actor_type: String,
    actor_name: Option<String>,
    status_after: String,
    data: serde_json::Value,
    created_at: OffsetDateTime,
}

#[derive(sqlx::FromRow)]
struct PublicRow {
    number: String,
    status: String,
    building: String,
    floor: i16,
    kind: String,
    label: String,
    parent_number: Option<String>,
    rejection_reason: Option<String>,
    created_at: OffsetDateTime,
    accepted_at: Option<OffsetDateTime>,
    resolved_at: Option<OffsetDateTime>,
}

#[derive(sqlx::FromRow)]
struct TotalsRow {
    received: i64,
    rejected: i64,
    duplicate: i64,
    resolved: i64,
    still_open: i64,
    avg_response: Option<f64>,
    avg_resolution: Option<f64>,
}

#[derive(sqlx::FromRow)]
struct StaffRecapDbRow {
    staff_id: Uuid,
    name: String,
    assigned: i64,
    accepted: i64,
    completed: i64,
    expired: i64,
    declined: i64,
    avg_response: Option<f64>,
}

#[async_trait]
impl TicketQueries for PgStore {
    async fn list(&self, f: &TicketFilter) -> AppResult<Page<TicketListItem>> {
        let search = f
            .search
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(like_pattern);
        let building = f.building.as_deref().map(str::trim).filter(|s| !s.is_empty());
        let status = f.status.map(TicketStatus::as_str);
        let toilet = f.toilet_id.map(|t| t.0);
        let offset = i64::from(f.page.saturating_sub(1)) * i64::from(f.per_page);

        let count_sql = format!("SELECT count(*) {LIST_FROM} {LIST_FILTER}");
        let total: i64 = sqlx::query_scalar(AssertSqlSafe(count_sql))
            .bind(status)
            .bind(building)
            .bind(toilet)
            .bind(f.from)
            .bind(f.to)
            .bind(&search)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)?;

        let sql = format!(
            "SELECT {LIST_COLUMNS} {LIST_FROM} {LIST_FILTER} ORDER BY t.created_at DESC, t.id LIMIT $7 OFFSET $8"
        );
        let rows: Vec<ListRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(status)
            .bind(building)
            .bind(toilet)
            .bind(f.from)
            .bind(f.to)
            .bind(&search)
            .bind(i64::from(f.per_page))
            .bind(offset)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;

        Ok(Page {
            items: rows
                .into_iter()
                .map(TicketListItem::try_from)
                .collect::<AppResult<_>>()?,
            total,
            page: f.page,
            per_page: f.per_page,
        })
    }

    async fn detail(&self, id: TicketId) -> AppResult<Option<TicketDetail>> {
        let sql = format!(
            "SELECT {LIST_COLUMNS}, t.report_photo_id, t.proof_photo_id, p.number AS parent_ticket_number, \
             t.rejection_reason, t.task_suggestion {LIST_FROM} LEFT JOIN tickets p ON p.id = t.parent_ticket_id \
             WHERE t.id = $1"
        );
        let Some(row): Option<DetailRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(id.0)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?
        else {
            return Ok(None);
        };

        let assignments: Vec<AssignmentInfoRow> = sqlx::query_as(
            "SELECT a.id, a.staff_id, s.name AS staff_name, s.whatsapp AS staff_whatsapp, sup.name AS assigned_by, \
             a.status, a.notified_at, a.deadline_at, a.accepted_at, a.closed_at \
             FROM assignments a JOIN staff s ON s.id = a.staff_id LEFT JOIN supervisors sup ON sup.id = a.assigned_by \
             WHERE a.ticket_id = $1 ORDER BY a.created_at",
        )
        .bind(id.0)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        let events: Vec<EventRow> = sqlx::query_as(
            "SELECT e.kind, e.actor_type, coalesce(s.name, sup.name) AS actor_name, e.status_after, e.data, \
             e.created_at FROM ticket_events e \
             LEFT JOIN staff s ON e.actor_type = 'staff' AND s.id = e.actor_id \
             LEFT JOIN supervisors sup ON e.actor_type = 'supervisor' AND sup.id = e.actor_id \
             WHERE e.ticket_id = $1 ORDER BY e.id",
        )
        .bind(id.0)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        Ok(Some(TicketDetail {
            item: row.item.try_into()?,
            report_photo_id: row.report_photo_id.into(),
            proof_photo_id: row.proof_photo_id.map(Into::into),
            parent_ticket_number: row.parent_ticket_number,
            rejection_reason: row.rejection_reason,
            task_suggestion: row.task_suggestion,
            assignments: assignments
                .into_iter()
                .map(|a| {
                    Ok(AssignmentInfo {
                        id: a.id.into(),
                        staff_id: a.staff_id.into(),
                        staff_name: a.staff_name,
                        staff_whatsapp: a.staff_whatsapp,
                        assigned_by: a.assigned_by,
                        status: AssignmentStatus::parse(&a.status)
                            .ok_or_else(|| corrupt("assignment status", &a.status))?,
                        notified_at: a.notified_at,
                        deadline_at: a.deadline_at,
                        accepted_at: a.accepted_at,
                        closed_at: a.closed_at,
                    })
                })
                .collect::<AppResult<_>>()?,
            events: events
                .into_iter()
                .map(|e| {
                    Ok(EventInfo {
                        status_after: status(&e.status_after)?,
                        kind: e.kind,
                        actor_type: e.actor_type,
                        actor_name: e.actor_name,
                        data: e.data,
                        at: e.created_at,
                    })
                })
                .collect::<AppResult<_>>()?,
        }))
    }

    async fn public_status(&self, number: &str) -> AppResult<Option<PublicTicketStatus>> {
        let row: Option<PublicRow> = sqlx::query_as(
            "SELECT t.number, t.status, o.building, o.floor, o.kind, o.label, p.number AS parent_number, t.rejection_reason, \
             t.created_at, t.accepted_at, t.resolved_at \
             FROM tickets t JOIN toilets o ON o.id = t.toilet_id LEFT JOIN tickets p ON p.id = t.parent_ticket_id \
             WHERE t.number = $1",
        )
        .bind(number)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_error)?;
        row.map(|r| {
            Ok(PublicTicketStatus {
                status: status(&r.status)?,
                location: location(&r.building, r.floor, &r.kind, &r.label)?,
                number: r.number,
                parent_number: r.parent_number,
                rejection_reason: r.rejection_reason,
                created_at: r.created_at,
                accepted_at: r.accepted_at,
                resolved_at: r.resolved_at,
            })
        })
        .transpose()
    }

    async fn summary(&self, today_start: OffsetDateTime, week_start: OffsetDateTime) -> AppResult<DashboardSummary> {
        let open: Vec<(String, i64)> = sqlx::query_as(
            "SELECT status, count(*) FROM tickets \
             WHERE status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress') GROUP BY status",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        let (received_today, resolved_today, avg_response, avg_resolution): (i64, i64, Option<f64>, Option<f64>) =
            sqlx::query_as(
                "SELECT count(*) FILTER (WHERE created_at >= $1), \
                        count(*) FILTER (WHERE resolved_at >= $1), \
                        (avg(extract(epoch FROM accepted_at - created_at) / 60) FILTER (WHERE accepted_at >= $2))::float8, \
                        (avg(extract(epoch FROM resolved_at - created_at) / 60) FILTER (WHERE resolved_at >= $2))::float8 \
                 FROM tickets WHERE created_at >= $2 OR accepted_at >= $2 OR resolved_at >= $2",
            )
            .bind(today_start)
            .bind(week_start)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)?;

        Ok(DashboardSummary {
            open: open
                .into_iter()
                .map(|(s, count)| {
                    Ok(StatusCount {
                        status: status(&s)?,
                        count,
                    })
                })
                .collect::<AppResult<_>>()?,
            received_today,
            resolved_today,
            avg_response_minutes_7d: avg_response,
            avg_resolution_minutes_7d: avg_resolution,
        })
    }

    async fn recap(&self, from: OffsetDateTime, to: OffsetDateTime) -> AppResult<RecapData> {
        // Ticket figures follow the cohort reported in [from, to); escalations and late responses count events in range.
        let t: TotalsRow = sqlx::query_as(
            "SELECT count(*) AS received, \
                    count(*) FILTER (WHERE status = 'rejected') AS rejected, \
                    count(*) FILTER (WHERE status = 'duplicate') AS duplicate, \
                    count(*) FILTER (WHERE status = 'resolved') AS resolved, \
                    count(*) FILTER (WHERE status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress')) AS still_open, \
                    (avg(extract(epoch FROM accepted_at - created_at) / 60))::float8 AS avg_response, \
                    (avg(extract(epoch FROM resolved_at - created_at) / 60))::float8 AS avg_resolution \
             FROM tickets WHERE created_at >= $1 AND created_at < $2",
        )
        .bind(from)
        .bind(to)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)?;

        let (escalations, late_responses): (i64, i64) = sqlx::query_as(
            "SELECT count(*) FILTER (WHERE kind = 'escalated'), count(*) FILTER (WHERE kind = 'assignment_expired') \
             FROM ticket_events WHERE created_at >= $1 AND created_at < $2",
        )
        .bind(from)
        .bind(to)
        .fetch_one(&self.pool)
        .await
        .map_err(db_error)?;

        // Rejected reports are not real problems, so they never count against a building or toilet.
        let by_building: Vec<(String, i64)> = sqlx::query_as(
            "SELECT o.building, count(*) AS n FROM tickets t JOIN toilets o ON o.id = t.toilet_id \
             WHERE t.created_at >= $1 AND t.created_at < $2 AND t.status <> 'rejected' \
             GROUP BY o.building ORDER BY n DESC, o.building",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        let by_category: Vec<(String, i64)> = sqlx::query_as(
            "SELECT c, count(*) AS n FROM tickets t, unnest(t.issue_categories) AS c \
             WHERE t.created_at >= $1 AND t.created_at < $2 GROUP BY c ORDER BY n DESC, c",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        let by_toilet: Vec<(Uuid, String, i16, String, String, i64, i64)> = sqlx::query_as(
            "SELECT o.id, o.building, o.floor, o.kind, o.label, count(*) AS n, count(*) FILTER (WHERE t.status = 'resolved') \
             FROM tickets t JOIN toilets o ON o.id = t.toilet_id \
             WHERE t.created_at >= $1 AND t.created_at < $2 AND t.status <> 'rejected' \
             GROUP BY o.id ORDER BY n DESC, o.building, o.floor, o.label",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        let by_staff: Vec<StaffRecapDbRow> = sqlx::query_as(
            "SELECT s.id AS staff_id, s.name, count(*) AS assigned, \
                    count(*) FILTER (WHERE a.accepted_at IS NOT NULL) AS accepted, \
                    count(*) FILTER (WHERE a.status = 'completed') AS completed, \
                    count(*) FILTER (WHERE a.status = 'expired') AS expired, \
                    count(*) FILTER (WHERE a.status = 'declined') AS declined, \
                    (avg(extract(epoch FROM a.accepted_at - a.notified_at) / 60))::float8 AS avg_response \
             FROM assignments a JOIN staff s ON s.id = a.staff_id \
             WHERE a.created_at >= $1 AND a.created_at < $2 GROUP BY s.id, s.name ORDER BY s.name",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        let daily: Vec<(Date, i64, i64)> = sqlx::query_as(
            "WITH days AS ( \
                 SELECT generate_series(($1 AT TIME ZONE 'Asia/Jakarta')::date, \
                                        (($2 - interval '1 microsecond') AT TIME ZONE 'Asia/Jakarta')::date, \
                                        interval '1 day')::date AS day), \
             received AS ( \
                 SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS day, count(*) AS n FROM tickets \
                 WHERE created_at >= $1 AND created_at < $2 GROUP BY 1), \
             resolved AS ( \
                 SELECT (resolved_at AT TIME ZONE 'Asia/Jakarta')::date AS day, count(*) AS n FROM tickets \
                 WHERE resolved_at >= $1 AND resolved_at < $2 GROUP BY 1) \
             SELECT days.day, coalesce(received.n, 0), coalesce(resolved.n, 0) \
             FROM days LEFT JOIN received USING (day) LEFT JOIN resolved USING (day) ORDER BY days.day",
        )
        .bind(from)
        .bind(to)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;

        Ok(RecapData {
            totals: RecapTotals {
                received: t.received,
                rejected: t.rejected,
                duplicate: t.duplicate,
                resolved: t.resolved,
                still_open: t.still_open,
                escalations,
                late_responses,
            },
            avg_response_minutes: t.avg_response,
            avg_resolution_minutes: t.avg_resolution,
            by_building: by_building
                .into_iter()
                .map(|(name, count)| NamedCount { name, count })
                .collect(),
            by_category: by_category
                .into_iter()
                .filter_map(|(c, count)| IssueCategory::parse(&c).map(|category| CategoryCount { category, count }))
                .collect(),
            by_toilet: by_toilet
                .into_iter()
                .map(|(id, building, floor, kind, label, reports, resolved)| {
                    Ok(ToiletRecapRow {
                        toilet_id: id.into(),
                        location: location(&building, floor, &kind, &label)?,
                        reports,
                        resolved,
                        flagged: false,
                    })
                })
                .collect::<AppResult<_>>()?,
            by_staff: by_staff
                .into_iter()
                .map(|r| StaffRecapRow {
                    staff_id: r.staff_id.into(),
                    name: r.name,
                    assigned: r.assigned,
                    accepted: r.accepted,
                    completed: r.completed,
                    expired: r.expired,
                    declined: r.declined,
                    avg_response_minutes: r.avg_response,
                })
                .collect(),
            daily: daily
                .into_iter()
                .map(|(date, received, resolved)| DailyRow {
                    date,
                    received,
                    resolved,
                })
                .collect(),
        })
    }
}
