use std::sync::Arc;

use axum::{
    extract::FromRequestParts,
    http::{HeaderMap, HeaderName, request::Parts},
};
use axum_extra::extract::{
    CookieJar,
    cookie::{Cookie, SameSite},
};
use kato_application::{App, AppError, auth::SupervisorProfile, ports::TicketUpdate};
use kato_infrastructure::{openwa::OpenWaGateway, postgres::PgStore, redis_store::RedisStore};
use tokio::sync::{broadcast, watch};

use crate::error::ApiError;

pub const SESSION_COOKIE: &str = "kato_session";

#[derive(Clone)]
pub struct AppState {
    pub app: Arc<App>,
    pub whatsapp: Arc<OpenWaGateway>,
    pub db: PgStore,
    pub redis: RedisStore,
    pub updates: broadcast::Sender<TicketUpdate>,
    /// Flips to true on shutdown so long-lived SSE streams end and the server can drain.
    pub shutdown: watch::Receiver<bool>,
    pub cookie_secure: bool,
    pub client_ip_header: HeaderName,
}

impl AppState {
    pub fn client_ip(&self, headers: &HeaderMap) -> Option<String> {
        headers
            .get(&self.client_ip_header)
            .and_then(|v| v.to_str().ok())
            .map(|v| v.split(',').next().unwrap_or(v).trim().to_owned())
            .filter(|v| !v.is_empty())
    }

    /// HttpOnly + SameSite=Lax keeps the cookie away from scripts and cross-site form posts.
    pub fn session_cookie(&self, token: String) -> Cookie<'static> {
        Cookie::build((SESSION_COOKIE, token))
            .path("/api")
            .http_only(true)
            .secure(self.cookie_secure)
            .same_site(SameSite::Lax)
            .build()
    }

    pub fn expired_session_cookie(&self) -> Cookie<'static> {
        Cookie::build((SESSION_COOKIE, "")).path("/api").build()
    }
}

/// The logged-in supervisor; rejects the request with 401 otherwise.
pub struct CurrentSupervisor {
    pub profile: SupervisorProfile,
    pub session_token: String,
}

impl FromRequestParts<AppState> for CurrentSupervisor {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let token = jar
            .get(SESSION_COOKIE)
            .map(|c| c.value().to_owned())
            .filter(|t| !t.is_empty())
            .ok_or(AppError::Unauthorized)?;
        let profile = state.app.authenticate(&token).await?;
        Ok(Self {
            profile,
            session_token: token,
        })
    }
}
