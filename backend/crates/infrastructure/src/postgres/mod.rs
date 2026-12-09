//! PostgreSQL adapter. One `PgStore` implements every persistence port; queries are plain SQL
//! with runtime binding and are covered by the integration tests.

mod directory;
mod jobs;
mod queries;
mod tickets;

use kato_application::AppError;
use kato_domain::ValidationError;
use sqlx::{PgPool, postgres::PgPoolOptions};

pub use jobs::ClaimedJob;

#[derive(Clone)]
pub struct PgStore {
    pool: PgPool,
}

impl PgStore {
    pub async fn connect(url: &str, max_connections: u32) -> anyhow::Result<Self> {
        let pool = PgPoolOptions::new()
            .max_connections(max_connections)
            .acquire_timeout(std::time::Duration::from_secs(5))
            .connect(url)
            .await?;
        Ok(Self { pool })
    }

    pub async fn migrate(&self) -> anyhow::Result<()> {
        sqlx::migrate!("../../migrations").run(&self.pool).await?;
        Ok(())
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    pub async fn ping(&self) -> anyhow::Result<()> {
        sqlx::query("SELECT 1").execute(&self.pool).await?;
        Ok(())
    }
}

fn db_error(error: sqlx::Error) -> AppError {
    AppError::Internal(error.into())
}

fn is_unique_violation(error: &sqlx::Error) -> bool {
    matches!(error, sqlx::Error::Database(db) if db.code().as_deref() == Some("23505"))
}

/// Maps a unique-constraint violation to a field error, everything else to an internal error.
fn unique_as_validation(error: sqlx::Error, field: &'static str, message: &str) -> AppError {
    if is_unique_violation(&error) {
        ValidationError::new(field, message).into()
    } else {
        db_error(error)
    }
}

fn corrupt(what: &str, value: &str) -> AppError {
    AppError::Internal(anyhow::anyhow!("unexpected {what} in database: {value}"))
}

/// Escapes `%`, `_` and `\` so user text is matched literally inside ILIKE patterns.
fn like_pattern(text: &str) -> String {
    let escaped = text.replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_");
    format!("%{escaped}%")
}
