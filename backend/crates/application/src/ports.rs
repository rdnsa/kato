//! Interfaces the application needs from the outside world. Infrastructure implements them;
//! tests can swap in fakes. Adapters for best-effort concerns (cache, realtime events) swallow and
//! log their own errors, so their methods do not return `Result`.

use std::time::Duration;

use async_trait::async_trait;
use kato_domain::{
    Area, AreaId, Assignment, AssignmentId, Email, IssueCategory, OperationalSettings, PhoneNumber, PhotoId, Staff,
    StaffId, Supervisor, SupervisorId, Ticket, TicketEvent, TicketId, TicketStatus, Toilet, ToiletId,
};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{AppResult, jobs::ScheduledJob};

// Persistence -----------------------------------------------------------------------------

/// Everything one use case changed about one ticket, written atomically (ticket row, new photos,
/// assignments, audit events and follow-up jobs) with an optimistic version check.
#[derive(Debug, Clone)]
pub struct TicketCommit {
    pub ticket: Ticket,
    pub is_new: bool,
    pub photos: Vec<PhotoRecord>,
    pub assignments: Vec<Assignment>,
    pub events: Vec<TicketEvent>,
    pub jobs: Vec<ScheduledJob>,
}

impl TicketCommit {
    pub fn new_ticket(ticket: Ticket) -> Self {
        Self::build(ticket, true)
    }

    pub fn update(ticket: Ticket) -> Self {
        Self::build(ticket, false)
    }

    fn build(ticket: Ticket, is_new: bool) -> Self {
        Self {
            ticket,
            is_new,
            photos: Vec::new(),
            assignments: Vec::new(),
            events: Vec::new(),
            jobs: Vec::new(),
        }
    }
}

