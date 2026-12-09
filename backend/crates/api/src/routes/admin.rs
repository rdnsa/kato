//! Supervisor dashboard routes. Everything except login and registration needs the session cookie.

use std::convert::Infallible;

use axum::{
    Json,
    extract::{Path, Query, State},
    http::{
        HeaderMap, HeaderValue, StatusCode,
        header::{CONTENT_DISPOSITION, CONTENT_TYPE},
    },
    response::{
        IntoResponse, Response,
        sse::{Event, KeepAlive, Sse},
    },
};
use axum_extra::extract::CookieJar;
use futures::{Stream, StreamExt};
use kato_application::{
    WIB,
    admin::{StaffInput, StaffView},
    auth::{RegisterSupervisor, SupervisorProfile},
    ports::{TicketUpdate, WhatsAppSession},
    queries::{DashboardSummary, Page, Recap, RecapPeriod, TicketDetail, TicketFilter, TicketListItem},
};
use kato_domain::{
    Area, AreaId, OperationalSettings, PhotoId, StaffId, TicketId, TicketStatus, Toilet, ToiletDetails, ToiletId,
    ToiletKind,
};
use serde::Deserialize;
use time::{Date, Duration, PrimitiveDateTime, Time};
use tokio_stream::wrappers::{BroadcastStream, errors::BroadcastStreamRecvError};
use utoipa::{IntoParams, ToSchema};
use uuid::Uuid;

use super::jpeg;
use crate::{
    error::{ApiResult, ErrorEnvelope},
    state::{AppState, CurrentSupervisor},
};

#[derive(Deserialize, ToSchema)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

/// Starts a session and sets the `kato_session` cookie (BR-05: 30 minutes idle timeout).
#[utoipa::path(
    post, path = "/api/v1/admin/auth/login", tag = "Supervisor",
    request_body = LoginRequest,
    responses(
        (status = 200, body = SupervisorProfile),
        (status = 422, body = ErrorEnvelope, description = "Wrong e-mail or password"),
        (status = 429, body = ErrorEnvelope),
    )
)]
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    jar: CookieJar,
    Json(body): Json<LoginRequest>,
) -> ApiResult<(CookieJar, Json<SupervisorProfile>)> {
    let outcome = state
        .app
        .login(&body.email, &body.password, state.client_ip(&headers).as_deref())
        .await?;
    Ok((
        jar.add(state.session_cookie(outcome.session_token)),
        Json(outcome.supervisor),
    ))
}

/// Creates a supervisor account; requires the signup code configured on the server.
#[utoipa::path(
    post, path = "/api/v1/admin/auth/register", tag = "Supervisor",
    request_body = RegisterSupervisor,
    responses((status = 201, body = SupervisorProfile), (status = 422, body = ErrorEnvelope), (status = 404, body = ErrorEnvelope, description = "Registration disabled"))
)]
pub async fn register(
    State(state): State<AppState>,
    Json(body): Json<RegisterSupervisor>,
) -> ApiResult<(StatusCode, Json<SupervisorProfile>)> {
    Ok((StatusCode::CREATED, Json(state.app.register_supervisor(body).await?)))
}

#[utoipa::path(post, path = "/api/v1/admin/auth/logout", tag = "Supervisor", security(("session" = [])), responses((status = 204)))]
pub async fn logout(
    State(state): State<AppState>,
    jar: CookieJar,
    me: CurrentSupervisor,
) -> ApiResult<(CookieJar, StatusCode)> {
    state.app.logout(&me.session_token).await?;
    Ok((jar.remove(state.expired_session_cookie()), StatusCode::NO_CONTENT))
}

#[utoipa::path(get, path = "/api/v1/admin/me", tag = "Supervisor", security(("session" = [])), responses((status = 200, body = SupervisorProfile), (status = 401, body = ErrorEnvelope)))]
pub async fn me(me: CurrentSupervisor) -> Json<SupervisorProfile> {
    Json(me.profile)
}

