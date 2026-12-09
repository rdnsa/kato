use async_trait::async_trait;
use kato_application::{
    AppError, AppResult,
    ports::{PhotoRecord, PhotoRepository, TicketCommit, TicketRepository},
};
use kato_domain::{
    Actor, Assignment, AssignmentId, AssignmentStatus, EscalationReason, IssueCategory, PhotoId, StaffId, Ticket,
    TicketId, TicketStatus, ToiletId,
};
use sqlx::{Postgres, Transaction};
use time::OffsetDateTime;
use uuid::Uuid;

use sqlx::AssertSqlSafe;

use super::{PgStore, corrupt, db_error, is_unique_violation};

const TICKET_COLUMNS: &str = "id, number, toilet_id, description, report_photo_id, status, parent_ticket_id, \
    rejection_reason, escalation_reason, issue_categories, task_suggestion, validated_at, current_assignment_id, \
    proof_photo_id, device_hash, client_request_id, created_at, accepted_at, resolved_at, version";

const ASSIGNMENT_COLUMNS: &str =
    "id, ticket_id, staff_id, assigned_by, status, notified_at, deadline_at, accepted_at, closed_at, created_at";

#[derive(sqlx::FromRow)]
struct TicketRow {
    id: Uuid,
    number: String,
    toilet_id: Uuid,
    description: String,
    report_photo_id: Uuid,
    status: String,
    parent_ticket_id: Option<Uuid>,
    rejection_reason: Option<String>,
    escalation_reason: Option<String>,
    issue_categories: Vec<String>,
    task_suggestion: Option<String>,
    validated_at: Option<OffsetDateTime>,
    current_assignment_id: Option<Uuid>,
    proof_photo_id: Option<Uuid>,
    device_hash: String,
    client_request_id: Uuid,
    created_at: OffsetDateTime,
    accepted_at: Option<OffsetDateTime>,
    resolved_at: Option<OffsetDateTime>,
    version: i32,
}

impl TryFrom<TicketRow> for Ticket {
    type Error = AppError;

    fn try_from(r: TicketRow) -> Result<Self, Self::Error> {
        Ok(Ticket {
            id: r.id.into(),
            number: r.number,
            toilet_id: r.toilet_id.into(),
            description: r.description,
            report_photo_id: r.report_photo_id.into(),
            status: TicketStatus::parse(&r.status).ok_or_else(|| corrupt("ticket status", &r.status))?,
            parent_ticket_id: r.parent_ticket_id.map(Into::into),
            rejection_reason: r.rejection_reason,
            escalation_reason: r
                .escalation_reason
                .map(|v| EscalationReason::parse(&v).ok_or_else(|| corrupt("escalation reason", &v)))
                .transpose()?,
            issue_categories: r
                .issue_categories
                .iter()
                .filter_map(|c| IssueCategory::parse(c))
                .collect(),
            task_suggestion: r.task_suggestion,
            validated_at: r.validated_at,
            current_assignment_id: r.current_assignment_id.map(Into::into),
            proof_photo_id: r.proof_photo_id.map(Into::into),
            device_hash: r.device_hash,
            client_request_id: r.client_request_id,
            created_at: r.created_at,
            accepted_at: r.accepted_at,
            resolved_at: r.resolved_at,
            version: r.version,
        })
    }
}

#[derive(sqlx::FromRow)]
pub(super) struct AssignmentRow {
    id: Uuid,
    ticket_id: Uuid,
    staff_id: Uuid,
    assigned_by: Option<Uuid>,
    status: String,
    notified_at: Option<OffsetDateTime>,
    deadline_at: Option<OffsetDateTime>,
    accepted_at: Option<OffsetDateTime>,
    closed_at: Option<OffsetDateTime>,
    created_at: OffsetDateTime,
}

impl TryFrom<AssignmentRow> for Assignment {
    type Error = AppError;

    fn try_from(r: AssignmentRow) -> Result<Self, Self::Error> {
        Ok(Assignment {
            id: r.id.into(),
            ticket_id: r.ticket_id.into(),
            staff_id: r.staff_id.into(),
            assigned_by: r.assigned_by.map(Into::into),
            status: AssignmentStatus::parse(&r.status).ok_or_else(|| corrupt("assignment status", &r.status))?,
            notified_at: r.notified_at,
            deadline_at: r.deadline_at,
            accepted_at: r.accepted_at,
            closed_at: r.closed_at,
            created_at: r.created_at,
        })
    }
}

