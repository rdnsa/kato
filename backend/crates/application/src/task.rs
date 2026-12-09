//! Staff ticket page reached through the signed WhatsApp link (BR-07): accept the task, see the
//! report, and finish it with a live camera photo (FR-10, FR-11, BR-20..23). No login.

use kato_domain::{Assignment, AssignmentStatus, IssueCategory, Ticket, TicketStatus, ToiletKind};
use serde::Serialize;
use time::OffsetDateTime;

use crate::{App, AppError, AppResult, ports::TicketCommit};

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct TaskView {
    pub ticket_number: String,
    pub status: TicketStatus,
    pub building: String,
    pub floor: i16,
    pub toilet_kind: ToiletKind,
    pub toilet_label: String,
    pub description: String,
    pub issue_categories: Vec<IssueCategory>,
    pub task_suggestion: Option<String>,
    pub staff_name: String,
    #[serde(with = "time::serde::rfc3339::option")]
    pub deadline_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub accepted_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub resolved_at: Option<OffsetDateTime>,
    pub can_accept: bool,
    pub can_complete: bool,
}

impl App {
    pub async fn task_view(&self, token: &str) -> AppResult<TaskView> {
        let (ticket, assignment) = self.task_context(token).await?;
        self.build_task_view(&ticket, &assignment).await
    }

    pub async fn accept_task(&self, token: &str) -> AppResult<TaskView> {
        let assignment_id = self.crypto.verify_task_link(token).ok_or(AppError::NotFound("task"))?;
        self.accept_assignment(assignment_id).await?;
        self.task_view(token).await
    }

    /// The reporter's photo, so the PIC sees what was reported.
    pub async fn task_report_photo(&self, token: &str) -> AppResult<Vec<u8>> {
        let (ticket, _) = self.task_context(token).await?;
        self.photo_bytes(ticket.report_photo_id).await
    }

    /// "Selesai": store the proof photo and close the ticket. Retrying after success is a no-op.
    pub async fn complete_task(&self, token: &str, upload: Vec<u8>) -> AppResult<TaskView> {
        let (mut ticket, mut assignment) = self.task_context(token).await?;
        if assignment.status == AssignmentStatus::Completed {
            return self.build_task_view(&ticket, &assignment).await;
        }
        if ticket.status != TicketStatus::InProgress || assignment.status != AssignmentStatus::Accepted {
            return Err(kato_domain::DomainError::AssignmentClosed.into());
        }

        let image = self.images.normalize(upload).await?;
        if self.photos.sha256_exists(&image.source_sha256).await? {
            let reason = "Foto identik dengan foto yang sudah pernah dikirim".to_owned();
            let mut commit = TicketCommit::update(ticket.clone());
            commit
                .events
                .push(ticket.proof_rejected(assignment.staff_id, reason.clone(), self.now()));
            self.commit(commit).await?;
            return Err(kato_domain::ValidationError::new("photo", reason).into());
        }

        let photo = self.store_photo(image).await?;
        let resolved = ticket.resolve(&mut assignment, photo.id, self.now())?;
        let mut commit = TicketCommit::update(ticket.clone());
        commit.photos.push(photo);
        commit.events.push(resolved);
        commit.assignments.push(assignment.clone());
        self.commit(commit).await?;
        self.build_task_view(&ticket, &assignment).await
    }

    async fn task_context(&self, token: &str) -> AppResult<(Ticket, Assignment)> {
        let assignment_id = self.crypto.verify_task_link(token).ok_or(AppError::NotFound("task"))?;
        let assignment = self
            .tickets
            .find_assignment(assignment_id)
            .await?
            .ok_or(AppError::NotFound("task"))?;
        let ticket = self
            .tickets
            .find(assignment.ticket_id)
            .await?
            .ok_or(AppError::NotFound("ticket"))?;
        let still_valid = ticket.current_assignment_id == Some(assignment.id)
            && !matches!(
                assignment.status,
                AssignmentStatus::Expired | AssignmentStatus::Declined | AssignmentStatus::Superseded
            );
        if !still_valid {
            return Err(AppError::Gone("tautan tugas sudah tidak berlaku"));
        }
        Ok((ticket, assignment))
    }

    async fn build_task_view(&self, ticket: &Ticket, assignment: &Assignment) -> AppResult<TaskView> {
        let toilet = self
            .toilets
            .find(ticket.toilet_id)
            .await?
            .ok_or(AppError::NotFound("toilet"))?;
        let staff = self.find_staff(assignment.staff_id).await?;
        let now = self.now();
        Ok(TaskView {
            ticket_number: ticket.number.clone(),
            status: ticket.status,
            building: toilet.building,
            floor: toilet.floor,
            toilet_kind: toilet.kind,
            toilet_label: toilet.label,
            description: ticket.description.clone(),
            issue_categories: ticket.issue_categories.clone(),
            task_suggestion: ticket.task_suggestion.clone(),
            staff_name: staff.name,
            deadline_at: assignment.deadline_at,
            accepted_at: assignment.accepted_at,
            resolved_at: ticket.resolved_at,
            can_accept: assignment.status == AssignmentStatus::Notified
                && assignment.deadline_at.is_none_or(|d| now <= d),
            can_complete: assignment.status == AssignmentStatus::Accepted && ticket.status == TicketStatus::InProgress,
        })
    }

    pub(crate) async fn photo_bytes(&self, id: kato_domain::PhotoId) -> AppResult<Vec<u8>> {
        let photo = self.photos.find(id).await?.ok_or(AppError::NotFound("photo"))?;
        self.photo_storage.get(&photo.storage_key).await
    }
}
