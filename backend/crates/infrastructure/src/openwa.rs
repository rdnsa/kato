//! WhatsApp through a self-hosted OpenWA gateway (Baileys engine).
//!
//! Sends use OpenWA's `Idempotency-Key` header, so a job retried after a timeout never messages a
//! staff member twice. Poll votes come back through the `poll.vote` webhook, signed with
//! `X-OpenWA-Signature: sha256=<hex HMAC of the raw body>`.

use std::time::Duration;

use async_trait::async_trait;
use hmac::{Hmac, KeyInit, Mac};
use kato_application::{
    AppError, AppResult,
    dispatch::PollVote,
    ports::{WhatsAppGateway, WhatsAppSession},
};
use kato_domain::PhoneNumber;
use reqwest::{Method, StatusCode};
use secrecy::{ExposeSecret, SecretString};
use serde_json::{Value, json};
use sha2::Sha256;
use tokio::sync::Mutex;

pub struct OpenWaConfig {
    pub base_url: String,
    pub api_key: SecretString,
    pub session_name: String,
    /// Where OpenWA posts events, e.g. `http://api:8080/api/v1/webhooks/openwa` on the compose network.
    pub webhook_url: String,
    pub webhook_secret: SecretString,
}

pub struct OpenWaGateway {
    http: reqwest::Client,
    config: OpenWaConfig,
    session_id: Mutex<Option<String>>,
}

/// Engines spell message ids differently (`true_628…@c.us_3EB0…` vs `3EB0…`); the last segment is shared.
pub fn raw_message_id(id: &str) -> String {
    id.rsplit('_').next().unwrap_or(id).to_owned()
}

/// Returns the vote when the webhook body is a `poll.vote` event; other events yield `None`.
pub fn parse_poll_vote(body: &[u8]) -> Option<PollVote> {
    let envelope: Value = serde_json::from_slice(body).ok()?;
    if envelope.get("event").and_then(Value::as_str) != Some("poll.vote") {
        return None;
    }
    let data = envelope.get("data")?;
    Some(PollVote {
        poll_message_id: raw_message_id(data.get("pollMessageId")?.as_str()?),
        voter: data.get("voterId")?.as_str()?.to_owned(),
        selected: data
            .get("selectedOptions")?
            .as_array()?
            .iter()
            .filter_map(|o| o.as_str().map(str::to_owned))
            .collect(),
    })
}

impl OpenWaGateway {
    pub fn new(config: OpenWaConfig) -> anyhow::Result<Self> {
        anyhow::ensure!(
            config.webhook_secret.expose_secret().len() >= 16,
            "OPENWA_WEBHOOK_SECRET must be at least 16 characters"
        );
        let http = reqwest::Client::builder().timeout(Duration::from_secs(30)).build()?;
        Ok(Self {
            http,
            config,
            session_id: Mutex::new(None),
        })
    }

    pub fn verify_signature(&self, body: &[u8], signature_header: Option<&str>) -> bool {
        let Some(signature) = signature_header
            .and_then(|h| h.strip_prefix("sha256="))
            .and_then(|h| hex::decode(h).ok())
        else {
            return false;
        };
        let mut mac = Hmac::<Sha256>::new_from_slice(self.config.webhook_secret.expose_secret().as_bytes())
            .expect("HMAC accepts any key length");
        mac.update(body);
        mac.verify_slice(&signature).is_ok()
    }

    async fn send(
        &self,
        method: Method,
        url: String,
        body: Option<&Value>,
        idempotency_key: Option<&str>,
    ) -> AppResult<(StatusCode, Value)> {
        let mut request = self
            .http
            .request(method, url)
            .header("X-API-Key", self.config.api_key.expose_secret());
        if let Some(body) = body {
            request = request.json(body);
        }
        if let Some(key) = idempotency_key {
            request = request.header("Idempotency-Key", key);
        }
        let response = request.send().await.map_err(|e| AppError::unavailable("whatsapp", e))?;
        let status = response.status();
        Ok((status, response.json().await.unwrap_or(Value::Null)))
    }

