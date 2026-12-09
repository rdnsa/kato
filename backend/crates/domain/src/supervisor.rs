use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::{PhoneNumber, SupervisorId, ValidationError, toilet::required_text};

/// Lower-cased e-mail address with a minimal shape check; deliverability is proven by sending.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct Email(String);

impl Email {
    pub fn parse(input: &str) -> Result<Self, ValidationError> {
        let value = input.trim().to_lowercase();
        let valid = value.len() <= 254
            && value.split_once('@').is_some_and(|(local, domain)| {
                !local.is_empty() && domain.contains('.') && !domain.starts_with('.') && !domain.ends_with('.')
            })
            && !value.chars().any(char::is_whitespace);
        if !valid {
            return Err(ValidationError::new("email", "format email tidak valid"));
        }
        Ok(Self(value))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl TryFrom<String> for Email {
    type Error = ValidationError;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::parse(&value)
    }
}

impl From<Email> for String {
    fn from(value: Email) -> Self {
        value.0
    }
}

/// A supervisor account (D3 in the proposal). Only supervisors log in (BR-05, BR-06).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Supervisor {
    pub id: SupervisorId,
    pub name: String,
    pub email: Email,
    pub whatsapp: PhoneNumber,
    pub password_hash: String,
    pub created_at: OffsetDateTime,
}

impl Supervisor {
    pub fn new(
        name: &str,
        email: Email,
        whatsapp: &str,
        password_hash: String,
        now: OffsetDateTime,
    ) -> Result<Self, ValidationError> {
        Ok(Self {
            id: SupervisorId::new(),
            name: required_text("name", name, 80)?,
            email,
            whatsapp: PhoneNumber::parse(whatsapp)?,
            password_hash,
            created_at: now,
        })
    }

    /// Length over composition rules, per NIST SP 800-63B.
    pub fn validate_password(password: &str) -> Result<(), ValidationError> {
        let chars = password.chars().count();
        if chars < 10 {
            return Err(ValidationError::new("password", "minimal 10 karakter"));
        }
        if chars > 128 {
            return Err(ValidationError::new("password", "maksimal 128 karakter"));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn email_is_normalized_and_checked() {
        assert_eq!(Email::parse("  Sup@UPI.edu ").unwrap().as_str(), "sup@upi.edu");
        for bad in ["", "no-at", "a@b", "a b@upi.edu", "@upi.edu", "a@.edu"] {
            assert!(Email::parse(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn password_length_rule() {
        assert!(Supervisor::validate_password("short").is_err());
        assert!(Supervisor::validate_password("long enough pass").is_ok());
    }
}
