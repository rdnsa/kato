use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{
    Actor, Assignment, AssignmentId, AssignmentStatus, DomainError, IssueCategory, PhotoId, StaffId, SupervisorId,
    TicketEvent, TicketEventKind, TicketId, ToiletId, ValidationError,
};

/// Ticket lifecycle (proposal chapter 4.4, To-Be process).
///
/// ```text
/// Validating ──► Rejected | Duplicate                       (AI verdict, BR-11..13)
///     │
///     ├──► AwaitingAcceptance ──► InProgress ──► Resolved   (PIC accepts, uploads proof)
///     │         │      ▲
///     │         ▼      │ reassign (BR-18)
///     └──────► Escalated                                    (timeout, decline, no PIC, AI down)
/// ```
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum TicketStatus {
    Validating,
    Rejected,
    Duplicate,
    AwaitingAcceptance,
    Escalated,
    InProgress,
    Resolved,
}

impl TicketStatus {
    pub const ALL: [TicketStatus; 7] = [
        Self::Validating,
        Self::Rejected,
        Self::Duplicate,
        Self::AwaitingAcceptance,
        Self::Escalated,
        Self::InProgress,
        Self::Resolved,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Validating => "validating",
            Self::Rejected => "rejected",
            Self::Duplicate => "duplicate",
            Self::AwaitingAcceptance => "awaiting_acceptance",
            Self::Escalated => "escalated",
            Self::InProgress => "in_progress",
            Self::Resolved => "resolved",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|s| s.as_str() == value)
    }

    /// Not finished yet. Duplicate detection compares against these (BR-12).
    pub fn is_active(self) -> bool {
        matches!(
            self,
            Self::Validating | Self::AwaitingAcceptance | Self::Escalated | Self::InProgress
        )
    }

    pub fn label_id(self) -> &'static str {
        match self {
            Self::Validating => "Divalidasi",
            Self::Rejected => "Ditolak",
            Self::Duplicate => "Duplikat",
            Self::AwaitingAcceptance => "Menunggu Petugas",
            Self::Escalated => "Dieskalasi",
            Self::InProgress => "Dikerjakan",
            Self::Resolved => "Selesai",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum EscalationReason {
    /// BR-15: the toilet's area has no active PIC.
    NoActivePic,
    /// BR-17: the PIC did not respond before the deadline.
    ResponseTimeout,
    /// The PIC answered "Tidak Bisa".
    Declined,
    /// AI validation kept failing, so a human decides instead (BR-11 forbids skipping validation).
    AiUnavailable,
}

impl EscalationReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NoActivePic => "no_active_pic",
            Self::ResponseTimeout => "response_timeout",
            Self::Declined => "declined",
            Self::AiUnavailable => "ai_unavailable",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        [
            Self::NoActivePic,
            Self::ResponseTimeout,
            Self::Declined,
            Self::AiUnavailable,
        ]
        .into_iter()
        .find(|r| r.as_str() == value)
    }

    pub fn label_id(self) -> &'static str {
        match self {
            Self::NoActivePic => "Tidak ada PIC aktif di wilayah ini",
            Self::ResponseTimeout => "PIC tidak merespons sebelum batas waktu",
            Self::Declined => "PIC menolak tugas",
            Self::AiUnavailable => "Validasi AI tidak tersedia, perlu keputusan supervisor",
        }
    }
}

/// Complaint text with the BR-08 length rule applied.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReportDescription(String);

impl ReportDescription {
    pub const MAX_CHARS: usize = 1000;

    pub fn parse(input: &str, min_chars: u32) -> Result<Self, ValidationError> {
        let trimmed = input.trim();
        let chars = trimmed.chars().count();
        if chars < min_chars as usize {
            return Err(ValidationError::new(
                "description",
                format!("minimal {min_chars} karakter"),
            ));
        }
        if chars > Self::MAX_CHARS {
            return Err(ValidationError::new(
                "description",
                format!("maksimal {} karakter", Self::MAX_CHARS),
            ));
        }
        Ok(Self(trimmed.to_owned()))
    }

    pub fn into_inner(self) -> String {
        self.0
    }
}

