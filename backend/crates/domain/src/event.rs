use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::{AssignmentId, EscalationReason, IssueCategory, PhotoId, StaffId, SupervisorId, TicketId, TicketStatus};

/// Who caused a ticket change (BR-25 audit trail).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "id", rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum Actor {
    Reporter,
    System,
    Staff(StaffId),
    Supervisor(SupervisorId),
}

/// One append-only history entry. Corrections are new entries, never edits (BR-25).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct TicketEvent {
    pub ticket_id: TicketId,
    pub actor: Actor,
    pub kind: TicketEventKind,
    pub status_after: TicketStatus,
    #[serde(with = "time::serde::rfc3339")]
    pub at: OffsetDateTime,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum TicketEventKind {
    Created,
    Validated {
        categories: Vec<IssueCategory>,
        task_suggestion: String,
    },
    Rejected {
        reason: String,
    },
    MarkedDuplicate {
        parent_ticket_id: TicketId,
    },
    Assigned {
        assignment_id: AssignmentId,
        staff_id: StaffId,
    },
    Notified {
        assignment_id: AssignmentId,
        #[serde(with = "time::serde::rfc3339")]
        deadline_at: OffsetDateTime,
    },
    Accepted {
        assignment_id: AssignmentId,
    },
    Declined {
        assignment_id: AssignmentId,
    },
    /// BR-17: the PIC missed the response deadline; recorded as a late response.
    AssignmentExpired {
        assignment_id: AssignmentId,
    },
    Escalated {
        reason: EscalationReason,
    },
    ProofRejected {
        reason: String,
    },
    Resolved {
        proof_photo_id: PhotoId,
    },
}

impl TicketEventKind {
    pub fn name(&self) -> &'static str {
        match self {
            Self::Created => "created",
            Self::Validated { .. } => "validated",
            Self::Rejected { .. } => "rejected",
            Self::MarkedDuplicate { .. } => "marked_duplicate",
            Self::Assigned { .. } => "assigned",
            Self::Notified { .. } => "notified",
            Self::Accepted { .. } => "accepted",
            Self::Declined { .. } => "declined",
            Self::AssignmentExpired { .. } => "assignment_expired",
            Self::Escalated { .. } => "escalated",
            Self::ProofRejected { .. } => "proof_rejected",
            Self::Resolved { .. } => "resolved",
        }
    }
}
