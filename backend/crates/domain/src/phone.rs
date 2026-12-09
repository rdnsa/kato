use serde::{Deserialize, Serialize};

use crate::ValidationError;

/// A WhatsApp-capable phone number in international digits form, e.g. `6281234567890`.
///
/// Accepts the formats people actually type in Indonesia: `0812-3456-7890`, `+62 812 3456 7890`,
/// `812 3456 7890`, `6281234567890`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct PhoneNumber(String);

impl PhoneNumber {
    pub fn parse(input: &str) -> Result<Self, ValidationError> {
        let digits: String = input
            .chars()
            .filter(|c| !matches!(c, ' ' | '-' | '(' | ')' | '.' | '+'))
            .collect();
        if digits.is_empty() || !digits.chars().all(|c| c.is_ascii_digit()) {
            return Err(ValidationError::new("whatsapp", "nomor hanya boleh berisi angka"));
        }
        let international = if let Some(rest) = digits.strip_prefix('0') {
            format!("62{rest}")
        } else if digits.starts_with('8') {
            format!("62{digits}")
        } else {
            digits
        };
        if !(10..=15).contains(&international.len()) {
            return Err(ValidationError::new("whatsapp", "panjang nomor tidak valid"));
        }
        Ok(Self(international))
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    /// Chat id format used by WhatsApp Web based gateways.
    pub fn chat_id(&self) -> String {
        format!("{}@c.us", self.0)
    }
}

impl TryFrom<String> for PhoneNumber {
    type Error = ValidationError;

    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::parse(&value)
    }
}

impl From<PhoneNumber> for String {
    fn from(value: PhoneNumber) -> Self {
        value.0
    }
}

impl std::fmt::Display for PhoneNumber {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_indonesian_formats() {
        for input in ["0812-3456-7890", "+62 812 3456 7890", "812 3456 7890", "6281234567890"] {
            assert_eq!(PhoneNumber::parse(input).unwrap().as_str(), "6281234567890", "{input}");
        }
    }

    #[test]
    fn rejects_garbage() {
        assert!(PhoneNumber::parse("").is_err());
        assert!(PhoneNumber::parse("08abc").is_err());
        assert!(PhoneNumber::parse("0812").is_err());
    }

    #[test]
    fn builds_chat_id() {
        let phone = PhoneNumber::parse("081234567890").unwrap();
        assert_eq!(phone.chat_id(), "6281234567890@c.us");
    }
}