pub struct NewTicket {
    pub number: String,
    pub toilet_id: ToiletId,
    pub description: ReportDescription,
    pub report_photo_id: PhotoId,
    /// Salted hash of the reporter's device id, only for rate limiting (BR-31).
    pub device_hash: String,
    /// Client-generated idempotency key, so offline retries never create twice (BR-32).
    pub client_request_id: Uuid,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Ticket {
    pub id: TicketId,
    pub number: String,
    pub toilet_id: ToiletId,
    pub description: String,
    pub report_photo_id: PhotoId,
    pub status: TicketStatus,
    pub parent_ticket_id: Option<TicketId>,
    pub rejection_reason: Option<String>,
    pub escalation_reason: Option<EscalationReason>,
    pub issue_categories: Vec<IssueCategory>,
    pub task_suggestion: Option<String>,
    pub validated_at: Option<OffsetDateTime>,
    pub current_assignment_id: Option<AssignmentId>,
    pub proof_photo_id: Option<PhotoId>,
    pub device_hash: String,
    pub client_request_id: Uuid,
    pub created_at: OffsetDateTime,
    /// First acceptance; response time = `accepted_at - created_at` (BR-24).
    pub accepted_at: Option<OffsetDateTime>,
    /// Resolution time = `resolved_at - created_at` (BR-24).
    pub resolved_at: Option<OffsetDateTime>,
    /// Optimistic-locking counter maintained by the repository.
    pub version: i32,
}

impl Ticket {
    /// FR-03: the ticket exists as soon as the form is accepted; validation runs afterwards.
    pub fn submit(new: NewTicket, now: OffsetDateTime) -> (Self, TicketEvent) {
        let ticket = Self {
            id: TicketId::new(),
            number: new.number,
            toilet_id: new.toilet_id,
            description: new.description.into_inner(),
            report_photo_id: new.report_photo_id,
            status: TicketStatus::Validating,
            parent_ticket_id: None,
            rejection_reason: None,
            escalation_reason: None,
            issue_categories: Vec::new(),
            task_suggestion: None,
            validated_at: None,
            current_assignment_id: None,
            proof_photo_id: None,
            device_hash: new.device_hash,
            client_request_id: new.client_request_id,
            created_at: now,
            accepted_at: None,
            resolved_at: None,
            version: 0,
        };
        let event = ticket.event(Actor::Reporter, TicketEventKind::Created, now);
        (ticket, event)
    }

