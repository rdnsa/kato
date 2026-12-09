//! Maps application errors to HTTP. Bodies are `{"error": {"code", "message", "field"?}}` with
//! Indonesian messages safe to show to users; internal details only go to the log.

use axum::{
    Json,
    http::{HeaderValue, StatusCode, header::RETRY_AFTER},
    response::{IntoResponse, Response},
};
use kato_application::AppError;
use kato_domain::{DomainError, ValidationError};
use serde::Serialize;
use tracing::{error, warn};
use utoipa::ToSchema;

pub type ApiResult<T> = Result<T, ApiError>;

#[derive(Debug)]
pub struct ApiError(pub AppError);

impl<E: Into<AppError>> From<E> for ApiError {
    fn from(error: E) -> Self {
        Self(error.into())
    }
}

impl ApiError {
    pub fn invalid(field: &'static str, message: &str) -> Self {
        Self(ValidationError::new(field, message).into())
    }
}

#[derive(Serialize, ToSchema)]
pub struct ErrorEnvelope {
    pub error: ErrorBody,
}

#[derive(Serialize, ToSchema)]
pub struct ErrorBody {
    /// Stable machine-readable code: `not_found`, `gone`, `validation`, `conflict`, `unauthorized`,
    /// `rate_limited`, `unavailable` or `internal`.
    pub code: &'static str,
    pub message: String,
    /// Offending input field for `validation` errors.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub field: Option<&'static str>,
}

fn resource_label(resource: &str) -> &str {
    match resource {
        "ticket" => "Tiket",
        "toilet" => "Toilet",
        "task" => "Tugas",
        "photo" => "Foto",
        "area" => "Area",
        "staff" => "Petugas",
        "registration" => "Pendaftaran supervisor",
        other => other,
    }
}

fn rule_message(error: &DomainError) -> &'static str {
    match error {
        DomainError::InvalidTransition { .. } => "Status tiket sudah berubah. Muat ulang halaman lalu coba lagi.",
        DomainError::AssignmentNotCurrent => "Tugas ini sudah dialihkan ke petugas lain.",
        DomainError::AssignmentClosed => "Tugas ini sudah ditutup.",
        DomainError::DeadlinePassed => "Batas waktu respons sudah lewat. Tugas sedang dialihkan.",
        DomainError::DeadlineNotReached => "Batas waktu respons belum tercapai.",
        DomainError::Validation(_) => "Data tidak valid.",
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, code, message, field) = match &self.0 {
            AppError::NotFound(what) => (
                StatusCode::NOT_FOUND,
                "not_found",
                format!("{} tidak ditemukan.", resource_label(what)),
                None,
            ),
            AppError::Gone(why) => (StatusCode::GONE, "gone", capitalize(why), None),
            AppError::Validation(v) | AppError::Rule(DomainError::Validation(v)) => (
                StatusCode::UNPROCESSABLE_ENTITY,
                "validation",
                capitalize(&v.message),
                Some(v.field),
            ),
            AppError::Rule(rule) => (StatusCode::CONFLICT, "conflict", rule_message(rule).to_owned(), None),
            AppError::Conflict => (
                StatusCode::CONFLICT,
                "conflict",
                "Data sedang diubah bersamaan. Coba lagi.".to_owned(),
                None,
            ),
            AppError::Unauthorized => (
                StatusCode::UNAUTHORIZED,
                "unauthorized",
                "Sesi berakhir. Silakan masuk kembali.".to_owned(),
                None,
            ),
            AppError::RateLimited { retry_after_secs } => (
                StatusCode::TOO_MANY_REQUESTS,
                "rate_limited",
                format!(
                    "Terlalu banyak percobaan. Coba lagi dalam {} menit.",
                    retry_after_secs.div_ceil(60).max(1)
                ),
                None,
            ),
            AppError::Unavailable { service, detail } => {
                warn!(service, detail, "dependency unavailable");
                (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "unavailable",
                    "Layanan sedang gangguan. Coba lagi beberapa saat lagi.".to_owned(),
                    None,
                )
            }
            AppError::Internal(source) => {
                error!(error = ?source, "internal error");
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "internal",
                    "Terjadi kesalahan di server. Coba lagi beberapa saat lagi.".to_owned(),
                    None,
                )
            }
        };
        let mut response = (
            status,
            Json(ErrorEnvelope {
                error: ErrorBody { code, message, field },
            }),
        )
            .into_response();
        if let AppError::RateLimited { retry_after_secs } = self.0 {
            response
                .headers_mut()
                .insert(RETRY_AFTER, HeaderValue::from(retry_after_secs));
        }
        response
    }
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    chars
        .next()
        .map(|first| first.to_uppercase().chain(chars).collect())
        .unwrap_or_default()
}
