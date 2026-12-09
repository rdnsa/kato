//! Redis adapter for the cache, supervisor sessions, rate limits and realtime ticket updates.
//! Cache and publish failures are logged and swallowed: Redis being down must never block a report.

use std::time::Duration;

use async_trait::async_trait;
use futures::StreamExt;
use kato_application::{
    AppError, AppResult,
    ports::{Cache, EventPublisher, RateDecision, RateLimiter, SessionStore, TicketUpdate},
};
use kato_domain::SupervisorId;
use redis::{Client, aio::ConnectionManager};
use sha2::{Digest, Sha256};
use tokio::sync::broadcast;
use tracing::{info, warn};
use uuid::Uuid;

use crate::security::random_token;

const PREFIX: &str = "kato:";
const TICKET_GENERATION_KEY: &str = "kato:ticket-generation";
const UPDATES_CHANNEL: &str = "kato:ticket-updates";
/// BR-05: supervisors are logged out after 30 idle minutes.
const SESSION_IDLE: Duration = Duration::from_secs(30 * 60);

#[derive(Clone)]
pub struct RedisStore {
    client: Client,
    conn: ConnectionManager,
}

impl RedisStore {
    pub async fn connect(url: &str) -> anyhow::Result<Self> {
        let client = Client::open(url)?;
        let conn = ConnectionManager::new(client.clone()).await?;
        Ok(Self { client, conn })
    }

    pub async fn ping(&self) -> anyhow::Result<()> {
        let _: String = redis::cmd("PING").query_async(&mut self.conn.clone()).await?;
        Ok(())
    }

    /// Relays published ticket updates into an in-process channel that SSE handlers subscribe to,
    /// reconnecting with a short pause whenever the subscription drops.
    pub fn spawn_update_relay(&self, sender: broadcast::Sender<TicketUpdate>) -> tokio::task::JoinHandle<()> {
        let client = self.client.clone();
        tokio::spawn(async move {
            loop {
                match client.get_async_pubsub().await {
                    Ok(mut pubsub) => {
                        if let Err(error) = pubsub.subscribe(UPDATES_CHANNEL).await {
                            warn!(%error, "redis subscribe failed");
                        } else {
                            info!("listening for ticket updates");
                            let mut messages = pubsub.on_message();
                            while let Some(message) = messages.next().await {
                                let Ok(payload) = message.get_payload::<String>() else {
                                    continue;
                                };
                                if let Ok(update) = serde_json::from_str::<TicketUpdate>(&payload) {
                                    // No SSE client connected is the normal idle case, not an error.
                                    let _ = sender.send(update);
                                }
                            }
                        }
                    }
                    Err(error) => warn!(%error, "redis pubsub connection failed"),
                }
                tokio::time::sleep(Duration::from_secs(2)).await;
            }
        })
    }

    fn conn(&self) -> ConnectionManager {
        self.conn.clone()
    }
}

fn unavailable(error: redis::RedisError) -> AppError {
    AppError::unavailable("redis", error.to_string())
}

/// Sessions are stored under a hash of the token so a Redis dump does not hand out live cookies.
fn session_key(token: &str) -> String {
    format!("{PREFIX}session:{}", hex::encode(Sha256::digest(token.as_bytes())))
}

#[async_trait]
impl Cache for RedisStore {
    async fn get(&self, key: &str) -> Option<serde_json::Value> {
        let result: redis::RedisResult<Option<String>> = redis::cmd("GET")
            .arg(format!("{PREFIX}{key}"))
            .query_async(&mut self.conn())
            .await;
        match result {
            Ok(value) => value.and_then(|v| serde_json::from_str(&v).ok()),
            Err(error) => {
                warn!(%error, key, "cache read failed");
                None
            }
        }
    }

