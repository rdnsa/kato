//! WhatsApp dispatch: PIC notification (FR-06), the response deadline and escalation (FR-07),
//! supervisor reassignment in the same chat (FR-08) and the acceptance reply (FR-09).

use kato_domain::{
    AssignmentId, AssignmentStatus, DomainError, Staff, StaffId, SupervisorId, Ticket, TicketId, TicketStatus,
};
use tracing::{info, warn};

use crate::{
    App, AppError, AppResult,
    jobs::{Job, ScheduledJob},
    messages::{self, ACCEPT_OPTION, DECLINE_OPTION, MAX_POLL_OPTIONS},
    ports::{PromptAction, PromptOption, TicketCommit, WaPrompt},
};

/// A vote received from the WhatsApp gateway webhook.
#[derive(Debug, Clone)]
pub struct PollVote {
    pub poll_message_id: String,
    /// Voter id as reported by the gateway: `<digits>@c.us`, or an opaque `@lid` id.
    pub voter: String,
    pub selected: Vec<String>,
}

const CONFLICT_RETRIES: usize = 3;

impl App {
    pub(crate) async fn notify_assignment(&self, assignment_id: AssignmentId) -> AppResult<()> {
        let Some((ticket, mut assignment)) = self.load_current_assignment(assignment_id).await? else {
            return Ok(());
        };
        if assignment.status != AssignmentStatus::Pending {
            return Ok(());
        }
        let staff = self.find_staff(assignment.staff_id).await?;
        let toilet = self
            .toilets
            .find(ticket.toilet_id)
            .await?
            .ok_or(AppError::NotFound("toilet"))?;
        let settings = self.current_settings().await?;
        let link = self.link(&format!("/t/{}", self.crypto.sign_task_link(assignment.id)));
        let minutes = settings.response_timeout_minutes.to_string();
        let text = messages::render(
            &settings.templates.assignment,
            &[
                ("ticket", &ticket.number),
                ("location", &toilet.location_label()),
                ("issues", &messages::issues_label(&ticket.issue_categories)),
                ("task", ticket.task_suggestion.as_deref().unwrap_or("-")),
                ("link", &link),
                ("minutes", &minutes),
            ],
        );
        self.whatsapp
            .send_text(&staff.whatsapp, &text, &format!("assign-{assignment_id}-text"))
            .await?;
        let options = [ACCEPT_OPTION.to_owned(), DECLINE_OPTION.to_owned()];
        let poll_id = self
            .whatsapp
            .send_poll(
                &staff.whatsapp,
                &format!("Konfirmasi tugas {}", ticket.number),
                &options,
                &format!("assign-{assignment_id}-poll"),
            )
            .await?;
        self.prompts
            .insert(&WaPrompt {
                message_id: poll_id,
                ticket_id: ticket.id,
                assignment_id: Some(assignment.id),
                recipient: staff.whatsapp.clone(),
                options: vec![
                    PromptOption {
                        label: ACCEPT_OPTION.into(),
                        action: PromptAction::Accept,
                    },
                    PromptOption {
                        label: DECLINE_OPTION.into(),
                        action: PromptAction::Decline,
                    },
                ],
                answered_at: None,
                created_at: self.now(),
            })
            .await?;

        let now = self.now();
        let notified = ticket.record_notified(&mut assignment, now, settings.response_timeout_minutes)?;
        let deadline = assignment.deadline_at.unwrap_or(now);
        let mut commit = TicketCommit::update(ticket);
        commit.events.push(notified);
        commit.jobs.push(
            ScheduledJob::at(Job::ExpireAssignment { assignment_id }, deadline)
                .dedupe(format!("expire:{assignment_id}")),
        );
        commit.assignments.push(assignment);
        self.commit(commit).await?;
        info!(%assignment_id, staff = %staff.name, "PIC notified");
        Ok(())
    }