#[async_trait]
pub trait TicketRepository: Send + Sync {
    /// Human-friendly unique ticket number such as `KTO-000123` (BR-10).
    async fn next_number(&self) -> AppResult<String>;
    async fn find(&self, id: TicketId) -> AppResult<Option<Ticket>>;
    async fn find_by_number(&self, number: &str) -> AppResult<Option<Ticket>>;
    async fn find_by_client_request(&self, client_request_id: Uuid) -> AppResult<Option<Ticket>>;
    /// Active tickets at a toilet created before `before`, used for duplicate detection (BR-12).
    async fn active_at_toilet(
        &self,
        toilet: ToiletId,
        exclude: TicketId,
        before: OffsetDateTime,
    ) -> AppResult<Vec<Ticket>>;
    async fn find_assignment(&self, id: AssignmentId) -> AppResult<Option<Assignment>>;
    /// Accepted-but-unfinished and awaiting assignments per staff member, for load balancing.
    async fn open_assignment_counts(&self, staff: &[StaffId]) -> AppResult<Vec<(StaffId, i64)>>;
    /// Fails with `AppError::Conflict` when the ticket changed since it was read.
    async fn commit(&self, commit: TicketCommit) -> AppResult<()>;
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PhotoRecord {
    pub id: PhotoId,
    pub storage_key: String,
    /// Hash of the uploaded bytes; identical re-uploads are refused as proof (BR-21).
    pub sha256: String,
    pub width: u32,
    pub height: u32,
    pub size_bytes: u32,
    pub created_at: OffsetDateTime,
}

#[async_trait]
pub trait PhotoRepository: Send + Sync {
    async fn find(&self, id: PhotoId) -> AppResult<Option<PhotoRecord>>;
    async fn sha256_exists(&self, sha256: &str) -> AppResult<bool>;
}

#[async_trait]
pub trait PhotoStorage: Send + Sync {
    async fn put(&self, key: &str, bytes: &[u8]) -> AppResult<()>;
    async fn get(&self, key: &str) -> AppResult<Vec<u8>>;
}

/// An upload decoded, size-checked, re-oriented, stripped of metadata and re-encoded as JPEG.
#[derive(Debug, Clone)]
pub struct NormalizedImage {
    pub jpeg: Vec<u8>,
    pub width: u32,
    pub height: u32,
    /// Hash of the original upload, not of the re-encoded JPEG.
    pub source_sha256: String,
}

#[async_trait]
pub trait ImageProcessor: Send + Sync {
    /// Returns `AppError::Validation` for unreadable, empty or too small images (BR-09).
    async fn normalize(&self, upload: Vec<u8>) -> AppResult<NormalizedImage>;
}

#[async_trait]
pub trait ToiletRepository: Send + Sync {
    async fn find(&self, id: ToiletId) -> AppResult<Option<Toilet>>;
    async fn find_by_qr(&self, qr_token: &str) -> AppResult<Option<Toilet>>;
    async fn list(&self) -> AppResult<Vec<Toilet>>;
    async fn insert(&self, toilet: &Toilet) -> AppResult<()>;
    async fn update(&self, toilet: &Toilet) -> AppResult<()>;
    async fn list_areas(&self) -> AppResult<Vec<Area>>;
    async fn find_area(&self, id: AreaId) -> AppResult<Option<Area>>;
    async fn insert_area(&self, area: &Area) -> AppResult<()>;
    async fn update_area(&self, area: &Area) -> AppResult<()>;
}

#[async_trait]
pub trait StaffRepository: Send + Sync {
    async fn list(&self) -> AppResult<Vec<Staff>>;
    async fn find(&self, id: StaffId) -> AppResult<Option<Staff>>;
    async fn active_for_area(&self, area: AreaId) -> AppResult<Vec<Staff>>;
    /// Fails with a validation error when the WhatsApp number is already registered.
    async fn insert(&self, staff: &Staff) -> AppResult<()>;
    async fn update(&self, staff: &Staff) -> AppResult<()>;
}

#[async_trait]
pub trait SupervisorRepository: Send + Sync {
    async fn list(&self) -> AppResult<Vec<Supervisor>>;
    async fn find(&self, id: SupervisorId) -> AppResult<Option<Supervisor>>;
    async fn find_by_email(&self, email: &Email) -> AppResult<Option<Supervisor>>;
    async fn find_by_phone(&self, phone: &PhoneNumber) -> AppResult<Option<Supervisor>>;
    /// Fails with a validation error when the e-mail is already registered.
    async fn insert(&self, supervisor: &Supervisor) -> AppResult<()>;
}

#[async_trait]
pub trait SettingsRepository: Send + Sync {
    async fn current(&self) -> AppResult<OperationalSettings>;
    /// Appends a revision; history is kept for BR-30.
    async fn save(&self, settings: &OperationalSettings, by: SupervisorId) -> AppResult<()>;
}

#[async_trait]
pub trait JobQueue: Send + Sync {
    async fn enqueue(&self, job: ScheduledJob) -> AppResult<()>;
}

/// An outgoing WhatsApp poll waiting for a vote.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WaPrompt {
    pub message_id: String,
    pub ticket_id: TicketId,
    pub assignment_id: Option<AssignmentId>,
    pub recipient: PhoneNumber,
    pub options: Vec<PromptOption>,
    pub answered_at: Option<OffsetDateTime>,
    pub created_at: OffsetDateTime,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromptOption {
    pub label: String,
    pub action: PromptAction,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum PromptAction {
    Accept,
    Decline,
    Reassign { staff_id: StaffId },
}

#[async_trait]
pub trait PromptRepository: Send + Sync {
    /// Idempotent: inserting an existing message id is a no-op.
    async fn insert(&self, prompt: &WaPrompt) -> AppResult<()>;
    async fn find(&self, message_id: &str) -> AppResult<Option<WaPrompt>>;
    /// Returns false when another vote already answered the prompt.
    async fn mark_answered(&self, message_id: &str, at: OffsetDateTime) -> AppResult<bool>;
}

// External services -----------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct AnalysisInput {
    pub location: String,
    pub description: String,
    pub photo_jpeg: Vec<u8>,
    pub active_reports: Vec<ActiveReport>,
}

#[derive(Debug, Clone)]
pub struct ActiveReport {
    pub number: String,
    pub description: String,
    pub categories: Vec<IssueCategory>,
    pub created_at: OffsetDateTime,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AnalysisVerdict {
    /// Photo and text describe a toilet cleanliness/facility problem (BR-11 criterion 2).
    pub relevant: bool,
    pub reason: String,
    /// Ticket number of the active report this one repeats (BR-11 criterion 1).
    pub duplicate_of: Option<String>,
    pub categories: Vec<IssueCategory>,
    pub task_suggestion: String,
}

/// FR-04/FR-05. Implementations rotate API keys on quota errors.
#[async_trait]
pub trait ReportAnalyzer: Send + Sync {
    async fn analyze(&self, input: AnalysisInput) -> AppResult<AnalysisVerdict>;
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct WhatsAppSession {
    pub status: String,
    pub phone: Option<String>,
    /// QR payload to render while waiting for the phone to link.
    pub qr: Option<String>,
}

#[async_trait]
pub trait WhatsAppGateway: Send + Sync {
    /// Returns the message id. Retries with the same `idempotency_key` never send twice.
    async fn send_text(&self, to: &PhoneNumber, text: &str, idempotency_key: &str) -> AppResult<String>;
    async fn send_poll(
        &self,
        to: &PhoneNumber,
        question: &str,
        options: &[String],
        idempotency_key: &str,
    ) -> AppResult<String>;
    async fn session(&self) -> AppResult<WhatsAppSession>;
    /// Creates/starts the gateway session and registers the webhook; returns the new state.
    async fn connect(&self) -> AppResult<WhatsAppSession>;
}

#[derive(Debug, Clone)]
pub struct OutgoingEmail {
    pub to: Vec<Email>,
    pub subject: String,
    pub html: String,
    pub attachments: Vec<EmailAttachment>,
    pub idempotency_key: String,
}

#[derive(Debug, Clone)]
pub struct EmailAttachment {
    pub filename: String,
    pub content: Vec<u8>,
}

#[async_trait]
pub trait Mailer: Send + Sync {
    async fn send(&self, email: OutgoingEmail) -> AppResult<()>;
}

// Security --------------------------------------------------------------------------------

#[async_trait]
pub trait PasswordHasher: Send + Sync {
    async fn hash(&self, password: &str) -> AppResult<String>;
    async fn verify(&self, password: &str, hash: &str) -> AppResult<bool>;
}

#[async_trait]
pub trait SessionStore: Send + Sync {
    /// Returns the opaque session token for the cookie.
    async fn create(&self, supervisor: SupervisorId) -> AppResult<String>;
    /// Resolves and extends a session (sliding idle timeout, BR-05).
    async fn resolve(&self, token: &str) -> AppResult<Option<SupervisorId>>;
    async fn destroy(&self, token: &str) -> AppResult<()>;
}

#[derive(Debug, Clone, Copy)]
pub struct RateDecision {
    pub allowed: bool,
    pub retry_after_secs: u64,
}

#[async_trait]
pub trait RateLimiter: Send + Sync {
    async fn hit(&self, key: &str, limit: u32, window: Duration) -> AppResult<RateDecision>;
}

/// Keyed hashing and signing. Keys never leave the adapter.
pub trait Crypto: Send + Sync {
    /// Unguessable link token bound to one assignment (BR-07).
    fn sign_task_link(&self, assignment: AssignmentId) -> String;
    fn verify_task_link(&self, token: &str) -> Option<AssignmentId>;
    /// Keyed hash of a device id, so raw device ids are never stored (BR-31).
    fn fingerprint(&self, value: &str) -> String;
    fn random_token(&self) -> String;
    fn constant_time_eq(&self, a: &str, b: &str) -> bool;
}

// Cache and realtime ----------------------------------------------------------------------

#[async_trait]
pub trait Cache: Send + Sync {
    async fn get(&self, key: &str) -> Option<serde_json::Value>;
    async fn set(&self, key: &str, value: &serde_json::Value, ttl: Duration);
    async fn delete(&self, key: &str);
    /// Counter bumped on every ticket change; ticket-derived cache keys embed it.
    async fn ticket_generation(&self) -> u64;
    async fn bump_ticket_generation(&self);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct TicketUpdate {
    pub ticket_id: TicketId,
    pub number: String,
    pub status: TicketStatus,
    #[serde(with = "time::serde::rfc3339")]
    pub at: OffsetDateTime,
}

#[async_trait]
pub trait EventPublisher: Send + Sync {
    async fn publish(&self, update: &TicketUpdate);
}

pub trait Clock: Send + Sync {
    fn now(&self) -> OffsetDateTime;
}

/// Renders a recap as an Excel workbook (BR-27).
pub trait SpreadsheetRenderer: Send + Sync {
    fn recap_workbook(&self, recap: &crate::queries::Recap) -> AppResult<Vec<u8>>;
}
