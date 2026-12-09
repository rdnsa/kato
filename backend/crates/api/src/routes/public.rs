//! Routes without login: the reporter's QR form and status page, and the staff task link.

use axum::{
    Json,
    extract::{Multipart, Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header::CACHE_CONTROL},
    response::{IntoResponse, Response},
};
use kato_application::{
    queries::PublicTicketStatus,
    report::{PublicToilet, ReportReceipt, SubmitReport},
    task::TaskView,
};
use utoipa::ToSchema;
use uuid::Uuid;

use super::{UploadForm, jpeg};
use crate::{
    error::{ApiError, ApiResult, ErrorEnvelope},
    state::AppState,
};

/// Multipart body of a new report (documentation only).
#[derive(ToSchema)]
#[allow(dead_code)]
pub struct ReportForm {
    /// What is wrong, at least the configured minimum length.
    description: String,
    /// Random id the browser keeps in local storage; never stored raw.
    device_id: String,
    /// UUID generated per submission; resending it returns the same ticket.
    client_request_id: Uuid,
    /// Camera photo (JPEG, PNG or WebP).
    #[schema(value_type = String, format = Binary)]
    photo: Vec<u8>,
}

/// Multipart body of a completion proof (documentation only).
#[derive(ToSchema)]
#[allow(dead_code)]
pub struct ProofForm {
    /// Photo of the cleaned toilet, taken with the camera.
    #[schema(value_type = String, format = Binary)]
    photo: Vec<u8>,
}

/// Toilet details for the report form opened from a QR code.
#[utoipa::path(
    get, path = "/api/v1/toilets/{qr_token}", tag = "Pelapor",
    params(("qr_token" = String, Path, description = "Token printed in the toilet's QR code")),
    responses((status = 200, body = PublicToilet), (status = 404, body = ErrorEnvelope))
)]
pub async fn toilet(State(state): State<AppState>, Path(qr_token): Path<String>) -> ApiResult<Response> {
    let toilet = state.app.toilet_for_qr(&qr_token).await?;
    Ok((
        [(CACHE_CONTROL, HeaderValue::from_static("public, max-age=60"))],
        Json(toilet),
    )
        .into_response())
}

/// Submit a report (FR-01..FR-03). Validation by AI happens in the background.
#[utoipa::path(
    post, path = "/api/v1/toilets/{qr_token}/reports", tag = "Pelapor",
    params(("qr_token" = String, Path)),
    request_body(content = ReportForm, content_type = "multipart/form-data"),
    responses(
        (status = 201, body = ReportReceipt),
        (status = 422, body = ErrorEnvelope, description = "Invalid description or photo"),
        (status = 429, body = ErrorEnvelope, description = "Too many reports from this device or network"),
    )
)]
pub async fn submit_report(
    State(state): State<AppState>,
    Path(qr_token): Path<String>,
    headers: HeaderMap,
    multipart: Multipart,
) -> ApiResult<(StatusCode, Json<ReportReceipt>)> {
    let mut form = UploadForm::read(multipart).await?;
    let client_request_id = Uuid::parse_str(form.text("client_request_id").trim())
        .map_err(|_| ApiError::invalid("client_request_id", "format tidak valid"))?;
    let receipt = state
        .app
        .submit_report(SubmitReport {
            qr_token,
            description: form.text("description"),
            photo: form.require_photo()?,
            device_id: form.text("device_id"),
            client_request_id,
            client_ip: state.client_ip(&headers),
        })
        .await?;
    Ok((StatusCode::CREATED, Json(receipt)))
}

/// Public status of a ticket by its number (FR-10).
#[utoipa::path(
    get, path = "/api/v1/reports/{number}", tag = "Pelapor",
    params(("number" = String, Path, example = "KTO-000123")),
    responses((status = 200, body = PublicTicketStatus), (status = 404, body = ErrorEnvelope))
)]
pub async fn report_status(
    State(state): State<AppState>,
    Path(number): Path<String>,
) -> ApiResult<Json<PublicTicketStatus>> {
    Ok(Json(state.app.public_ticket_status(&number).await?))
}

/// The task page a staff member opens from WhatsApp.
#[utoipa::path(
    get, path = "/api/v1/tasks/{token}", tag = "Petugas",
    params(("token" = String, Path, description = "Signed link token from the WhatsApp message")),
    responses(
        (status = 200, body = TaskView),
        (status = 404, body = ErrorEnvelope),
        (status = 410, body = ErrorEnvelope, description = "Task was reassigned or expired"),
    )
)]
pub async fn task(State(state): State<AppState>, Path(token): Path<String>) -> ApiResult<Json<TaskView>> {
    Ok(Json(state.app.task_view(&token).await?))
}

/// Accept the task from the web page, the fallback for the WhatsApp poll.
#[utoipa::path(
    post, path = "/api/v1/tasks/{token}/accept", tag = "Petugas",
    params(("token" = String, Path)),
    responses((status = 200, body = TaskView), (status = 409, body = ErrorEnvelope), (status = 410, body = ErrorEnvelope))
)]
pub async fn accept_task(State(state): State<AppState>, Path(token): Path<String>) -> ApiResult<Json<TaskView>> {
    Ok(Json(state.app.accept_task(&token).await?))
}

/// Upload the completion photo; resolves the ticket (FR-09, BR-21).
#[utoipa::path(
    post, path = "/api/v1/tasks/{token}/proof", tag = "Petugas",
    params(("token" = String, Path)),
    request_body(content = ProofForm, content_type = "multipart/form-data"),
    responses((status = 200, body = TaskView), (status = 422, body = ErrorEnvelope), (status = 410, body = ErrorEnvelope))
)]
pub async fn complete_task(
    State(state): State<AppState>,
    Path(token): Path<String>,
    multipart: Multipart,
) -> ApiResult<Json<TaskView>> {
    let photo = UploadForm::read(multipart).await?.require_photo()?;
    Ok(Json(state.app.complete_task(&token, photo).await?))
}

/// The reporter's photo, so staff can see the problem.
#[utoipa::path(
    get, path = "/api/v1/tasks/{token}/photo", tag = "Petugas",
    params(("token" = String, Path)),
    responses((status = 200, content_type = "image/jpeg", body = Vec<u8>), (status = 410, body = ErrorEnvelope))
)]
pub async fn task_photo(State(state): State<AppState>, Path(token): Path<String>) -> ApiResult<Response> {
    Ok(jpeg(state.app.task_report_photo(&token).await?))
}