    /// Finds the configured session by name, creating it on first use.
    async fn session_id(&self) -> AppResult<String> {
        let mut cached = self.session_id.lock().await;
        if let Some(id) = cached.as_ref() {
            return Ok(id.clone());
        }
        let base = &self.config.base_url;
        let (status, found) = self
            .send(
                Method::GET,
                format!("{base}/api/sessions?name={}", self.config.session_name),
                None,
                None,
            )
            .await?;
        let existing = found
            .as_array()
            .and_then(|list| list.first())
            .and_then(|s| s.get("id"))
            .and_then(Value::as_str);
        let id = match existing {
            Some(id) if status.is_success() => id.to_owned(),
            _ => {
                let (status, created) = self
                    .send(
                        Method::POST,
                        format!("{base}/api/sessions"),
                        Some(&json!({ "name": self.config.session_name })),
                        None,
                    )
                    .await?;
                created
                    .get("id")
                    .and_then(Value::as_str)
                    .filter(|_| status.is_success())
                    .ok_or_else(|| {
                        AppError::unavailable("whatsapp", format!("cannot create session: HTTP {status} {created}"))
                    })?
                    .to_owned()
            }
        };
        *cached = Some(id.clone());
        Ok(id)
    }

    async fn session_call(
        &self,
        method: Method,
        suffix: &str,
        body: Option<&Value>,
        idempotency_key: Option<&str>,
    ) -> AppResult<(StatusCode, Value)> {
        let id = self.session_id().await?;
        let url = format!("{}/api/sessions/{id}{suffix}", self.config.base_url);
        let (status, payload) = self.send(method, url, body, idempotency_key).await?;
        if status == StatusCode::NOT_FOUND && suffix.is_empty() {
            // The session was deleted in the OpenWA dashboard; look it up again next time.
            *self.session_id.lock().await = None;
        }
        Ok((status, payload))
    }

    async fn send_message(&self, kind: &str, body: Value, idempotency_key: &str) -> AppResult<String> {
        let (status, payload) = self
            .session_call(
                Method::POST,
                &format!("/messages/{kind}"),
                Some(&body),
                Some(idempotency_key),
            )
            .await?;
        if !status.is_success() {
            return Err(AppError::unavailable(
                "whatsapp",
                format!("{kind} failed: HTTP {status} {payload}"),
            ));
        }
        payload
            .get("messageId")
            .and_then(Value::as_str)
            .map(raw_message_id)
            .ok_or_else(|| AppError::unavailable("whatsapp", format!("{kind} answered without messageId")))
    }
}

#[async_trait]
impl WhatsAppGateway for OpenWaGateway {
    async fn send_text(&self, to: &PhoneNumber, text: &str, idempotency_key: &str) -> AppResult<String> {
        self.send_message(
            "send-text",
            json!({ "chatId": to.chat_id(), "text": text }),
            idempotency_key,
        )
        .await
    }

    async fn send_poll(
        &self,
        to: &PhoneNumber,
        question: &str,
        options: &[String],
        idempotency_key: &str,
    ) -> AppResult<String> {
        let body = json!({ "chatId": to.chat_id(), "name": question, "options": options });
        self.send_message("send-poll", body, idempotency_key).await
    }

    async fn session(&self) -> AppResult<WhatsAppSession> {
        let (status, payload) = self.session_call(Method::GET, "", None, None).await?;
        if !status.is_success() {
            return Err(AppError::unavailable(
                "whatsapp",
                format!("session status: HTTP {status}"),
            ));
        }
        let state = payload
            .get("status")
            .and_then(Value::as_str)
            .unwrap_or("unknown")
            .to_owned();
        let qr = if state == "qr_ready" {
            let (_, qr) = self.session_call(Method::GET, "/qr", None, None).await?;
            qr.get("qrCode").and_then(Value::as_str).map(str::to_owned)
        } else {
            None
        };
        Ok(WhatsAppSession {
            status: state,
            phone: payload.get("phone").and_then(Value::as_str).map(str::to_owned),
            qr,
        })
    }

