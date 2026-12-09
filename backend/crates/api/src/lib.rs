//! KATO HTTP API: Axum routes over the application use cases, plus the OpenAPI document.
//!
//! | Prefix                 | Who                         | Auth                    |
//! |------------------------|-----------------------------|-------------------------|
//! | `/api/v1/toilets`, `/api/v1/reports` | anonymous reporters | none, rate limited |
//! | `/api/v1/tasks/{token}` | cleaning staff from WhatsApp | signed link token     |
//! | `/api/v1/admin`        | supervisors                 | `kato_session` cookie   |
//! | `/api/v1/webhooks`     | OpenWA                      | HMAC signature          |
//!
//! Interactive docs are served at `/api/docs`, the raw document at `/api/openapi.json`.

pub mod config;
pub mod error;
pub mod routes;
pub mod state;

use std::time::Duration;

use axum::{
    Json, Router,
    extract::DefaultBodyLimit,
    http::{HeaderName, HeaderValue, StatusCode, header},
    routing::get,
};
use tower_http::{
    catch_panic::CatchPanicLayer,
    compression::CompressionLayer,
    request_id::{MakeRequestUuid, PropagateRequestIdLayer, SetRequestIdLayer},
    sensitive_headers::SetSensitiveRequestHeadersLayer,
    set_header::SetResponseHeaderLayer,
    timeout::TimeoutLayer,
    trace::TraceLayer,
};
use utoipa::{
    Modify, OpenApi,
    openapi::security::{ApiKey, ApiKeyValue, SecurityScheme},
};
use utoipa_axum::{router::OpenApiRouter, routes};
use utoipa_scalar::{Scalar, Servable};

use crate::{
    routes::{UPLOAD_LIMIT_BYTES, admin, health, public, webhooks},
    state::{AppState, SESSION_COOKIE},
};

#[derive(OpenApi)]
#[openapi(
    info(
        title = "KATO API",
        description = "Pelaporan kebersihan toilet kampus UPI Tasikmalaya: laporan anonim via QR, validasi AI, \
                       penugasan petugas lewat WhatsApp, dan dasbor supervisor."
    ),
    modifiers(&SessionCookie),
    tags(
        (name = "Pelapor", description = "Anonymous reporting from a toilet QR code"),
        (name = "Petugas", description = "Cleaning staff task link sent over WhatsApp"),
        (name = "Supervisor", description = "Supervisor authentication"),
        (name = "Tiket", description = "Ticket monitoring and reassignment"),
        (name = "Rekap", description = "Daily, weekly and monthly recaps"),
        (name = "Data Master", description = "Areas, toilets and staff"),
        (name = "Pengaturan", description = "Operational settings and WhatsApp link"),
        (name = "Integrasi", description = "Inbound webhooks"),
        (name = "Sistem", description = "Health checks"),
    )
)]
struct ApiDoc;

struct SessionCookie;

impl Modify for SessionCookie {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        openapi
            .components
            .get_or_insert_with(Default::default)
            .add_security_scheme(
                "session",
                SecurityScheme::ApiKey(ApiKey::Cookie(ApiKeyValue::new(SESSION_COOKIE))),
            );
    }
}

pub fn router(state: AppState) -> Router {
    let uploads = OpenApiRouter::new()
        .routes(routes!(public::submit_report))
        .routes(routes!(public::complete_task))
        .layer(DefaultBodyLimit::max(UPLOAD_LIMIT_BYTES));

    let (api, openapi) = OpenApiRouter::with_openapi(ApiDoc::openapi())
        .routes(routes!(health::health))
        .routes(routes!(health::ready))
        .routes(routes!(public::toilet))
        .routes(routes!(public::report_status))
        .routes(routes!(public::task))
        .routes(routes!(public::accept_task))
        .routes(routes!(public::task_photo))
        .routes(routes!(webhooks::openwa))
        .routes(routes!(admin::login))
        .routes(routes!(admin::register))
        .routes(routes!(admin::logout))
        .routes(routes!(admin::me))
        .routes(routes!(admin::summary))
        .routes(routes!(admin::tickets))
        .routes(routes!(admin::ticket))
        .routes(routes!(admin::reassign))
        .routes(routes!(admin::photo))
        .routes(routes!(admin::events))
        .routes(routes!(admin::recap))
        .routes(routes!(admin::recap_export))
        .routes(routes!(admin::areas, admin::create_area))
        .routes(routes!(admin::rename_area))
        .routes(routes!(admin::toilets, admin::create_toilet))
        .routes(routes!(admin::update_toilet))
        .routes(routes!(admin::rotate_qr))
        .routes(routes!(admin::staff, admin::create_staff))
        .routes(routes!(admin::update_staff))
        .routes(routes!(admin::settings, admin::update_settings))
        .routes(routes!(admin::whatsapp))
        .routes(routes!(admin::connect_whatsapp))
        .merge(uploads)
        .split_for_parts();

    let docs_json = openapi.clone();
    api.route("/api/openapi.json", get(move || async move { Json(docs_json) }))
        .merge(Scalar::with_url("/api/docs", openapi))
        .fallback(|| async { (StatusCode::NOT_FOUND, "not found") })
        .with_state(state)
        .layer(
            tower::ServiceBuilder::new()
                .layer(SetSensitiveRequestHeadersLayer::new([
                    header::COOKIE,
                    header::AUTHORIZATION,
                    HeaderName::from_static("x-openwa-signature"),
                ]))
                .layer(SetRequestIdLayer::x_request_id(MakeRequestUuid))
                .layer(TraceLayer::new_for_http())
                .layer(PropagateRequestIdLayer::x_request_id())
                .layer(CatchPanicLayer::new())
                .layer(TimeoutLayer::with_status_code(
                    StatusCode::REQUEST_TIMEOUT,
                    Duration::from_secs(120),
                ))
                .layer(CompressionLayer::new())
                // API responses are private unless a handler opts into caching (public toilet info).
                .layer(SetResponseHeaderLayer::if_not_present(
                    header::CACHE_CONTROL,
                    HeaderValue::from_static("no-store"),
                ))
                .layer(SetResponseHeaderLayer::overriding(
                    header::X_CONTENT_TYPE_OPTIONS,
                    HeaderValue::from_static("nosniff"),
                ))
                .layer(SetResponseHeaderLayer::overriding(
                    header::REFERRER_POLICY,
                    HeaderValue::from_static("no-referrer"),
                ))
                .layer(SetResponseHeaderLayer::overriding(
                    header::X_FRAME_OPTIONS,
                    HeaderValue::from_static("DENY"),
                )),
        )
}