    pub(crate) async fn expire_assignment(&self, assignment_id: AssignmentId) -> AppResult<()> {
        let Some((mut ticket, mut assignment)) = self.load_current_assignment(assignment_id).await? else {
            return Ok(());
        };
        if assignment.status != AssignmentStatus::Notified || ticket.status != TicketStatus::AwaitingAcceptance {
            return Ok(());
        }
        // DeadlineNotReached (clock skew between runner and DB) bubbles up so the job retries later.
        let events = ticket.expire(&mut assignment, self.now())?;
        let mut commit = TicketCommit::update(ticket.clone());
        commit.events.extend(events);
        commit.assignments.push(assignment);
        commit.jobs.push(ScheduledJob::now(
            Job::NotifyEscalation { ticket_id: ticket.id },
            self.now(),
        ));
        self.commit(commit).await?;
        info!(%ticket.number, "assignment expired, escalating");
        Ok(())
    }

    pub(crate) async fn notify_escalation(&self, ticket_id: TicketId) -> AppResult<()> {
        let Some(ticket) = self.tickets.find(ticket_id).await? else {
            return Ok(());
        };
        if ticket.status != TicketStatus::Escalated {
            return Ok(());
        }
        let supervisors = self.supervisors.list().await?;
        if supervisors.is_empty() {
            warn!(%ticket.number, "escalation has no supervisor to notify");
            return Ok(());
        }
        let toilet = self
            .toilets
            .find(ticket.toilet_id)
            .await?
            .ok_or(AppError::NotFound("toilet"))?;
        let settings = self.current_settings().await?;
        let previous = match ticket.current_assignment_id {
            Some(id) => match self.tickets.find_assignment(id).await? {
                Some(assignment) => self.staff.find(assignment.staff_id).await?,
                None => None,
            },
            None => None,
        };
        let candidates = self.reassignment_candidates(&toilet.area_id, previous.as_ref()).await?;
        let reason = ticket.escalation_reason.map_or("-", |r| r.label_id());
        let link = self.link(&format!("/admin/tickets/{}", ticket.id));
        let text = messages::render(
            &settings.templates.escalation,
            &[
                ("ticket", &ticket.number),
                ("location", &toilet.location_label()),
                ("issues", &messages::issues_label(&ticket.issue_categories)),
                ("reason", reason),
                ("staff", previous.as_ref().map_or("-", |s| s.name.as_str())),
                (
                    "staff_phone",
                    &previous
                        .as_ref()
                        .map_or(String::new(), |s| format!("(wa.me/{})", s.whatsapp)),
                ),
                ("link", &link),
            ],
        );
        let labels: Vec<String> = candidates.iter().map(|o| o.label.clone()).collect();

        for supervisor in supervisors {
            // The version pins idempotency keys to this escalation, so a later one sends again.
            let key = format!("esc-{}-v{}-{}", ticket.id, ticket.version, supervisor.id);
            self.whatsapp
                .send_text(&supervisor.whatsapp, &text, &format!("{key}-text"))
                .await?;
            if labels.len() < 2 {
                continue;
            }
            let poll_id = self
                .whatsapp
                .send_poll(
                    &supervisor.whatsapp,
                    &format!("Teruskan tugas {} ke:", ticket.number),
                    &labels,
                    &format!("{key}-poll"),
                )
                .await?;
            self.prompts
                .insert(&WaPrompt {
                    message_id: poll_id,
                    ticket_id: ticket.id,
                    assignment_id: None,
                    recipient: supervisor.whatsapp.clone(),
                    options: candidates.clone(),
                    answered_at: None,
                    created_at: self.now(),
                })
                .await?;
        }
        info!(%ticket.number, "supervisors notified of escalation");
        Ok(())
    }

    pub(crate) async fn send_accepted_message(&self, assignment_id: AssignmentId) -> AppResult<()> {
        let Some((ticket, assignment)) = self.load_current_assignment(assignment_id).await? else {
            return Ok(());
        };
        if assignment.status != AssignmentStatus::Accepted {
            return Ok(());
        }
        let staff = self.find_staff(assignment.staff_id).await?;
        let toilet = self
            .toilets
            .find(ticket.toilet_id)
            .await?
            .ok_or(AppError::NotFound("toilet"))?;
        let settings = self.current_settings().await?;
        let link = self.link(&format!("/t/{}", self.crypto.sign_task_link(assignment.id)));
        let text = messages::render(
            &settings.templates.accepted,
            &[
                ("ticket", &ticket.number),
                ("location", &toilet.location_label()),
                ("task", ticket.task_suggestion.as_deref().unwrap_or("-")),
                ("link", &link),
            ],
        );
        self.whatsapp
            .send_text(&staff.whatsapp, &text, &format!("accepted-{assignment_id}"))
            .await?;
        Ok(())
    }

