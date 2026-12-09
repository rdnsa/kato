//! Runtime configuration, read from environment variables (and `.env` in development).
//! See `deploy/.env.example` for every variable with a description.

use secrecy::SecretString;
use serde::Deserialize;

#[derive(Deserialize)]
pub struct Config {
    pub database_url: String,
    #[serde(default = "defaults::database_max_connections")]
    pub database_max_connections: u32,
    pub redis_url: String,
    /// At least 32 random characters; signs task links and hashes device ids.
    pub app_secret: SecretString,
    /// Origin of the web app, used in WhatsApp links and QR codes.
    pub public_base_url: String,
    #[serde(default = "defaults::bind_addr")]
    pub bind_addr: String,
    #[serde(default = "defaults::photo_dir")]
    pub photo_dir: String,

    /// Comma-separated, in fallback order: key 2 is used only while key 1 is rate limited, and so on.
    pub gemini_api_keys: Vec<SecretString>,
    #[serde(default = "defaults::gemini_model")]
    pub gemini_model: String,

    #[serde(default = "defaults::openwa_url")]
    pub openwa_url: String,
    pub openwa_api_key: SecretString,
    #[serde(default = "defaults::openwa_session")]
    pub openwa_session: String,
    #[serde(default = "defaults::openwa_webhook_url")]
    pub openwa_webhook_url: String,
    pub openwa_webhook_secret: SecretString,

    pub resend_api_key: SecretString,
    /// Verified sender such as `KATO <laporan@kato.example.id>`.
    pub mail_from: String,

    /// Empty or unset disables supervisor self-registration.
    #[serde(default)]
    pub supervisor_signup_code: Option<String>,
    /// Turn off only for plain-HTTP local development.
    #[serde(default = "defaults::yes")]
    pub cookie_secure: bool,
    /// Header carrying the real client IP. Cloudflare sets `CF-Connecting-IP`.
    #[serde(default = "defaults::client_ip_header")]
    pub client_ip_header: String,
    #[serde(default = "defaults::job_workers")]
    pub job_workers: usize,
    #[serde(default)]
    pub log_format: LogFormat,
}

#[derive(Deserialize, Default, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum LogFormat {
    #[default]
    Json,
    Pretty,
}

impl Config {
    pub fn from_env() -> anyhow::Result<Self> {
        let mut config: Self = envy::from_env()?;
        config.public_base_url = config.public_base_url.trim_end_matches('/').to_owned();
        config.supervisor_signup_code = config.supervisor_signup_code.filter(|code| !code.trim().is_empty());
        anyhow::ensure!(
            !config.gemini_api_keys.is_empty(),
            "GEMINI_API_KEYS needs at least one key"
        );
        Ok(config)
    }
}

mod defaults {
    pub fn database_max_connections() -> u32 {
        10
    }
    pub fn bind_addr() -> String {
        "0.0.0.0:8080".to_owned()
    }
    pub fn photo_dir() -> String {
        "/data/photos".to_owned()
    }
    pub fn gemini_model() -> String {
        "gemini-3.5-flash".to_owned()
    }
    pub fn openwa_url() -> String {
        "http://openwa:2785".to_owned()
    }
    pub fn openwa_session() -> String {
        "kato".to_owned()
    }
    pub fn openwa_webhook_url() -> String {
        "http://api:8080/api/v1/webhooks/openwa".to_owned()
    }
    pub fn yes() -> bool {
        true
    }
    pub fn client_ip_header() -> String {
        "cf-connecting-ip".to_owned()
    }
    pub fn job_workers() -> usize {
        4
    }
}
