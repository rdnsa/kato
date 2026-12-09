use kato_domain::{DomainError, ValidationError};

pub type AppResult<T> = Result<T, AppError>;

/// Every failure a use case can report. The HTTP layer maps each variant to one status code.
#[derive(Debug, thiserror::Error)]
pub enum AppError {
    #[error("{0} not found")]
    NotFound(&'static str),
    /// The resource existed but its link or state no longer allows access (expired task link).
    #[error("{0}")]
    Gone(&'static str),
    #[error(transparent)]
    Validation(#[from] ValidationError),
    #[error(transparent)]
    Rule(#[from] DomainError),
    /// Someone else changed the same record first; the caller may retry.
    #[error("concurrent update, retry")]
    Conflict,
    #[error("authentication required")]
    Unauthorized,
    #[error("too many requests")]
    RateLimited { retry_after_secs: u64 },
    /// A required external service (AI, WhatsApp, e-mail) failed.
    #[error("{service} unavailable: {detail}")]
    Unavailable { service: &'static str, detail: String },
    #[error(transparent)]
    Internal(#[from] anyhow::Error),
}

impl AppError {
    pub fn unavailable(service: &'static str, detail: impl std::fmt::Display) -> Self {
        Self::Unavailable {
            service,
            detail: detail.to_string(),
        }
    }
}
