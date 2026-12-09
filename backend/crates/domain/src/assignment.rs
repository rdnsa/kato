use serde::{Deserialize, Serialize};
use time::{Duration, OffsetDateTime};

use crate::{AssignmentId, StaffId, SupervisorId, TicketId};

/// One attempt to hand a ticket to a staff member. A reassignment creates a new assignment, so the
/// full delegation history stays queryable (proposal D1: "riwayat penugasan").
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Assignment {
    pub id: AssignmentId,
    pub ticket_id: TicketId,
    pub staff_id: StaffId,
    /// `None` when the system picked the PIC; the supervisor otherwise (BR-18).
    pub assigned_by: Option<SupervisorId>,
    pub status: AssignmentStatus,
    pub notified_at: Option<OffsetDateTime>,
    pub deadline_at: Option<OffsetDateTime>,
    pub accepted_at: Option<OffsetDateTime>,
    pub closed_at: Option<OffsetDateTime>,
    pub created_at: OffsetDateTime,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum AssignmentStatus {
    /// Created, WhatsApp message not sent yet.
    Pending,
    /// Message sent, response timer running.
    Notified,
    Accepted,
    Expired,
    Declined,
    /// Replaced by a newer assignment before anyone accepted it.
    Superseded,
    Completed,
}

impl AssignmentStatus {
    pub const ALL: [AssignmentStatus; 7] = [
        Self::Pending,
        Self::Notified,
        Self::Accepted,
        Self::Expired,
        Self::Declined,
        Self::Superseded,
        Self::Completed,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Notified => "notified",
            Self::Accepted => "accepted",
            Self::Expired => "expired",
            Self::Declined => "declined",
            Self::Superseded => "superseded",
            Self::Completed => "completed",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|s| s.as_str() == value)
    }

    pub fn is_open(self) -> bool {
        matches!(self, Self::Pending | Self::Notified | Self::Accepted)
    }
}

impl Assignment {
    pub(crate) fn new(
        ticket_id: TicketId,
        staff_id: StaffId,
        assigned_by: Option<SupervisorId>,
        now: OffsetDateTime,
    ) -> Self {
        Self {
            id: AssignmentId::new(),
            ticket_id,
            staff_id,
            assigned_by,
            status: AssignmentStatus::Pending,
            notified_at: None,
            deadline_at: None,
            accepted_at: None,
            closed_at: None,
            created_at: now,
        }
    }

    /// Starts the response timer. The deadline is fixed here so later settings changes do not
    /// apply retroactively (BR-30).
    pub fn mark_notified(&mut self, now: OffsetDateTime, timeout_minutes: u32) -> Option<OffsetDateTime> {
        if self.status != AssignmentStatus::Pending {
            return None;
        }
        let deadline = now + Duration::minutes(timeout_minutes.into());
        self.status = AssignmentStatus::Notified;
        self.notified_at = Some(now);
        self.deadline_at = Some(deadline);
        Some(deadline)
    }

    pub(crate) fn close(&mut self, status: AssignmentStatus, now: OffsetDateTime) {
        self.status = status;
        self.closed_at = Some(now);
    }
}
