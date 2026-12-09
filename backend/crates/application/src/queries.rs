//! Read models for the supervisor dashboard, the public status page and recaps (CQRS read side).
//! They are plain data shaped for screens; writes always go through the domain entities.

use async_trait::async_trait;
use kato_domain::{
    AssignmentId, AssignmentStatus, EscalationReason, IssueCategory, PhotoId, StaffId, TicketId, TicketStatus,
    ToiletId, ToiletKind,
};
use serde::{Deserialize, Serialize};
use time::{Date, OffsetDateTime};

use crate::AppResult;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct TicketFilter {
    pub status: Option<TicketStatus>,
    pub building: Option<String>,
    pub toilet_id: Option<ToiletId>,
    pub from: Option<OffsetDateTime>,
    pub to: Option<OffsetDateTime>,
    /// Matches the ticket number or description.
    pub search: Option<String>,
    pub page: u32,
    pub per_page: u32,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Page<T> {
    pub items: Vec<T>,
    pub total: i64,
    pub page: u32,
    pub per_page: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct ToiletSummary {
    pub id: ToiletId,
    pub building: String,
    pub floor: i16,
    pub kind: ToiletKind,
    pub label: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct TicketListItem {
    pub id: TicketId,
    pub number: String,
    pub status: TicketStatus,
    pub toilet: ToiletSummary,
    pub description: String,
    pub issue_categories: Vec<IssueCategory>,
    pub escalation_reason: Option<EscalationReason>,
    pub staff_name: Option<String>,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    pub accepted_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub resolved_at: Option<OffsetDateTime>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct AssignmentInfo {
    pub id: AssignmentId,
    pub staff_id: StaffId,
    pub staff_name: String,
    pub staff_whatsapp: String,
    /// Supervisor name when reassigned manually; absent when the system picked the PIC.
    pub assigned_by: Option<String>,
    pub status: AssignmentStatus,
    #[serde(with = "time::serde::rfc3339::option")]
    pub notified_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub deadline_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub accepted_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub closed_at: Option<OffsetDateTime>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct EventInfo {
    pub kind: String,
    pub actor_type: String,
    pub actor_name: Option<String>,
    pub status_after: TicketStatus,
    pub data: serde_json::Value,
    #[serde(with = "time::serde::rfc3339")]
    pub at: OffsetDateTime,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct TicketDetail {
    #[serde(flatten)]
    pub item: TicketListItem,
    pub report_photo_id: PhotoId,
    pub proof_photo_id: Option<PhotoId>,
    pub parent_ticket_number: Option<String>,
    pub rejection_reason: Option<String>,
    pub task_suggestion: Option<String>,
    pub assignments: Vec<AssignmentInfo>,
    pub events: Vec<EventInfo>,
}

/// What an anonymous reporter may see (BR-04: no internal data).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct PublicTicketStatus {
    pub number: String,
    pub status: TicketStatus,
    pub location: String,
    pub parent_number: Option<String>,
    pub rejection_reason: Option<String>,
    #[serde(with = "time::serde::rfc3339")]
    pub created_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339::option")]
    pub accepted_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub resolved_at: Option<OffsetDateTime>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct StatusCount {
    pub status: TicketStatus,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct DashboardSummary {
    /// Counts of tickets still in an active status.
    pub open: Vec<StatusCount>,
    pub received_today: i64,
    pub resolved_today: i64,
    pub avg_response_minutes_7d: Option<f64>,
    pub avg_resolution_minutes_7d: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum RecapPeriod {
    Day,
    Week,
    Month,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct RecapTotals {
    pub received: i64,
    pub rejected: i64,
    pub duplicate: i64,
    pub resolved: i64,
    pub still_open: i64,
    pub escalations: i64,
    /// BR-17: assignments that expired without a response.
    pub late_responses: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct NamedCount {
    pub name: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct CategoryCount {
    pub category: IssueCategory,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct ToiletRecapRow {
    pub toilet_id: ToiletId,
    pub location: String,
    pub reports: i64,
    pub resolved: i64,
    /// Reports reached the problem-toilet threshold (BR-30).
    pub flagged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct StaffRecapRow {
    pub staff_id: StaffId,
    pub name: String,
    pub assigned: i64,
    pub accepted: i64,
    pub completed: i64,
    pub expired: i64,
    pub declined: i64,
    pub avg_response_minutes: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct DailyRow {
    pub date: Date,
    pub received: i64,
    pub resolved: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct Recap {
    pub period: RecapPeriod,
    /// Inclusive start, exclusive end.
    #[serde(with = "time::serde::rfc3339")]
    pub from: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    pub to: OffsetDateTime,
    pub totals: RecapTotals,
    pub avg_response_minutes: Option<f64>,
    pub avg_resolution_minutes: Option<f64>,
    pub by_building: Vec<NamedCount>,
    pub by_category: Vec<CategoryCount>,
    pub by_toilet: Vec<ToiletRecapRow>,
    pub by_staff: Vec<StaffRecapRow>,
    pub daily: Vec<DailyRow>,
    pub problem_toilet_threshold: u32,
}

/// Raw aggregates for a time range; the application adds period metadata and flags.
#[derive(Debug, Clone, Default)]
pub struct RecapData {
    pub totals: RecapTotals,
    pub avg_response_minutes: Option<f64>,
    pub avg_resolution_minutes: Option<f64>,
    pub by_building: Vec<NamedCount>,
    pub by_category: Vec<CategoryCount>,
    pub by_toilet: Vec<ToiletRecapRow>,
    pub by_staff: Vec<StaffRecapRow>,
    pub daily: Vec<DailyRow>,
}

#[async_trait]
pub trait TicketQueries: Send + Sync {
    async fn list(&self, filter: &TicketFilter) -> AppResult<Page<TicketListItem>>;
    async fn detail(&self, id: TicketId) -> AppResult<Option<TicketDetail>>;
    async fn public_status(&self, number: &str) -> AppResult<Option<PublicTicketStatus>>;
    async fn summary(&self, today_start: OffsetDateTime, week_start: OffsetDateTime) -> AppResult<DashboardSummary>;
    /// Day buckets use the given UTC offset (WIB).
    async fn recap(&self, from: OffsetDateTime, to: OffsetDateTime) -> AppResult<RecapData>;
}
