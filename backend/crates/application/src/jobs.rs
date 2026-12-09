use kato_domain::{AssignmentId, TicketId};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

/// Background work. Jobs are stored durably in the same transaction as the state change that
/// created them, so a crash can never lose a notification or an escalation timer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Job {
    /// FR-04/FR-05: AI validation and task suggestion for a new report.
    ValidateTicket { ticket_id: TicketId },
    /// FR-06: WhatsApp the PIC with the task and the "Saya Kerjakan" poll.
    NotifyAssignment { assignment_id: AssignmentId },
    /// FR-07: runs at the response deadline; escalates when nobody accepted.
    ExpireAssignment { assignment_id: AssignmentId },
    /// FR-07/FR-08: WhatsApp supervisors with the reassignment poll.
    NotifyEscalation { ticket_id: TicketId },
    /// FR-09: confirmation with proof-upload instructions after "Saya Kerjakan".
    SendAcceptedMessage { assignment_id: AssignmentId },
    /// FR-12: monthly recap e-mail for the given calendar month (WIB).
    SendMonthlyReport { year: i32, month: u8 },
}

impl Job {
    pub fn kind(&self) -> &'static str {
        match self {
            Self::ValidateTicket { .. } => "validate_ticket",
            Self::NotifyAssignment { .. } => "notify_assignment",
            Self::ExpireAssignment { .. } => "expire_assignment",
            Self::NotifyEscalation { .. } => "notify_escalation",
            Self::SendAcceptedMessage { .. } => "send_accepted_message",
            Self::SendMonthlyReport { .. } => "send_monthly_report",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScheduledJob {
    pub job: Job,
    pub run_at: OffsetDateTime,
    /// Enqueueing a second job with the same key is a no-op.
    pub dedupe_key: Option<String>,
    pub max_attempts: i32,
}

impl ScheduledJob {
    pub fn now(job: Job, now: OffsetDateTime) -> Self {
        Self {
            job,
            run_at: now,
            dedupe_key: None,
            max_attempts: 8,
        }
    }

    pub fn at(job: Job, run_at: OffsetDateTime) -> Self {
        Self {
            job,
            run_at,
            dedupe_key: None,
            max_attempts: 8,
        }
    }

    pub fn dedupe(mut self, key: impl Into<String>) -> Self {
        self.dedupe_key = Some(key.into());
        self
    }
}

/// Retry context handed to a job handler by the runner.
#[derive(Debug, Clone, Copy)]
pub struct JobAttempt {
    pub number: i32,
    pub max: i32,
}

impl JobAttempt {
    pub fn is_last(self) -> bool {
        self.number >= self.max
    }
}