#[derive(sqlx::FromRow)]
struct PhotoRow {
    id: Uuid,
    storage_key: String,
    sha256: String,
    width: i32,
    height: i32,
    size_bytes: i32,
    created_at: OffsetDateTime,
}

impl From<PhotoRow> for PhotoRecord {
    fn from(r: PhotoRow) -> Self {
        PhotoRecord {
            id: r.id.into(),
            storage_key: r.storage_key,
            sha256: r.sha256,
            width: r.width.unsigned_abs(),
            height: r.height.unsigned_abs(),
            size_bytes: r.size_bytes.unsigned_abs(),
            created_at: r.created_at,
        }
    }
}

#[async_trait]
impl TicketRepository for PgStore {
    async fn next_number(&self) -> AppResult<String> {
        sqlx::query_scalar("SELECT 'KTO-' || lpad(nextval('ticket_number_seq')::text, 6, '0')")
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)
    }

    async fn find(&self, id: TicketId) -> AppResult<Option<Ticket>> {
        let sql = format!("SELECT {TICKET_COLUMNS} FROM tickets WHERE id = $1");
        let row: Option<TicketRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(id.0)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Ticket::try_from).transpose()
    }

    async fn find_by_number(&self, number: &str) -> AppResult<Option<Ticket>> {
        let sql = format!("SELECT {TICKET_COLUMNS} FROM tickets WHERE number = $1");
        let row: Option<TicketRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(number)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Ticket::try_from).transpose()
    }

    async fn find_by_client_request(&self, client_request_id: Uuid) -> AppResult<Option<Ticket>> {
        let sql = format!("SELECT {TICKET_COLUMNS} FROM tickets WHERE client_request_id = $1");
        let row: Option<TicketRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(client_request_id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Ticket::try_from).transpose()
    }

    async fn active_at_toilet(
        &self,
        toilet: ToiletId,
        exclude: TicketId,
        before: OffsetDateTime,
    ) -> AppResult<Vec<Ticket>> {
        let sql = format!(
            "SELECT {TICKET_COLUMNS} FROM tickets \
             WHERE toilet_id = $1 AND id <> $2 AND created_at <= $3 \
               AND status IN ('validating', 'awaiting_acceptance', 'escalated', 'in_progress') \
             ORDER BY created_at DESC LIMIT 20"
        );
        let rows: Vec<TicketRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(toilet.0)
            .bind(exclude.0)
            .bind(before)
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        rows.into_iter().map(Ticket::try_from).collect()
    }

    async fn find_assignment(&self, id: AssignmentId) -> AppResult<Option<Assignment>> {
        let sql = format!("SELECT {ASSIGNMENT_COLUMNS} FROM assignments WHERE id = $1");
        let row: Option<AssignmentRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(id.0)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Assignment::try_from).transpose()
    }

    async fn open_assignment_counts(&self, staff: &[StaffId]) -> AppResult<Vec<(StaffId, i64)>> {
        let ids: Vec<Uuid> = staff.iter().map(|s| s.0).collect();
        let rows: Vec<(Uuid, i64)> = sqlx::query_as(
            "SELECT staff_id, count(*) FROM assignments \
             WHERE staff_id = ANY($1) AND status IN ('pending', 'notified', 'accepted') GROUP BY staff_id",
        )
        .bind(&ids)
        .fetch_all(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(rows.into_iter().map(|(id, n)| (id.into(), n)).collect())
    }

    async fn commit(&self, commit: TicketCommit) -> AppResult<()> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        let result = write_commit(&mut tx, &commit).await;
        match result {
            Ok(()) => tx.commit().await.map_err(|e| {
                if is_unique_violation(&e) {
                    AppError::Conflict
                } else {
                    db_error(e)
                }
            }),
            Err(error) => {
                tx.rollback().await.ok();
                Err(error)
            }
        }
    }
}

