use axum::{extract::State, http::StatusCode};
use tracing::warn;

use crate::state::AppState;

/// Liveness: the process is up.
#[utoipa::path(get, path = "/api/health", tag = "Sistem", responses((status = 200, body = String)))]
pub async fn health() -> &'static str {
    "ok"
}

/// Readiness: Postgres and Redis answer.
#[utoipa::path(
    get, path = "/api/ready", tag = "Sistem",
    responses((status = 200, body = String), (status = 503, body = String))
)]
pub async fn ready(State(state): State<AppState>) -> (StatusCode, &'static str) {
    let (db, redis) = tokio::join!(state.db.ping(), state.redis.ping());
    match (db, redis) {
        (Ok(()), Ok(())) => (StatusCode::OK, "ready"),
        (db, redis) => {
            warn!(db = ?db.err(), redis = ?redis.err(), "readiness check failed");
            (StatusCode::SERVICE_UNAVAILABLE, "not ready")
        }
    }
}