#[utoipa::path(get, path = "/api/v1/admin/summary", tag = "Tiket", security(("session" = [])), responses((status = 200, body = DashboardSummary)))]
pub async fn summary(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<DashboardSummary>> {
    Ok(Json(state.app.dashboard_summary().await?))
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct TicketQuery {
    pub status: Option<TicketStatus>,
    pub building: Option<String>,
    pub toilet_id: Option<Uuid>,
    /// First day (WIB), inclusive.
    #[param(value_type = Option<String>, format = Date)]
    pub from: Option<Date>,
    /// Last day (WIB), inclusive.
    #[param(value_type = Option<String>, format = Date)]
    pub to: Option<Date>,
    /// Ticket number or words from the description.
    pub search: Option<String>,
    pub page: Option<u32>,
    pub per_page: Option<u32>,
}

fn wib_midnight(date: Date) -> time::OffsetDateTime {
    PrimitiveDateTime::new(date, Time::MIDNIGHT).assume_offset(WIB)
}

#[utoipa::path(
    get, path = "/api/v1/admin/tickets", tag = "Tiket", security(("session" = [])),
    params(TicketQuery),
    responses((status = 200, body = Page<TicketListItem>))
)]
pub async fn tickets(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Query(q): Query<TicketQuery>,
) -> ApiResult<Json<Page<TicketListItem>>> {
    let filter = TicketFilter {
        status: q.status,
        building: q.building,
        toilet_id: q.toilet_id.map(ToiletId),
        from: q.from.map(wib_midnight),
        to: q.to.map(|d| wib_midnight(d) + Duration::days(1)),
        search: q.search,
        page: q.page.unwrap_or(1),
        per_page: q.per_page.unwrap_or(20),
    };
    Ok(Json(state.app.list_tickets(filter).await?))
}

#[utoipa::path(
    get, path = "/api/v1/admin/tickets/{id}", tag = "Tiket", security(("session" = [])),
    params(("id" = Uuid, Path)),
    responses((status = 200, body = TicketDetail), (status = 404, body = ErrorEnvelope))
)]
pub async fn ticket(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<TicketDetail>> {
    Ok(Json(state.app.ticket_detail(TicketId(id)).await?))
}

#[derive(Deserialize, ToSchema)]
pub struct ReassignRequest {
    pub staff_id: StaffId,
}

/// Hand an escalated or waiting ticket to another staff member (FR-08), the fallback for the WhatsApp poll.
#[utoipa::path(
    post, path = "/api/v1/admin/tickets/{id}/reassign", tag = "Tiket", security(("session" = [])),
    params(("id" = Uuid, Path)),
    request_body = ReassignRequest,
    responses((status = 204), (status = 409, body = ErrorEnvelope), (status = 422, body = ErrorEnvelope))
)]
pub async fn reassign(
    State(state): State<AppState>,
    me: CurrentSupervisor,
    Path(id): Path<Uuid>,
    Json(body): Json<ReassignRequest>,
) -> ApiResult<StatusCode> {
    state
        .app
        .reassign_ticket(TicketId(id), body.staff_id, me.profile.id)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get, path = "/api/v1/admin/photos/{id}", tag = "Tiket", security(("session" = [])),
    params(("id" = Uuid, Path)),
    responses((status = 200, content_type = "image/jpeg", body = Vec<u8>), (status = 404, body = ErrorEnvelope))
)]
pub async fn photo(State(state): State<AppState>, _: CurrentSupervisor, Path(id): Path<Uuid>) -> ApiResult<Response> {
    Ok(jpeg(state.app.photo(PhotoId(id)).await?))
}

/// Live ticket changes as Server-Sent Events. `ticket` carries a `TicketUpdate`; `resync` means
/// updates were dropped and the client should refetch.
#[utoipa::path(
    get, path = "/api/v1/admin/events", tag = "Tiket", security(("session" = [])),
    responses((status = 200, content_type = "text/event-stream", body = TicketUpdate))
)]
pub async fn events(
    State(state): State<AppState>,
    _: CurrentSupervisor,
) -> Sse<impl Stream<Item = Result<Event, Infallible>>> {
    let mut shutdown = state.shutdown.clone();
    let stream = BroadcastStream::new(state.updates.subscribe())
        .map(|message| {
            Ok(match message {
                Ok(update) => Event::default().event("ticket").json_data(update).unwrap_or_default(),
                Err(BroadcastStreamRecvError::Lagged(_)) => Event::default().event("resync").data("{}"),
            })
        })
        .take_until(async move {
            let _ = shutdown.wait_for(|stopping| *stopping).await;
        });
    Sse::new(stream).keep_alive(KeepAlive::default())
}

#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
pub struct RecapQuery {
    pub period: RecapPeriod,
    /// Any day inside the period (WIB). Weeks start on Monday.
    #[param(value_type = String, format = Date)]
    pub date: Date,
}

#[utoipa::path(
    get, path = "/api/v1/admin/recap", tag = "Rekap", security(("session" = [])),
    params(RecapQuery),
    responses((status = 200, body = Recap))
)]
pub async fn recap(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Query(q): Query<RecapQuery>,
) -> ApiResult<Json<Recap>> {
    Ok(Json(state.app.recap(q.period, q.date).await?))
}

