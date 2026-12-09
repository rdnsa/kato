//! FR-04/FR-05: AI validation of a new report, then routing to the area's PIC (BR-15).

use kato_domain::{EscalationReason, Ticket, TicketId, TicketStatus, Toilet};
use tracing::{info, warn};

use crate::{
    App, AppError, AppResult,
    jobs::{Job, JobAttempt, ScheduledJob},
    ports::{ActiveReport, AnalysisInput, TicketCommit},
};

impl App {
    pub(crate) async fn validate_ticket(&self, ticket_id: TicketId, attempt: JobAttempt) -> AppResult<()> {
        let Some(mut ticket) = self.tickets.find(ticket_id).await? else {
            return Ok(());
        };
        if ticket.status != TicketStatus::Validating {
            return Ok(());
        }
        let toilet = self
            .toilets
            .find(ticket.toilet_id)
            .await?
            .ok_or(AppError::NotFound("toilet"))?;
        let candidates = self
            .tickets
            .active_at_toilet(toilet.id, ticket.id, ticket.created_at)
            .await?;
        let photo = self
            .photos
            .find(ticket.report_photo_id)
            .await?
            .ok_or(AppError::NotFound("photo"))?;
        let photo_jpeg = self.photo_storage.get(&photo.storage_key).await?;

        let input = AnalysisInput {
            location: toilet.location_label(),
            description: ticket.description.clone(),
            photo_jpeg,
            active_reports: candidates
                .iter()
                .map(|c| ActiveReport {
                    number: c.number.clone(),
                    description: c.description.clone(),
                    categories: c.issue_categories.clone(),
                    created_at: c.created_at,
                })
                .collect(),
        };
        let verdict = match self.analyzer.analyze(input).await {
            Ok(verdict) => verdict,
            Err(error) if attempt.is_last() => {
                warn!(%ticket.number, %error, "AI validation exhausted retries, escalating to supervisor");
                let mut commit = TicketCommit::update(ticket.clone());
                commit
                    .events
                    .push(ticket.escalate(EscalationReason::AiUnavailable, self.now())?);
                commit.ticket = ticket.clone();
                commit.jobs.push(ScheduledJob::now(
                    Job::NotifyEscalation { ticket_id: ticket.id },
                    self.now(),
                ));
                return self.commit(commit).await;
            }
            Err(error) => return Err(error),
        };

        let now = self.now();
        let mut commit = TicketCommit::update(ticket.clone());
        let duplicate_parent = verdict
            .duplicate_of
            .as_deref()
            .and_then(|number| candidates.iter().find(|c| c.number == number));
        if !verdict.relevant {
            commit.events.push(ticket.reject(verdict.reason, now)?);
        } else if let Some(parent) = duplicate_parent {
            commit.events.push(ticket.mark_duplicate(parent.id, now)?);
        } else {
            commit
                .events
                .push(ticket.record_validation(verdict.categories, verdict.task_suggestion, now)?);
            self.route_to_pic(&mut ticket, &toilet, &mut commit).await?;
        }
        info!(%ticket.number, status = ticket.status.as_str(), "report validated");
        commit.ticket = ticket;
        self.commit(commit).await
    }

    /// Picks the least-loaded active PIC of the toilet's area, or escalates when there is none.
    async fn route_to_pic(&self, ticket: &mut Ticket, toilet: &Toilet, commit: &mut TicketCommit) -> AppResult<()> {
        let now = self.now();
        let staff = self.staff.active_for_area(toilet.area_id).await?;
        if staff.is_empty() {
            commit.events.push(ticket.escalate(EscalationReason::NoActivePic, now)?);
            commit
                .jobs
                .push(ScheduledJob::now(Job::NotifyEscalation { ticket_id: ticket.id }, now));
            return Ok(());
        }
        let ids: Vec<_> = staff.iter().map(|s| s.id).collect();
        let loads = self.tickets.open_assignment_counts(&ids).await?;
        let load_of = |id| loads.iter().find(|(s, _)| *s == id).map_or(0, |(_, n)| *n);
        let pic = staff
            .iter()
            .min_by_key(|s| (load_of(s.id), s.created_at))
            .expect("staff is non-empty");

        let (assignment, assigned) = ticket.assign(pic.id, None, None, now)?;
        commit.events.push(assigned);
        commit.jobs.push(ScheduledJob::now(
            Job::NotifyAssignment {
                assignment_id: assignment.id,
            },
            now,
        ));
        commit.assignments.push(assignment);
        Ok(())
    }
}
