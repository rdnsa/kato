//! Supervisor registration, login and sessions (FR-13, BR-05, BR-06).

use std::time::Duration;

use kato_domain::{Email, Supervisor, SupervisorId, ValidationError};
use serde::{Deserialize, Serialize};

use crate::{App, AppError, AppResult};

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct RegisterSupervisor {
    pub name: String,
    pub email: String,
    pub whatsapp: String,
    pub password: String,
    /// Shared code from the system administrator; keeps strangers out of the dashboard.
    pub signup_code: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct SupervisorProfile {
    pub id: SupervisorId,
    pub name: String,
    pub email: String,
    pub whatsapp: String,
}

impl From<Supervisor> for SupervisorProfile {
    fn from(s: Supervisor) -> Self {
        Self {
            id: s.id,
            name: s.name,
            email: s.email.as_str().to_owned(),
            whatsapp: s.whatsapp.to_string(),
        }
    }
}

pub struct LoginOutcome {
    pub session_token: String,
    pub supervisor: SupervisorProfile,
}

const LOGIN_WINDOW: Duration = Duration::from_secs(15 * 60);
const LOGIN_ATTEMPTS_PER_EMAIL: u32 = 10;
const LOGIN_ATTEMPTS_PER_IP: u32 = 30;

impl App {
    pub async fn register_supervisor(&self, input: RegisterSupervisor) -> AppResult<SupervisorProfile> {
        let Some(expected) = &self.config.supervisor_signup_code else {
            return Err(AppError::NotFound("registration"));
        };
        if !self.crypto.constant_time_eq(input.signup_code.trim(), expected) {
            return Err(ValidationError::new("signup_code", "kode pendaftaran salah").into());
        }
        let email = Email::parse(&input.email)?;
        Supervisor::validate_password(&input.password)?;
        let hash = self.passwords.hash(&input.password).await?;
        let supervisor = Supervisor::new(&input.name, email, &input.whatsapp, hash, self.now())?;
        self.supervisors.insert(&supervisor).await?;
        Ok(supervisor.into())
    }

    pub async fn login(&self, email: &str, password: &str, client_ip: Option<&str>) -> AppResult<LoginOutcome> {
        let invalid = || ValidationError::new("credentials", "Email atau kata sandi tidak cocok");
        let email = Email::parse(email).map_err(|_| invalid())?;
        self.throttle_login(
            &format!("login:email:{}", self.crypto.fingerprint(email.as_str())),
            LOGIN_ATTEMPTS_PER_EMAIL,
        )
        .await?;
        if let Some(ip) = client_ip {
            self.throttle_login(&format!("login:ip:{ip}"), LOGIN_ATTEMPTS_PER_IP)
                .await?;
        }

        let supervisor = self.supervisors.find_by_email(&email).await?;
        // Verify against a dummy hash when the account is missing so timing does not reveal it.
        let hash = supervisor
            .as_ref()
            .map_or(DUMMY_ARGON2_HASH, |s| s.password_hash.as_str());
        let matches = self.passwords.verify(password, hash).await?;
        let Some(supervisor) = supervisor.filter(|_| matches) else {
            return Err(invalid().into());
        };
        let session_token = self.sessions.create(supervisor.id).await?;
        Ok(LoginOutcome {
            session_token,
            supervisor: supervisor.into(),
        })
    }

    /// Resolves a session cookie and slides its idle timeout.
    pub async fn authenticate(&self, session_token: &str) -> AppResult<SupervisorProfile> {
        let id = self
            .sessions
            .resolve(session_token)
            .await?
            .ok_or(AppError::Unauthorized)?;
        let supervisor = self.supervisors.find(id).await?.ok_or(AppError::Unauthorized)?;
        Ok(supervisor.into())
    }

    pub async fn logout(&self, session_token: &str) -> AppResult<()> {
        self.sessions.destroy(session_token).await
    }

    async fn throttle_login(&self, key: &str, limit: u32) -> AppResult<()> {
        let decision = self.rate_limiter.hit(key, limit, LOGIN_WINDOW).await?;
        if decision.allowed {
            Ok(())
        } else {
            Err(AppError::RateLimited {
                retry_after_secs: decision.retry_after_secs,
            })
        }
    }
}

/// Argon2id hash of a random string nobody knows.
const DUMMY_ARGON2_HASH: &str =
    "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Cg9h0bvHxtd1mE3vYwqHOpvRvK1OhYIAZf0ugJ6tTdA";