    /// BR-13: invalid reports are kept with the reason but never reach staff.
    pub fn reject(&mut self, reason: String, now: OffsetDateTime) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::Validating], "reject")?;
        self.status = TicketStatus::Rejected;
        self.rejection_reason = Some(reason.clone());
        self.validated_at = Some(now);
        Ok(self.event(Actor::System, TicketEventKind::Rejected { reason }, now))
    }

    /// BR-12: duplicates stay stored (they count towards location frequency) but notify nobody.
    pub fn mark_duplicate(&mut self, parent: TicketId, now: OffsetDateTime) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::Validating], "mark as duplicate")?;
        if parent == self.id {
            return Err(DomainError::InvalidTransition {
                from: self.status,
                action: "mark as duplicate of itself",
            });
        }
        self.status = TicketStatus::Duplicate;
        self.parent_ticket_id = Some(parent);
        self.validated_at = Some(now);
        Ok(self.event(
            Actor::System,
            TicketEventKind::MarkedDuplicate {
                parent_ticket_id: parent,
            },
            now,
        ))
    }

    /// Stores the AI verdict for a valid report (FR-04, FR-05). Status stays `Validating` until
    /// the ticket is assigned or escalated.
    pub fn record_validation(
        &mut self,
        categories: Vec<IssueCategory>,
        task_suggestion: String,
        now: OffsetDateTime,
    ) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::Validating], "record validation for")?;
        self.issue_categories = categories.clone();
        self.task_suggestion = Some(task_suggestion.clone());
        self.validated_at = Some(now);
        Ok(self.event(
            Actor::System,
            TicketEventKind::Validated {
                categories,
                task_suggestion,
            },
            now,
        ))
    }

    /// Hands the ticket to `staff`. `current` must be the ticket's current assignment when it has
    /// one; an assignment that is still open is superseded (BR-18 reassignment).
    pub fn assign(
        &mut self,
        staff: StaffId,
        assigned_by: Option<SupervisorId>,
        current: Option<&mut Assignment>,
        now: OffsetDateTime,
    ) -> Result<(Assignment, TicketEvent), DomainError> {
        self.require(
            &[
                TicketStatus::Validating,
                TicketStatus::AwaitingAcceptance,
                TicketStatus::Escalated,
            ],
            "assign",
        )?;
        if self.status == TicketStatus::Validating && self.validated_at.is_none() {
            return Err(DomainError::InvalidTransition {
                from: self.status,
                action: "assign an unvalidated",
            });
        }
        match (self.current_assignment_id, current) {
            (Some(expected), Some(previous)) if previous.id == expected => {
                if previous.status.is_open() {
                    previous.close(AssignmentStatus::Superseded, now);
                }
            }
            (None, None) => {}
            _ => return Err(DomainError::AssignmentNotCurrent),
        }

        let assignment = Assignment::new(self.id, staff, assigned_by, now);
        self.current_assignment_id = Some(assignment.id);
        self.status = TicketStatus::AwaitingAcceptance;
        self.escalation_reason = None;
        let actor = assigned_by.map_or(Actor::System, Actor::Supervisor);
        let event = self.event(
            actor,
            TicketEventKind::Assigned {
                assignment_id: assignment.id,
                staff_id: staff,
            },
            now,
        );
        Ok((assignment, event))
    }

    /// For escalations that happen before anyone was assigned (no PIC, AI unavailable).
    pub fn escalate(&mut self, reason: EscalationReason, now: OffsetDateTime) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::Validating], "escalate")?;
        self.status = TicketStatus::Escalated;
        self.escalation_reason = Some(reason);
        Ok(self.event(Actor::System, TicketEventKind::Escalated { reason }, now))
    }

    /// The WhatsApp message went out; the response timer starts now.
    pub fn record_notified(
        &self,
        assignment: &mut Assignment,
        now: OffsetDateTime,
        timeout_minutes: u32,
    ) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::AwaitingAcceptance], "notify")?;
        self.require_current(assignment)?;
        let deadline_at = assignment
            .mark_notified(now, timeout_minutes)
            .ok_or(DomainError::AssignmentClosed)?;
        Ok(self.event(
            Actor::System,
            TicketEventKind::Notified {
                assignment_id: assignment.id,
                deadline_at,
            },
            now,
        ))
    }

    /// FR-09 / BR-19: "Saya Kerjakan" within the deadline.
    pub fn accept(&mut self, assignment: &mut Assignment, now: OffsetDateTime) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::AwaitingAcceptance], "accept")?;
        self.require_notified(assignment)?;
        if assignment.deadline_at.is_some_and(|deadline| now > deadline) {
            return Err(DomainError::DeadlinePassed);
        }
        assignment.status = AssignmentStatus::Accepted;
        assignment.accepted_at = Some(now);
        self.status = TicketStatus::InProgress;
        self.accepted_at.get_or_insert(now);
        Ok(self.event(
            Actor::Staff(assignment.staff_id),
            TicketEventKind::Accepted {
                assignment_id: assignment.id,
            },
            now,
        ))
    }

    /// The PIC answered "Tidak Bisa": escalate without waiting for the deadline.
    pub fn decline(
        &mut self,
        assignment: &mut Assignment,
        now: OffsetDateTime,
    ) -> Result<[TicketEvent; 2], DomainError> {
        self.require(&[TicketStatus::AwaitingAcceptance], "decline")?;
        self.require_notified(assignment)?;
        assignment.close(AssignmentStatus::Declined, now);
        let declined = self.event(
            Actor::Staff(assignment.staff_id),
            TicketEventKind::Declined {
                assignment_id: assignment.id,
            },
            now,
        );
        Ok([declined, self.escalate_open(EscalationReason::Declined, now)])
    }

    /// BR-17: deadline passed without "Saya Kerjakan".
    pub fn expire(
        &mut self,
        assignment: &mut Assignment,
        now: OffsetDateTime,
    ) -> Result<[TicketEvent; 2], DomainError> {
        self.require(&[TicketStatus::AwaitingAcceptance], "expire")?;
        self.require_notified(assignment)?;
        if assignment.deadline_at.is_none_or(|deadline| now < deadline) {
            return Err(DomainError::DeadlineNotReached);
        }
        assignment.close(AssignmentStatus::Expired, now);
        let expired = self.event(
            Actor::System,
            TicketEventKind::AssignmentExpired {
                assignment_id: assignment.id,
            },
            now,
        );
        Ok([expired, self.escalate_open(EscalationReason::ResponseTimeout, now)])
    }

    /// FR-11 / BR-23: only the accepting PIC completes the ticket, with a proof photo.
    pub fn resolve(
        &mut self,
        assignment: &mut Assignment,
        proof_photo_id: PhotoId,
        now: OffsetDateTime,
    ) -> Result<TicketEvent, DomainError> {
        self.require(&[TicketStatus::InProgress], "resolve")?;
        self.require_current(assignment)?;
        if assignment.status != AssignmentStatus::Accepted {
            return Err(DomainError::AssignmentClosed);
        }
        assignment.close(AssignmentStatus::Completed, now);
        self.status = TicketStatus::Resolved;
        self.proof_photo_id = Some(proof_photo_id);
        self.resolved_at = Some(now);
        Ok(self.event(
            Actor::Staff(assignment.staff_id),
            TicketEventKind::Resolved { proof_photo_id },
            now,
        ))
    }

    /// BR-21: a rejected proof is logged without changing state.
    pub fn proof_rejected(&self, staff: StaffId, reason: String, now: OffsetDateTime) -> TicketEvent {
        self.event(Actor::Staff(staff), TicketEventKind::ProofRejected { reason }, now)
    }

    fn escalate_open(&mut self, reason: EscalationReason, now: OffsetDateTime) -> TicketEvent {
        self.status = TicketStatus::Escalated;
        self.escalation_reason = Some(reason);
        self.event(Actor::System, TicketEventKind::Escalated { reason }, now)
    }

    fn require(&self, allowed: &[TicketStatus], action: &'static str) -> Result<(), DomainError> {
        if allowed.contains(&self.status) {
            Ok(())
        } else {
            Err(DomainError::InvalidTransition {
                from: self.status,
                action,
            })
        }
    }

    fn require_current(&self, assignment: &Assignment) -> Result<(), DomainError> {
        if self.current_assignment_id == Some(assignment.id) && assignment.ticket_id == self.id {
            Ok(())
        } else {
            Err(DomainError::AssignmentNotCurrent)
        }
    }

    fn require_notified(&self, assignment: &Assignment) -> Result<(), DomainError> {
        self.require_current(assignment)?;
        if assignment.status == AssignmentStatus::Notified {
            Ok(())
        } else {
            Err(DomainError::AssignmentClosed)
        }
    }

    fn event(&self, actor: Actor, kind: TicketEventKind, at: OffsetDateTime) -> TicketEvent {
        TicketEvent {
            ticket_id: self.id,
            actor,
            kind,
            status_after: self.status,
            at,
        }
    }
}