    async fn set(&self, key: &str, value: &serde_json::Value, ttl: Duration) {
        let result: redis::RedisResult<()> = redis::cmd("SET")
            .arg(format!("{PREFIX}{key}"))
            .arg(value.to_string())
            .arg("EX")
            .arg(ttl.as_secs().max(1))
            .query_async(&mut self.conn())
            .await;
        if let Err(error) = result {
            warn!(%error, key, "cache write failed");
        }
    }

    async fn delete(&self, key: &str) {
        let result: redis::RedisResult<()> = redis::cmd("DEL")
            .arg(format!("{PREFIX}{key}"))
            .query_async(&mut self.conn())
            .await;
        if let Err(error) = result {
            warn!(%error, key, "cache delete failed");
        }
    }

    async fn ticket_generation(&self) -> u64 {
        let result: redis::RedisResult<Option<u64>> = redis::cmd("GET")
            .arg(TICKET_GENERATION_KEY)
            .query_async(&mut self.conn())
            .await;
        result
            .unwrap_or_else(|error| {
                warn!(%error, "ticket generation read failed");
                None
            })
            .unwrap_or(0)
    }

    async fn bump_ticket_generation(&self) {
        let result: redis::RedisResult<u64> = redis::cmd("INCR")
            .arg(TICKET_GENERATION_KEY)
            .query_async(&mut self.conn())
            .await;
        if let Err(error) = result {
            warn!(%error, "ticket generation bump failed");
        }
    }
}

#[async_trait]
impl SessionStore for RedisStore {
    async fn create(&self, supervisor: SupervisorId) -> AppResult<String> {
        let token = random_token();
        let _: () = redis::cmd("SET")
            .arg(session_key(&token))
            .arg(supervisor.0.to_string())
            .arg("EX")
            .arg(SESSION_IDLE.as_secs())
            .query_async(&mut self.conn())
            .await
            .map_err(unavailable)?;
        Ok(token)
    }

    async fn resolve(&self, token: &str) -> AppResult<Option<SupervisorId>> {
        let value: Option<String> = redis::cmd("GETEX")
            .arg(session_key(token))
            .arg("EX")
            .arg(SESSION_IDLE.as_secs())
            .query_async(&mut self.conn())
            .await
            .map_err(unavailable)?;
        Ok(value.and_then(|v| Uuid::parse_str(&v).ok()).map(SupervisorId))
    }

    async fn destroy(&self, token: &str) -> AppResult<()> {
        let _: () = redis::cmd("DEL")
            .arg(session_key(token))
            .query_async(&mut self.conn())
            .await
            .map_err(unavailable)?;
        Ok(())
    }
}

#[async_trait]
impl RateLimiter for RedisStore {
    /// Fixed window: the first hit creates the counter with the window as its TTL.
    async fn hit(&self, key: &str, limit: u32, window: Duration) -> AppResult<RateDecision> {
        let key = format!("{PREFIX}rate:{key}");
        let (count, ttl): (u64, i64) = redis::pipe()
            .atomic()
            .cmd("SET")
            .arg(&key)
            .arg(0)
            .arg("EX")
            .arg(window.as_secs().max(1))
            .arg("NX")
            .ignore()
            .cmd("INCR")
            .arg(&key)
            .cmd("TTL")
            .arg(&key)
            .query_async(&mut self.conn())
            .await
            .map_err(unavailable)?;
        let allowed = count <= u64::from(limit);
        Ok(RateDecision {
            allowed,
            retry_after_secs: if allowed { 0 } else { ttl.max(1).unsigned_abs() },
        })
    }
}

#[async_trait]
impl EventPublisher for RedisStore {
    async fn publish(&self, update: &TicketUpdate) {
        let Ok(payload) = serde_json::to_string(update) else {
            return;
        };
        let result: redis::RedisResult<i64> = redis::cmd("PUBLISH")
            .arg(UPDATES_CHANNEL)
            .arg(payload)
            .query_async(&mut self.conn())
            .await;
        if let Err(error) = result {
            warn!(%error, "ticket update publish failed");
        }
    }
}
