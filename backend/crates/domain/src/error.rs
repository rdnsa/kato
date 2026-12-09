use crate::ticket::TicketStatus;

/// A rule of the ticket workflow was violated.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum DomainError {
    #[error("cannot {action} a ticket in status {from:?}")]
    InvalidTransition { from: TicketStatus, action: &'static str },
    #[error("the assignment is no longer the ticket's current assignment")]
    AssignmentNotCurrent,
    #[error("the assignment is closed")]
    AssignmentClosed,
    #[error("the response deadline has passed")]
    DeadlinePassed,
    #[error("the response deadline has not been reached yet")]
    DeadlineNotReached,
    #[error(transparent)]
    Validation(#[from] ValidationError),
}

/// Input that fails a field-level rule (length, format, range).
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("{field}: {message}")]
pub struct ValidationError {
    pub field: &'static str,
    pub message: String,
}

impl ValidationError {
    pub fn new(field: &'static str, message: impl Into<String>) -> Self {
        Self {
            field,
            message: message.into(),
        }
    }
}