#[cfg(test)]
mod tests {
    use time::{Duration, macros::datetime};

    use super::*;

    const T0: OffsetDateTime = datetime!(2026-12-09 09:00 UTC);

    fn submitted() -> Ticket {
        let (ticket, event) = Ticket::submit(
            NewTicket {
                number: "KTO-000001".into(),
                toilet_id: ToiletId::new(),
                description: ReportDescription::parse("lantai becek dan sabun habis", 15).unwrap(),
                report_photo_id: PhotoId::new(),
                device_hash: "device".into(),
                client_request_id: Uuid::now_v7(),
            },
            T0,
        );
        assert_eq!(event.kind, TicketEventKind::Created);
        ticket
    }

    fn validated() -> Ticket {
        let mut ticket = submitted();
        ticket
            .record_validation(vec![IssueCategory::WetFloor], "Pel lantai".into(), T0)
            .unwrap();
        ticket
    }

    fn notified(ticket: &mut Ticket, staff: StaffId) -> Assignment {
        let (mut assignment, _) = ticket.assign(staff, None, None, T0).unwrap();
        ticket.record_notified(&mut assignment, T0, 10).unwrap();
        assignment
    }

    #[test]
    fn description_enforces_minimum_after_trim() {
        assert!(ReportDescription::parse("   kotor     ", 15).is_err());
        assert!(ReportDescription::parse("toilet sangat kotor", 15).is_ok());
    }