    /// "Saya Kerjakan" from the WhatsApp poll or the ticket page.
    pub async fn accept_assignment(&self, assignment_id: AssignmentId) -> AppResult<()> {
        for _ in 0..CONFLICT_RETRIES {
            let (mut ticket, mut assignment) = self
                .load_current_assignment(assignment_id)
                .await?
                .ok_or(AppError::Gone("tugas sudah dialihkan"))?;
            if assignment.status == AssignmentStatus::Accepted {
                return Ok(());
            }
            let accepted = ticket.accept(&mut assignment, self.now())?;
            let mut commit = TicketCommit::update(ticket);
            commit.events.push(accepted);
            commit.jobs.push(ScheduledJob::now(
                Job::SendAcceptedMessage { assignment_id },
                self.now(),
            ));
            commit.assignments.push(assignment);
            match self.commit(commit).await {
                Err(AppError::Conflict) => continue,
                other => return other,
            }
        }
        Err(AppError::Conflict)
    }

    /// "Tidak Bisa": escalate right away instead of waiting for the deadline.
    pub async fn decline_assignment(&self, assignment_id: AssignmentId) -> AppResult<()> {
        for _ in 0..CONFLICT_RETRIES {
            let (mut ticket, mut assignment) = self
                .load_current_assignment(assignment_id)
                .await?
                .ok_or(AppError::Gone("tugas sudah dialihkan"))?;
            let events = ticket.decline(&mut assignment, self.now())?;
            let mut commit = TicketCommit::update(ticket.clone());
            commit.events.extend(events);
            commit.assignments.push(assignment);
            commit.jobs.push(ScheduledJob::now(
                Job::NotifyEscalation { ticket_id: ticket.id },
                self.now(),
            ));
            match self.commit(commit).await {
                Err(AppError::Conflict) => continue,
                other => return other,
            }
        }
        Err(AppError::Conflict)
    }

    /// FR-08 / BR-18: hand the ticket to the same PIC again or to a substitute; the new
    /// assignment gets a fresh deadline.
    pub async fn reassign_ticket(&self, ticket_id: TicketId, staff_id: StaffId, by: SupervisorId) -> AppResult<()> {
        let staff = self.find_staff(staff_id).await?;
        if !staff.is_active {
            return Err(kato_domain::ValidationError::new("staff_id", "petugas tidak aktif").into());
        }
        for _ in 0..CONFLICT_RETRIES {
            let mut ticket = self
                .tickets
                .find(ticket_id)
                .await?
                .ok_or(AppError::NotFound("ticket"))?;
            let mut current = match ticket.current_assignment_id {
                Some(id) => self.tickets.find_assignment(id).await?,
                None => None,
            };
            let (assignment, assigned) = ticket.assign(staff.id, Some(by), current.as_mut(), self.now())?;
            let mut commit = TicketCommit::update(ticket);
            commit.events.push(assigned);
            commit.jobs.push(ScheduledJob::now(
                Job::NotifyAssignment {
                    assignment_id: assignment.id,
                },
                self.now(),
            ));
            commit.assignments.extend(current);
            commit.assignments.push(assignment);
            match self.commit(commit).await {
                Err(AppError::Conflict) => continue,
                other => return other,
            }
        }
        Err(AppError::Conflict)
    }