/// The same recap as an Excel workbook (BR-27).
#[utoipa::path(
    get, path = "/api/v1/admin/recap/export", tag = "Rekap", security(("session" = [])),
    params(RecapQuery),
    responses((status = 200, content_type = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", body = Vec<u8>))
)]
pub async fn recap_export(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Query(q): Query<RecapQuery>,
) -> ApiResult<Response> {
    let (filename, bytes) = state.app.recap_workbook(q.period, q.date).await?;
    let disposition = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
        .unwrap_or(HeaderValue::from_static("attachment"));
    Ok((
        [
            (
                CONTENT_TYPE,
                HeaderValue::from_static("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
            ),
            (CONTENT_DISPOSITION, disposition),
        ],
        bytes,
    )
        .into_response())
}

#[derive(serde::Serialize, ToSchema)]
pub struct AreaDto {
    pub id: AreaId,
    pub name: String,
}

impl From<Area> for AreaDto {
    fn from(a: Area) -> Self {
        Self { id: a.id, name: a.name }
    }
}

#[derive(Deserialize, ToSchema)]
pub struct AreaRequest {
    pub name: String,
}

#[utoipa::path(get, path = "/api/v1/admin/areas", tag = "Data Master", security(("session" = [])), responses((status = 200, body = Vec<AreaDto>)))]
pub async fn areas(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<Vec<AreaDto>>> {
    Ok(Json(
        state.app.list_areas().await?.into_iter().map(Into::into).collect(),
    ))
}

#[utoipa::path(post, path = "/api/v1/admin/areas", tag = "Data Master", security(("session" = [])), request_body = AreaRequest, responses((status = 201, body = AreaDto), (status = 422, body = ErrorEnvelope)))]
pub async fn create_area(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Json(body): Json<AreaRequest>,
) -> ApiResult<(StatusCode, Json<AreaDto>)> {
    Ok((
        StatusCode::CREATED,
        Json(state.app.create_area(&body.name).await?.into()),
    ))
}

#[utoipa::path(put, path = "/api/v1/admin/areas/{id}", tag = "Data Master", security(("session" = [])), params(("id" = Uuid, Path)), request_body = AreaRequest, responses((status = 200, body = AreaDto)))]
pub async fn rename_area(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Path(id): Path<Uuid>,
    Json(body): Json<AreaRequest>,
) -> ApiResult<Json<AreaDto>> {
    Ok(Json(state.app.rename_area(AreaId(id), &body.name).await?.into()))
}

#[derive(serde::Serialize, ToSchema)]
pub struct ToiletDto {
    pub id: ToiletId,
    pub area_id: AreaId,
    pub building: String,
    pub floor: i16,
    pub kind: ToiletKind,
    pub label: String,
    pub is_active: bool,
    /// The URL encoded in the printed QR code.
    pub report_url: String,
}

impl ToiletDto {
    fn new(toilet: Toilet, state: &AppState) -> Self {
        Self {
            report_url: format!("{}/r/{}", state.app.config.public_base_url, toilet.qr_token),
            id: toilet.id,
            area_id: toilet.area_id,
            building: toilet.building,
            floor: toilet.floor,
            kind: toilet.kind,
            label: toilet.label,
            is_active: toilet.is_active,
        }
    }
}

#[derive(Deserialize, ToSchema)]
pub struct ToiletRequest {
    pub area_id: AreaId,
    pub building: String,
    pub floor: i16,
    pub kind: ToiletKind,
    pub label: String,
    #[serde(default = "active")]
    pub is_active: bool,
}

fn active() -> bool {
    true
}

impl ToiletRequest {
    fn details(&self) -> ToiletDetails {
        ToiletDetails {
            area_id: self.area_id,
            building: self.building.clone(),
            floor: self.floor,
            kind: self.kind,
            label: self.label.clone(),
        }
    }
}

#[utoipa::path(get, path = "/api/v1/admin/toilets", tag = "Data Master", security(("session" = [])), responses((status = 200, body = Vec<ToiletDto>)))]
pub async fn toilets(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<Vec<ToiletDto>>> {
    let toilets = state.app.list_toilets().await?;
    Ok(Json(toilets.into_iter().map(|t| ToiletDto::new(t, &state)).collect()))
}

#[utoipa::path(post, path = "/api/v1/admin/toilets", tag = "Data Master", security(("session" = [])), request_body = ToiletRequest, responses((status = 201, body = ToiletDto), (status = 422, body = ErrorEnvelope)))]
pub async fn create_toilet(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Json(body): Json<ToiletRequest>,
) -> ApiResult<(StatusCode, Json<ToiletDto>)> {
    let toilet = state.app.create_toilet(body.details()).await?;
    Ok((StatusCode::CREATED, Json(ToiletDto::new(toilet, &state))))
}

#[utoipa::path(put, path = "/api/v1/admin/toilets/{id}", tag = "Data Master", security(("session" = [])), params(("id" = Uuid, Path)), request_body = ToiletRequest, responses((status = 200, body = ToiletDto)))]
pub async fn update_toilet(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Path(id): Path<Uuid>,
    Json(body): Json<ToiletRequest>,
) -> ApiResult<Json<ToiletDto>> {
    let toilet = state
        .app
        .update_toilet(ToiletId(id), body.details(), body.is_active)
        .await?;
    Ok(Json(ToiletDto::new(toilet, &state)))
}

/// Issues a new QR token; previously printed codes stop working.
#[utoipa::path(post, path = "/api/v1/admin/toilets/{id}/rotate-qr", tag = "Data Master", security(("session" = [])), params(("id" = Uuid, Path)), responses((status = 200, body = ToiletDto)))]
pub async fn rotate_qr(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Path(id): Path<Uuid>,
) -> ApiResult<Json<ToiletDto>> {
    let toilet = state.app.rotate_toilet_qr(ToiletId(id)).await?;
    Ok(Json(ToiletDto::new(toilet, &state)))
}

#[derive(Deserialize, ToSchema)]
pub struct StaffRequest {
    pub name: String,
    /// Indonesian mobile number in any common form (0812…, +62812…).
    pub whatsapp: String,
    pub area_ids: Vec<AreaId>,
    #[serde(default = "active")]
    pub is_active: bool,
}

impl From<StaffRequest> for StaffInput {
    fn from(r: StaffRequest) -> Self {
        Self {
            name: r.name,
            whatsapp: r.whatsapp,
            area_ids: r.area_ids,
            is_active: r.is_active,
        }
    }
}

#[utoipa::path(get, path = "/api/v1/admin/staff", tag = "Data Master", security(("session" = [])), responses((status = 200, body = Vec<StaffView>)))]
pub async fn staff(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<Vec<StaffView>>> {
    Ok(Json(state.app.list_staff().await?))
}

#[utoipa::path(post, path = "/api/v1/admin/staff", tag = "Data Master", security(("session" = [])), request_body = StaffRequest, responses((status = 201, body = StaffView), (status = 422, body = ErrorEnvelope)))]
pub async fn create_staff(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Json(body): Json<StaffRequest>,
) -> ApiResult<(StatusCode, Json<StaffView>)> {
    Ok((StatusCode::CREATED, Json(state.app.create_staff(body.into()).await?)))
}

/// Edit or deactivate a staff member (BR-29: staff are never deleted).
#[utoipa::path(put, path = "/api/v1/admin/staff/{id}", tag = "Data Master", security(("session" = [])), params(("id" = Uuid, Path)), request_body = StaffRequest, responses((status = 200, body = StaffView)))]
pub async fn update_staff(
    State(state): State<AppState>,
    _: CurrentSupervisor,
    Path(id): Path<Uuid>,
    Json(body): Json<StaffRequest>,
) -> ApiResult<Json<StaffView>> {
    Ok(Json(state.app.update_staff(StaffId(id), body.into()).await?))
}

#[utoipa::path(get, path = "/api/v1/admin/settings", tag = "Pengaturan", security(("session" = [])), responses((status = 200, body = OperationalSettings)))]
pub async fn settings(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<OperationalSettings>> {
    Ok(Json(state.app.current_settings().await?))
}

/// Saves a new settings revision (BR-30); the previous ones stay in history.
#[utoipa::path(put, path = "/api/v1/admin/settings", tag = "Pengaturan", security(("session" = [])), request_body = OperationalSettings, responses((status = 200, body = OperationalSettings), (status = 422, body = ErrorEnvelope)))]
pub async fn update_settings(
    State(state): State<AppState>,
    me: CurrentSupervisor,
    Json(body): Json<OperationalSettings>,
) -> ApiResult<Json<OperationalSettings>> {
    Ok(Json(state.app.update_settings(body, me.profile.id).await?))
}

#[utoipa::path(get, path = "/api/v1/admin/whatsapp", tag = "Pengaturan", security(("session" = [])), responses((status = 200, body = WhatsAppSession), (status = 503, body = ErrorEnvelope)))]
pub async fn whatsapp(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<WhatsAppSession>> {
    Ok(Json(state.app.whatsapp_session().await?))
}

/// Starts the gateway session and registers the webhook; scan the returned QR with the campus phone.
#[utoipa::path(post, path = "/api/v1/admin/whatsapp/connect", tag = "Pengaturan", security(("session" = [])), responses((status = 200, body = WhatsAppSession), (status = 503, body = ErrorEnvelope)))]
pub async fn connect_whatsapp(State(state): State<AppState>, _: CurrentSupervisor) -> ApiResult<Json<WhatsAppSession>> {
    Ok(Json(state.app.connect_whatsapp().await?))
}