    #[test]
    fn happy_path_reaches_resolved_with_timings() {
        let mut ticket = validated();
        let mut assignment = notified(&mut ticket, StaffId::new());
        assert_eq!(assignment.deadline_at, Some(T0 + Duration::minutes(10)));

        ticket.accept(&mut assignment, T0 + Duration::minutes(3)).unwrap();
        assert_eq!(ticket.status, TicketStatus::InProgress);
        assert_eq!(ticket.accepted_at, Some(T0 + Duration::minutes(3)));

        let event = ticket
            .resolve(&mut assignment, PhotoId::new(), T0 + Duration::minutes(20))
            .unwrap();
        assert_eq!(event.status_after, TicketStatus::Resolved);
        assert_eq!(assignment.status, AssignmentStatus::Completed);
        assert_eq!(ticket.resolved_at, Some(T0 + Duration::minutes(20)));
    }

    #[test]
    fn unvalidated_ticket_cannot_be_assigned() {
        let mut ticket = submitted();
        assert!(ticket.assign(StaffId::new(), None, None, T0).is_err());
    }

    #[test]
    fn late_acceptance_is_refused_and_expiry_escalates() {
        let mut ticket = validated();
        let mut assignment = notified(&mut ticket, StaffId::new());

        assert_eq!(
            ticket.accept(&mut assignment, T0 + Duration::minutes(11)),
            Err(DomainError::DeadlinePassed)
        );
        assert_eq!(
            ticket.expire(&mut assignment, T0 + Duration::minutes(5)).unwrap_err(),
            DomainError::DeadlineNotReached
        );

        let [expired, escalated] = ticket.expire(&mut assignment, T0 + Duration::minutes(10)).unwrap();
        assert!(matches!(expired.kind, TicketEventKind::AssignmentExpired { .. }));
        assert_eq!(escalated.status_after, TicketStatus::Escalated);
        assert_eq!(ticket.escalation_reason, Some(EscalationReason::ResponseTimeout));
        assert_eq!(assignment.status, AssignmentStatus::Expired);
    }

    #[test]
    fn supervisor_reassignment_restarts_the_cycle() {
        let mut ticket = validated();
        let mut first = notified(&mut ticket, StaffId::new());
        ticket.decline(&mut first, T0 + Duration::minutes(1)).unwrap();
        assert_eq!(ticket.status, TicketStatus::Escalated);

        let supervisor = SupervisorId::new();
        let substitute = StaffId::new();
        let (mut second, event) = ticket
            .assign(
                substitute,
                Some(supervisor),
                Some(&mut first),
                T0 + Duration::minutes(2),
            )
            .unwrap();
        assert_eq!(event.actor, Actor::Supervisor(supervisor));
        assert_eq!(ticket.status, TicketStatus::AwaitingAcceptance);
        assert_eq!(ticket.escalation_reason, None);

        // The old assignment can no longer act on the ticket.
        assert_eq!(
            ticket.accept(&mut first, T0 + Duration::minutes(3)),
            Err(DomainError::AssignmentNotCurrent)
        );

        ticket
            .record_notified(&mut second, T0 + Duration::minutes(2), 10)
            .unwrap();
        ticket.accept(&mut second, T0 + Duration::minutes(4)).unwrap();
        assert_eq!(ticket.status, TicketStatus::InProgress);
    }

    #[test]
    fn reassigning_an_open_assignment_supersedes_it() {
        let mut ticket = validated();
        let mut first = notified(&mut ticket, StaffId::new());
        ticket
            .assign(StaffId::new(), Some(SupervisorId::new()), Some(&mut first), T0)
            .unwrap();
        assert_eq!(first.status, AssignmentStatus::Superseded);
    }

    #[test]
    fn verdicts_only_apply_while_validating() {
        let mut ticket = submitted();
        ticket.reject("Foto bukan toilet".into(), T0).unwrap();
        assert_eq!(ticket.status, TicketStatus::Rejected);
        assert!(ticket.mark_duplicate(TicketId::new(), T0).is_err());

        let mut other = submitted();
        let parent = TicketId::new();
        other.mark_duplicate(parent, T0).unwrap();
        assert_eq!(other.parent_ticket_id, Some(parent));
        assert!(!other.status.is_active());
    }

    #[test]
    fn resolve_requires_acceptance_first() {
        let mut ticket = validated();
        let mut assignment = notified(&mut ticket, StaffId::new());
        assert!(ticket.resolve(&mut assignment, PhotoId::new(), T0).is_err());
    }

    #[test]
    fn statuses_round_trip_through_strings() {
        for status in TicketStatus::ALL {
            assert_eq!(TicketStatus::parse(status.as_str()), Some(status));
        }
    }
}