    /// Applies a poll vote from the WhatsApp webhook. Unknown polls and stray votes are ignored.
    pub async fn handle_poll_vote(&self, vote: PollVote) -> AppResult<()> {
        let Some(prompt) = self.prompts.find(&vote.poll_message_id).await? else {
            return Ok(());
        };
        let Some(choice) = vote.selected.first() else {
            return Ok(());
        };
        if let Some(digits) = vote.voter.strip_suffix("@c.us")
            && digits != prompt.recipient.as_str()
        {
            warn!(poll = %prompt.message_id, voter = %vote.voter, "ignoring vote from non-recipient");
            return Ok(());
        }
        let Some(option) = prompt.options.iter().find(|o| &o.label == choice) else {
            return Ok(());
        };
        if !self.prompts.mark_answered(&prompt.message_id, self.now()).await? {
            return Ok(());
        }

        let outcome = match (&option.action, prompt.assignment_id) {
            (PromptAction::Accept, Some(assignment)) => self.accept_assignment(assignment).await,
            (PromptAction::Decline, Some(assignment)) => self.decline_assignment(assignment).await,
            (PromptAction::Reassign { staff_id }, _) => {
                match self.supervisors.find_by_phone(&prompt.recipient).await? {
                    Some(supervisor) => self.reassign_ticket(prompt.ticket_id, *staff_id, supervisor.id).await,
                    None => Ok(()),
                }
            }
            _ => Ok(()),
        };
        match outcome {
            Ok(()) => Ok(()),
            Err(AppError::Rule(rule)) => self.explain_stale_vote(&prompt, &rule).await,
            Err(AppError::Gone(_)) => {
                self.explain_stale_vote(&prompt, &DomainError::AssignmentNotCurrent)
                    .await
            }
            Err(error) => Err(error),
        }
    }

    async fn explain_stale_vote(&self, prompt: &WaPrompt, rule: &DomainError) -> AppResult<()> {
        let Some(ticket) = self.tickets.find(prompt.ticket_id).await? else {
            return Ok(());
        };
        let text = match rule {
            DomainError::DeadlinePassed => format!(
                "Batas waktu konfirmasi tiket {} sudah lewat. Tugas diteruskan ke supervisor.",
                ticket.number
            ),
            _ => format!(
                "Tiket {} sudah ditangani atau diteruskan. Status terkini: {}.",
                ticket.number,
                ticket.status.label_id()
            ),
        };
        self.whatsapp
            .send_text(&prompt.recipient, &text, &format!("stale-{}", prompt.message_id))
            .await?;
        Ok(())
    }

    /// Area staff first, then everyone else active, capped to the poll option limit.
    async fn reassignment_candidates(
        &self,
        area: &kato_domain::AreaId,
        previous: Option<&Staff>,
    ) -> AppResult<Vec<PromptOption>> {
        let mut staff: Vec<Staff> = self.staff.list().await?.into_iter().filter(|s| s.is_active).collect();
        staff.sort_by_key(|s| {
            (
                previous.is_none_or(|p| p.id != s.id),
                !s.area_ids.contains(area),
                s.name.clone(),
            )
        });
        staff.truncate(MAX_POLL_OPTIONS);
        let options = staff
            .iter()
            .map(|s| {
                let unique = staff.iter().filter(|o| o.name == s.name).count() == 1;
                PromptOption {
                    label: messages::staff_option(&s.name, s.whatsapp.as_str(), unique),
                    action: PromptAction::Reassign { staff_id: s.id },
                }
            })
            .collect();
        Ok(options)
    }

    /// The ticket and assignment, or `None` when the assignment is no longer the current one.
    async fn load_current_assignment(
        &self,
        assignment_id: AssignmentId,
    ) -> AppResult<Option<(Ticket, kato_domain::Assignment)>> {
        let Some(assignment) = self.tickets.find_assignment(assignment_id).await? else {
            return Ok(None);
        };
        let ticket = self
            .tickets
            .find(assignment.ticket_id)
            .await?
            .ok_or(AppError::NotFound("ticket"))?;
        if ticket.current_assignment_id != Some(assignment.id) {
            return Ok(None);
        }
        Ok(Some((ticket, assignment)))
    }

    pub(crate) async fn find_staff(&self, id: StaffId) -> AppResult<Staff> {
        self.staff.find(id).await?.ok_or(AppError::NotFound("staff"))
    }
}
