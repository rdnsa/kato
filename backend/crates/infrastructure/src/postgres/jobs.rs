use async_trait::async_trait;
use kato_application::{
    AppResult,
    jobs::{Job, JobAttempt, ScheduledJob},
    ports::JobQueue,
};

use super::{PgStore, db_error};

/// A job leased to one worker for five minutes; a crashed worker's lease simply runs out.
#[derive(Debug)]
pub struct ClaimedJob {
    pub id: i64,
    /// `Err` when the payload no longer matches the `Job` enum (e.g. after a deploy removed a kind).
    pub job: Result<Job, String>,
    pub attempt: JobAttempt,
}

pub(super) async fn insert_job<'e>(executor: impl sqlx::PgExecutor<'e>, job: &ScheduledJob) -> AppResult<()> {
    let payload = serde_json::to_value(&job.job).map_err(anyhow::Error::from)?;
    sqlx::query(
        "INSERT INTO jobs (kind, payload, run_at, max_attempts, dedupe_key) VALUES ($1, $2, $3, $4, $5) \
         ON CONFLICT (dedupe_key) DO NOTHING",
    )
    .bind(job.job.kind())
    .bind(payload)
    .bind(job.run_at)
    .bind(job.max_attempts)
    .bind(&job.dedupe_key)
    .execute(executor)
    .await
    .map_err(db_error)?;
    Ok(())
}

#[async_trait]
impl JobQueue for PgStore {
    async fn enqueue(&self, job: ScheduledJob) -> AppResult<()> {
        insert_job(&self.pool, &job).await
    }
}

impl PgStore {
    pub async fn claim_job(&self) -> AppResult<Option<ClaimedJob>> {
        let row: Option<(i64, serde_json::Value, i32, i32)> = sqlx::query_as(
            "UPDATE jobs SET attempts = attempts + 1, locked_until = now() + interval '5 minutes' \
             WHERE id = ( \
                 SELECT id FROM jobs \
                 WHERE completed_at IS NULL AND failed_at IS NULL AND run_at <= now() \
                   AND (locked_until IS NULL OR locked_until < now()) \
                 ORDER BY run_at LIMIT 1 FOR UPDATE SKIP LOCKED) \
             RETURNING id, payload, attempts, max_attempts",
        )
        .fetch_optional(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(row.map(|(id, payload, number, max)| ClaimedJob {
            id,
            job: serde_json::from_value(payload).map_err(|e| e.to_string()),
            attempt: JobAttempt { number, max },
        }))
    }

    pub async fn complete_job(&self, id: i64) -> AppResult<()> {
        sqlx::query("UPDATE jobs SET completed_at = now(), locked_until = NULL, last_error = NULL WHERE id = $1")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(())
    }

    /// Reschedules with exponential backoff (5 s doubling, capped at 30 min) or gives up after the last attempt.
    pub async fn fail_job(&self, id: i64, attempt: JobAttempt, error: &str) -> AppResult<()> {
        let error: String = error.chars().take(2000).collect();
        if attempt.is_last() {
            sqlx::query("UPDATE jobs SET failed_at = now(), locked_until = NULL, last_error = $2 WHERE id = $1")
                .bind(id)
                .bind(error)
                .execute(&self.pool)
                .await
                .map_err(db_error)?;
        } else {
            let delay_secs = (5_i64 << attempt.number.clamp(0, 20)).min(30 * 60);
            sqlx::query(
                "UPDATE jobs SET run_at = now() + make_interval(secs => $2), locked_until = NULL, last_error = $3 \
                 WHERE id = $1",
            )
            .bind(id)
            .bind(delay_secs as f64)
            .bind(error)
            .execute(&self.pool)
            .await
            .map_err(db_error)?;
        }
        Ok(())
    }

    /// Keeps finished rows 45 days so monthly-report dedupe keys outlive the month that checks them.
    pub async fn prune_jobs(&self) -> AppResult<u64> {
        let done = sqlx::query("DELETE FROM jobs WHERE coalesce(completed_at, failed_at) < now() - interval '45 days'")
            .execute(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(done.rows_affected())
    }
}