    async fn connect(&self) -> AppResult<WhatsAppSession> {
        let (status, payload) = self.session_call(Method::GET, "/webhooks", None, None).await?;
        let registered = payload.as_array().is_some_and(|hooks| {
            hooks
                .iter()
                .any(|h| h.get("url").and_then(Value::as_str) == Some(&self.config.webhook_url))
        });
        if status.is_success() && !registered {
            let hook = json!({
                "url": self.config.webhook_url,
                "events": ["poll.vote"],
                "secret": self.config.webhook_secret.expose_secret(),
            });
            let (status, payload) = self.session_call(Method::POST, "/webhooks", Some(&hook), None).await?;
            if !status.is_success() {
                return Err(AppError::unavailable(
                    "whatsapp",
                    format!("webhook registration failed: HTTP {status} {payload}"),
                ));
            }
        }
        let (status, payload) = self.session_call(Method::POST, "/start", None, None).await?;
        // 409 means the session is already running, which is what we want.
        if !status.is_success() && status != StatusCode::CONFLICT {
            return Err(AppError::unavailable(
                "whatsapp",
                format!("session start failed: HTTP {status} {payload}"),
            ));
        }
        self.session().await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::{
        Mock, MockServer, ResponseTemplate,
        matchers::{body_partial_json, header, method, path, query_param},
    };

    fn gateway(base_url: String) -> OpenWaGateway {
        OpenWaGateway::new(OpenWaConfig {
            base_url,
            api_key: SecretString::from("api-key"),
            session_name: "kato".to_owned(),
            webhook_url: "http://api:8080/api/v1/webhooks/openwa".to_owned(),
            webhook_secret: SecretString::from("0123456789abcdef"),
        })
        .unwrap()
    }

    #[test]
    fn verifies_signature_over_raw_body() {
        let gw = gateway("http://unused".to_owned());
        let body = br#"{"event":"poll.vote"}"#;
        let mut mac = Hmac::<Sha256>::new_from_slice(b"0123456789abcdef").unwrap();
        mac.update(body);
        let header = format!("sha256={}", hex::encode(mac.finalize().into_bytes()));
        assert!(gw.verify_signature(body, Some(&header)));
        assert!(!gw.verify_signature(b"tampered", Some(&header)));
        assert!(!gw.verify_signature(body, None));
        assert!(!gw.verify_signature(body, Some("sha256=zz")));
    }

    #[test]
    fn parses_poll_votes_and_ignores_other_events() {
        let vote = br#"{"event":"poll.vote","sessionId":"s","data":{"sessionId":"s",
            "pollMessageId":"true_628123@c.us_3EB0AA","chatId":"628123@c.us","voterId":"628123@c.us",
            "selectedOptions":["Saya Kerjakan"],"timestamp":1,"timestampMs":1000}}"#;
        let parsed = parse_poll_vote(vote).unwrap();
        assert_eq!(parsed.poll_message_id, "3EB0AA");
        assert_eq!(parsed.voter, "628123@c.us");
        assert_eq!(parsed.selected, vec!["Saya Kerjakan"]);
        assert!(parse_poll_vote(br#"{"event":"message.received","data":{}}"#).is_none());
        assert!(parse_poll_vote(b"not json").is_none());
    }

    #[tokio::test]
    async fn creates_session_once_and_sends_poll_with_idempotency_key() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/api/sessions"))
            .and(query_param("name", "kato"))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!([])))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/api/sessions"))
            .respond_with(ResponseTemplate::new(201).set_body_json(json!({ "id": "sess-1", "status": "created" })))
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(method("POST"))
            .and(path("/api/sessions/sess-1/messages/send-poll"))
            .and(header("X-API-Key", "api-key"))
            .and(header("Idempotency-Key", "assign-1-poll"))
            .and(body_partial_json(
                json!({ "chatId": "628123456789@c.us", "options": ["A", "B"] }),
            ))
            .respond_with(
                ResponseTemplate::new(201)
                    .set_body_json(json!({ "messageId": "true_628123456789@c.us_3EB0XYZ", "timestamp": 1 })),
            )
            .expect(2)
            .mount(&server)
            .await;

        let gw = gateway(server.uri());
        let to = PhoneNumber::parse("08123456789").unwrap();
        let options = ["A".to_owned(), "B".to_owned()];
        for _ in 0..2 {
            let id = gw.send_poll(&to, "Siap?", &options, "assign-1-poll").await.unwrap();
            assert_eq!(id, "3EB0XYZ");
        }
    }
}
