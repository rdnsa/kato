//! Password hashing (Argon2id) and keyed signing/hashing (HMAC-SHA256).

use argon2::{
    Argon2,
    password_hash::{PasswordHasher as _, PasswordVerifier as _, phc::PasswordHash},
};
use async_trait::async_trait;
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, KeyInit, Mac};
use kato_application::{
    AppResult,
    ports::{Crypto, PasswordHasher},
};
use kato_domain::AssignmentId;
use secrecy::{ExposeSecret, SecretString};
use sha2::Sha256;
use subtle::ConstantTimeEq;
use tracing::warn;
use uuid::Uuid;

type HmacSha256 = Hmac<Sha256>;

/// 256 bits from the thread-local CSPRNG, URL-safe.
pub fn random_token() -> String {
    URL_SAFE_NO_PAD.encode(rand::random::<[u8; 32]>())
}

/// Argon2id with the crate defaults (19 MiB, 2 passes), the OWASP-recommended baseline.
pub struct Argon2Hasher;

#[async_trait]
impl PasswordHasher for Argon2Hasher {
    async fn hash(&self, password: &str) -> AppResult<String> {
        let password = password.to_owned();
        let hash = tokio::task::spawn_blocking(move || {
            Argon2::default()
                .hash_password(password.as_bytes())
                .map(|h| h.to_string())
        })
        .await
        .map_err(anyhow::Error::from)?
        .map_err(|e| anyhow::anyhow!("argon2 hash failed: {e}"))?;
        Ok(hash)
    }

    /// An unparsable stored hash counts as a mismatch, so a corrupt row can never log anyone in.
    async fn verify(&self, password: &str, hash: &str) -> AppResult<bool> {
        let password = password.to_owned();
        let hash = hash.to_owned();
        let matches = tokio::task::spawn_blocking(move || match PasswordHash::new(&hash) {
            Ok(parsed) => Argon2::default().verify_password(password.as_bytes(), &parsed).is_ok(),
            Err(error) => {
                warn!(%error, "stored password hash is not a valid PHC string");
                false
            }
        })
        .await
        .map_err(anyhow::Error::from)?;
        Ok(matches)
    }
}

/// Every derived value is domain-separated by a label so one secret can serve all purposes.
pub struct HmacCrypto {
    key: SecretString,
}

impl HmacCrypto {
    /// `secret` must be at least 32 bytes of randomness (`APP_SECRET`).
    pub fn new(secret: SecretString) -> anyhow::Result<Self> {
        anyhow::ensure!(
            secret.expose_secret().len() >= 32,
            "APP_SECRET must be at least 32 characters"
        );
        Ok(Self { key: secret })
    }

    fn mac(&self, label: &str, data: &[u8]) -> HmacSha256 {
        let mut mac =
            HmacSha256::new_from_slice(self.key.expose_secret().as_bytes()).expect("HMAC accepts any key length");
        mac.update(label.as_bytes());
        mac.update(&[0]);
        mac.update(data);
        mac
    }
}

/// Task links carry a 128-bit truncated MAC: plenty against guessing and short enough for WhatsApp.
const TASK_TAG_LEN: usize = 16;

impl Crypto for HmacCrypto {
    fn sign_task_link(&self, assignment: AssignmentId) -> String {
        let id = assignment.0.as_bytes();
        let tag = self.mac("task-link", id).finalize().into_bytes();
        format!(
            "{}.{}",
            URL_SAFE_NO_PAD.encode(id),
            URL_SAFE_NO_PAD.encode(&tag[..TASK_TAG_LEN])
        )
    }

    fn verify_task_link(&self, token: &str) -> Option<AssignmentId> {
        let (id, tag) = token.split_once('.')?;
        let id: [u8; 16] = URL_SAFE_NO_PAD.decode(id).ok()?.try_into().ok()?;
        let tag = URL_SAFE_NO_PAD.decode(tag).ok()?;
        self.mac("task-link", &id).verify_truncated_left(&tag).ok()?;
        (tag.len() == TASK_TAG_LEN).then(|| AssignmentId(Uuid::from_bytes(id)))
    }

    fn fingerprint(&self, value: &str) -> String {
        hex::encode(self.mac("device", value.as_bytes()).finalize().into_bytes())
    }

    fn random_token(&self) -> String {
        random_token()
    }

    fn constant_time_eq(&self, a: &str, b: &str) -> bool {
        a.as_bytes().ct_eq(b.as_bytes()).into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn crypto() -> HmacCrypto {
        HmacCrypto::new(SecretString::from("x".repeat(40))).unwrap()
    }

    #[test]
    fn task_link_round_trips_and_rejects_tampering() {
        let c = crypto();
        let id = AssignmentId::new();
        let token = c.sign_task_link(id);
        assert_eq!(c.verify_task_link(&token), Some(id));

        let other = c.sign_task_link(AssignmentId::new());
        let forged = format!(
            "{}.{}",
            token.split('.').next().unwrap(),
            other.split('.').nth(1).unwrap()
        );
        assert_eq!(c.verify_task_link(&forged), None);
        assert_eq!(c.verify_task_link(&token[..token.len() - 2]), None);
        assert_eq!(c.verify_task_link("garbage"), None);
    }

    #[test]
    fn short_secret_is_refused() {
        assert!(HmacCrypto::new(SecretString::from("short")).is_err());
    }

    #[tokio::test]
    async fn argon2_verifies_and_treats_garbage_as_mismatch() {
        let hasher = Argon2Hasher;
        let hash = hasher.hash("correct horse battery").await.unwrap();
        assert!(hash.starts_with("$argon2id$"));
        assert!(hasher.verify("correct horse battery", &hash).await.unwrap());
        assert!(!hasher.verify("wrong", &hash).await.unwrap());
        assert!(!hasher.verify("anything", "not-a-hash").await.unwrap());
    }

    #[test]
    fn login_dummy_hash_is_a_valid_phc_string() {
        // Mirrors `DUMMY_ARGON2_HASH` in the application's auth module; login timing depends on it parsing.
        let dummy = "$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Cg9h0bvHxtd1mE3vYwqHOpvRvK1OhYIAZf0ugJ6tTdA";
        assert!(PasswordHash::new(dummy).is_ok());
    }
}
