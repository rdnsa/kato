//! KATO application layer: use cases orchestrating the domain through ports.
//!
//! Use cases are methods on [`App`], split by actor across modules: reporter (`report`), AI
//! validation (`validation`), WhatsApp dispatch and escalation (`dispatch`), staff ticket link
//! (`task`), supervisor auth (`auth`), dashboard and master data (`admin`), recaps (`recap`).

pub mod admin;
pub mod auth;
pub mod dispatch;
pub mod error;
pub mod jobs;
pub mod ports;
pub mod queries;
pub mod recap;
pub mod report;
pub mod task;
pub mod validation;

mod messages;

use std::{sync::Arc, time::Duration};

pub use error::{AppError, AppResult};
use kato_domain::{OperationalSettings, Ticket};
use time::{OffsetDateTime, UtcOffset, macros::offset};
use tracing::warn;

use crate::{
    jobs::{Job, JobAttempt},
    ports::*,
    queries::TicketQueries,
};

/// Campus local time (WIB). Indonesia has no daylight saving, so a fixed offset is exact.
pub const WIB: UtcOffset = offset!(+7);

#[derive(Debug, Clone)]
pub struct AppConfig {
    /// Public origin of the web app without trailing slash, used in links sent over WhatsApp.
    pub public_base_url: String,
    /// Shared secret a new supervisor must enter to register; `None` disables registration.
    pub supervisor_signup_code: Option<String>,
}

/// Composition of every port the use cases need. Built once in the API's `main`.
#[derive(Clone)]
pub struct App {
    pub config: AppConfig,
    pub tickets: Arc<dyn TicketRepository>,
    pub ticket_queries: Arc<dyn TicketQueries>,
    pub toilets: Arc<dyn ToiletRepository>,
    pub staff: Arc<dyn StaffRepository>,
    pub supervisors: Arc<dyn SupervisorRepository>,
    pub settings: Arc<dyn SettingsRepository>,
    pub photos: Arc<dyn PhotoRepository>,
    pub photo_storage: Arc<dyn PhotoStorage>,
    pub images: Arc<dyn ImageProcessor>,
    pub prompts: Arc<dyn PromptRepository>,
    pub jobs: Arc<dyn JobQueue>,
    pub analyzer: Arc<dyn ReportAnalyzer>,
    pub whatsapp: Arc<dyn WhatsAppGateway>,
    pub mailer: Arc<dyn Mailer>,
    pub passwords: Arc<dyn PasswordHasher>,
    pub sessions: Arc<dyn SessionStore>,
    pub rate_limiter: Arc<dyn RateLimiter>,
    pub crypto: Arc<dyn Crypto>,
    pub cache: Arc<dyn Cache>,
    pub events: Arc<dyn EventPublisher>,
    pub clock: Arc<dyn Clock>,
    pub spreadsheets: Arc<dyn SpreadsheetRenderer>,
}

const SETTINGS_CACHE_KEY: &str = "settings:current";

impl App {
    /// Entry point for the job runner.
    pub async fn run_job(&self, job: Job, attempt: JobAttempt) -> AppResult<()> {
        match job {
            Job::ValidateTicket { ticket_id } => self.validate_ticket(ticket_id, attempt).await,
            Job::NotifyAssignment { assignment_id } => self.notify_assignment(assignment_id).await,
            Job::ExpireAssignment { assignment_id } => self.expire_assignment(assignment_id).await,
            Job::NotifyEscalation { ticket_id } => self.notify_escalation(ticket_id).await,
            Job::SendAcceptedMessage { assignment_id } => self.send_accepted_message(assignment_id).await,
            Job::SendMonthlyReport { year, month } => self.send_monthly_report(year, month).await,
        }
    }

    pub async fn current_settings(&self) -> AppResult<OperationalSettings> {
        if let Some(cached) = self.cache.get(SETTINGS_CACHE_KEY).await
            && let Ok(settings) = serde_json::from_value(cached)
        {
            return Ok(settings);
        }
        let settings = self.settings.current().await?;
        if let Ok(value) = serde_json::to_value(&settings) {
            self.cache
                .set(SETTINGS_CACHE_KEY, &value, Duration::from_secs(300))
                .await;
        }
        Ok(settings)
    }

    /// Invalidate ticket-derived caches and push the change to open dashboards.
    async fn after_ticket_change(&self, ticket: &Ticket) {
        self.cache.bump_ticket_generation().await;
        self.events
            .publish(&TicketUpdate {
                ticket_id: ticket.id,
                number: ticket.number.clone(),
                status: ticket.status,
                at: self.clock.now(),
            })
            .await;
    }

    /// Commits and runs post-commit hooks. A lost optimistic-lock race surfaces as `Conflict`.
    async fn commit(&self, commit: TicketCommit) -> AppResult<()> {
        let ticket = commit.ticket.clone();
        self.tickets.commit(commit).await?;
        self.after_ticket_change(&ticket).await;
        Ok(())
    }

    fn now(&self) -> OffsetDateTime {
        self.clock.now()
    }

    fn link(&self, path: &str) -> String {
        format!("{}{path}", self.config.public_base_url)
    }

    /// Typed read-through cache for ticket-derived data, keyed by the ticket generation.
    async fn cached<T, F>(&self, key: &str, ttl: Duration, load: F) -> AppResult<T>
    where
        T: serde::Serialize + serde::de::DeserializeOwned,
        F: std::future::Future<Output = AppResult<T>>,
    {
        let generation = self.cache.ticket_generation().await;
        let key = format!("{key}:g{generation}");
        if let Some(value) = self.cache.get(&key).await {
            match serde_json::from_value(value) {
                Ok(hit) => return Ok(hit),
                Err(error) => warn!(%key, %error, "dropping undecodable cache entry"),
            }
        }
        let fresh = load.await?;
        if let Ok(value) = serde_json::to_value(&fresh) {
            self.cache.set(&key, &value, ttl).await;
        }
        Ok(fresh)
    }
}
