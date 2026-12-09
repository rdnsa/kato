use axum::{
    body::Bytes,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use kato_infrastructure::openwa::parse_poll_vote;
use tracing::warn;

use crate::state::AppState;

/// OpenWA event delivery. Only `poll.vote` is acted on; everything else is acknowledged and ignored.
#[utoipa::path(
    post, path = "/api/v1/webhooks/openwa", tag = "Integrasi",
    params(("X-OpenWA-Signature" = String, Header, description = "`sha256=<hex HMAC of the raw body>`")),
    request_body(content = serde_json::Value, description = "OpenWA webhook envelope"),
    responses(
        (status = 204, description = "Processed or ignored"),
        (status = 401, description = "Bad signature"),
        (status = 503, description = "Temporary failure; OpenWA retries the delivery"),
    )
)]
pub async fn openwa(State(state): State<AppState>, headers: HeaderMap, body: Bytes) -> StatusCode {
    let signature = headers.get("x-openwa-signature").and_then(|v| v.to_str().ok());
    if !state.whatsapp.verify_signature(&body, signature) {
        warn!("rejected OpenWA webhook with a bad signature");
        return StatusCode::UNAUTHORIZED;
    }
    let Some(vote) = parse_poll_vote(&body) else {
        return StatusCode::NO_CONTENT;
    };
    match state.app.handle_poll_vote(vote).await {
        Ok(()) => StatusCode::NO_CONTENT,
        Err(error) => {
            warn!(%error, "handling a poll vote failed");
            StatusCode::SERVICE_UNAVAILABLE
        }
    }
}
