use std::time::Duration;

use async_trait::async_trait;
use base64::{Engine as _, engine::general_purpose::STANDARD};
use kato_application::{
    AppError, AppResult,
    ports::{Mailer, OutgoingEmail},
};
use secrecy::{ExposeSecret, SecretString};
use serde_json::{Value, json};

pub const DEFAULT_BASE_URL: &str = "https://api.resend.com";

pub struct ResendConfig {
    pub api_key: SecretString,
    /// Verified sender, e.g. `KATO <laporan@kato.example.id>`.
    pub from: String,
    pub base_url: String,
}

pub struct ResendMailer {
    http: reqwest::Client,
    config: ResendConfig,
}

impl ResendMailer {
    pub fn new(config: ResendConfig) -> anyhow::Result<Self> {
        let http = reqwest::Client::builder().timeout(Duration::from_secs(30)).build()?;
        Ok(Self { http, config })
    }
}

#[async_trait]
impl Mailer for ResendMailer {
    async fn send(&self, email: OutgoingEmail) -> AppResult<()> {
        let body = json!({
            "from": self.config.from,
            "to": email.to.iter().map(|e| e.as_str()).collect::<Vec<_>>(),
            "subject": email.subject,
            "html": email.html,
            "attachments": email.attachments.iter().map(|a| json!({
                "filename": a.filename,
                "content": STANDARD.encode(&a.content),
            })).collect::<Vec<_>>(),
        });
        let response = self
            .http
            .post(format!("{}/emails", self.config.base_url))
            .bearer_auth(self.config.api_key.expose_secret())
            // Resend keeps the key for 24 hours, so a retried job does not mail the recap twice.
            .header("Idempotency-Key", &email.idempotency_key)
            .json(&body)
            .send()
            .await
            .map_err(|e| AppError::unavailable("email", e))?;
        let status = response.status();
        if status.is_success() {
            return Ok(());
        }
        let detail: Value = response.json().await.unwrap_or(Value::Null);
        Err(AppError::unavailable("email", format!("HTTP {status}: {detail}")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kato_application::ports::EmailAttachment;
    use kato_domain::Email;
    use wiremock::{
        Mock, MockServer, ResponseTemplate,
        matchers::{body_partial_json, header, method, path},
    };

    #[tokio::test]
    async fn sends_with_attachment_and_idempotency_key() {
        let server = MockServer::start().await;
        Mock::given(method("POST"))
            .and(path("/emails"))
            .and(header("authorization", "Bearer re_test"))
            .and(header("Idempotency-Key", "monthly-report-2026-11"))
            .and(body_partial_json(json!({
                "to": ["spv@example.ac.id"],
                "attachments": [{ "filename": "rekap.xlsx", "content": "AQID" }]
            })))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({ "id": "email-1" })))
            .expect(1)
            .mount(&server)
            .await;

        let mailer = ResendMailer::new(ResendConfig {
            api_key: SecretString::from("re_test"),
            from: "KATO <kato@example.ac.id>".to_owned(),
            base_url: server.uri(),
        })
        .unwrap();
        mailer
            .send(OutgoingEmail {
                to: vec![Email::parse("spv@example.ac.id").unwrap()],
                subject: "Rekap".to_owned(),
                html: "<p>Rekap</p>".to_owned(),
                attachments: vec![EmailAttachment {
                    filename: "rekap.xlsx".to_owned(),
                    content: vec![1, 2, 3],
                }],
                idempotency_key: "monthly-report-2026-11".to_owned(),
            })
            .await
            .unwrap();
    }
}