async fn write_commit(tx: &mut Transaction<'_, Postgres>, commit: &TicketCommit) -> AppResult<()> {
    let conflict_or_db = |e: sqlx::Error| {
        if is_unique_violation(&e) {
            AppError::Conflict
        } else {
            db_error(e)
        }
    };

    for photo in &commit.photos {
        sqlx::query(
            "INSERT INTO photos (id, storage_key, sha256, width, height, size_bytes, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(photo.id.0)
        .bind(&photo.storage_key)
        .bind(&photo.sha256)
        .bind(i32::try_from(photo.width).unwrap_or(i32::MAX))
        .bind(i32::try_from(photo.height).unwrap_or(i32::MAX))
        .bind(i32::try_from(photo.size_bytes).unwrap_or(i32::MAX))
        .bind(photo.created_at)
        .execute(&mut **tx)
        .await
        .map_err(db_error)?;
    }

    let t = &commit.ticket;
    let categories: Vec<&str> = t.issue_categories.iter().map(|c| c.as_str()).collect();
    if commit.is_new {
        sqlx::query(
            "INSERT INTO tickets (id, number, toilet_id, description, report_photo_id, status, device_hash, \
             client_request_id, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        )
        .bind(t.id.0)
        .bind(&t.number)
        .bind(t.toilet_id.0)
        .bind(&t.description)
        .bind(t.report_photo_id.0)
        .bind(t.status.as_str())
        .bind(&t.device_hash)
        .bind(t.client_request_id)
        .bind(t.created_at)
        .execute(&mut **tx)
        .await
        .map_err(conflict_or_db)?;
    } else {
        let updated = sqlx::query(
            "UPDATE tickets SET status = $3, parent_ticket_id = $4, rejection_reason = $5, escalation_reason = $6, \
             issue_categories = $7, task_suggestion = $8, validated_at = $9, current_assignment_id = $10, \
             proof_photo_id = $11, accepted_at = $12, resolved_at = $13, version = version + 1, updated_at = now() \
             WHERE id = $1 AND version = $2",
        )
        .bind(t.id.0)
        .bind(t.version)
        .bind(t.status.as_str())
        .bind(t.parent_ticket_id.map(|id| id.0))
        .bind(&t.rejection_reason)
        .bind(t.escalation_reason.map(|r| r.as_str()))
        .bind(&categories)
        .bind(&t.task_suggestion)
        .bind(t.validated_at)
        .bind(t.current_assignment_id.map(|id| id.0))
        .bind(t.proof_photo_id.map(|id| id.0))
        .bind(t.accepted_at)
        .bind(t.resolved_at)
        .execute(&mut **tx)
        .await
        .map_err(db_error)?;
        if updated.rows_affected() == 0 {
            return Err(AppError::Conflict);
        }
    }

    // Order matters: a superseded assignment must be closed before its replacement is inserted.
    for a in &commit.assignments {
        sqlx::query(
            "INSERT INTO assignments (id, ticket_id, staff_id, assigned_by, status, notified_at, deadline_at, \
             accepted_at, closed_at, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
             ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, notified_at = EXCLUDED.notified_at, \
             deadline_at = EXCLUDED.deadline_at, accepted_at = EXCLUDED.accepted_at, closed_at = EXCLUDED.closed_at",
        )
        .bind(a.id.0)
        .bind(a.ticket_id.0)
        .bind(a.staff_id.0)
        .bind(a.assigned_by.map(|id| id.0))
        .bind(a.status.as_str())
        .bind(a.notified_at)
        .bind(a.deadline_at)
        .bind(a.accepted_at)
        .bind(a.closed_at)
        .bind(a.created_at)
        .execute(&mut **tx)
        .await
        .map_err(conflict_or_db)?;
    }

    for event in &commit.events {
        let (actor_type, actor_id) = match event.actor {
            Actor::Reporter => ("reporter", None),
            Actor::System => ("system", None),
            Actor::Staff(id) => ("staff", Some(id.0)),
            Actor::Supervisor(id) => ("supervisor", Some(id.0)),
        };
        let data = serde_json::to_value(&event.kind).map_err(anyhow::Error::from)?;
        sqlx::query(
            "INSERT INTO ticket_events (ticket_id, kind, actor_type, actor_id, status_after, data, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7)",
        )
        .bind(event.ticket_id.0)
        .bind(event.kind.name())
        .bind(actor_type)
        .bind(actor_id)
        .bind(event.status_after.as_str())
        .bind(data)
        .bind(event.at)
        .execute(&mut **tx)
        .await
        .map_err(db_error)?;
    }

    for job in &commit.jobs {
        super::jobs::insert_job(&mut **tx, job).await?;
    }
    Ok(())
}

#[async_trait]
impl PhotoRepository for PgStore {
    async fn find(&self, id: PhotoId) -> AppResult<Option<PhotoRecord>> {
        let row: Option<PhotoRow> = sqlx::query_as(
            "SELECT id, storage_key, sha256, width, height, size_bytes, created_at FROM photos WHERE id = $1",
        )
        .bind(id.0)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(row.map(Into::into))
    }

    async fn sha256_exists(&self, sha256: &str) -> AppResult<bool> {
        sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM photos WHERE sha256 = $1)")
            .bind(sha256)
            .fetch_one(&self.pool)
            .await
            .map_err(db_error)
    }
}
