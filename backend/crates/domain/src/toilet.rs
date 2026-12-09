use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::{AreaId, ToiletId, ValidationError};

/// A cleaning work area. Toilets belong to one area; staff cover one or more areas (BR-15).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Area {
    pub id: AreaId,
    pub name: String,
    pub created_at: OffsetDateTime,
}

impl Area {
    pub fn new(name: &str, now: OffsetDateTime) -> Result<Self, ValidationError> {
        Ok(Self {
            id: AreaId::new(),
            name: required_text("name", name, 80)?,
            created_at: now,
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum ToiletKind {
    Male,
    Female,
    Accessible,
    Guest,
    Unisex,
}

impl ToiletKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Male => "male",
            Self::Female => "female",
            Self::Accessible => "accessible",
            Self::Guest => "guest",
            Self::Unisex => "unisex",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "male" => Some(Self::Male),
            "female" => Some(Self::Female),
            "accessible" => Some(Self::Accessible),
            "guest" => Some(Self::Guest),
            "unisex" => Some(Self::Unisex),
            _ => None,
        }
    }

    pub fn label_id(self) -> &'static str {
        match self {
            Self::Male => "Laki-laki",
            Self::Female => "Perempuan",
            Self::Accessible => "Disabilitas",
            Self::Guest => "Tamu",
            Self::Unisex => "Gabungan",
        }
    }
}

/// A physical toilet with its printed QR code (BR-01: one QR per toilet).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Toilet {
    pub id: ToiletId,
    pub area_id: AreaId,
    pub building: String,
    pub floor: i16,
    pub kind: ToiletKind,
    pub label: String,
    pub qr_token: String,
    pub is_active: bool,
    pub created_at: OffsetDateTime,
}

/// Editable toilet fields, validated once for both create and update.
#[derive(Debug, Clone)]
pub struct ToiletDetails {
    pub area_id: AreaId,
    pub building: String,
    pub floor: i16,
    pub kind: ToiletKind,
    pub label: String,
}

impl ToiletDetails {
    pub fn validate(self) -> Result<Self, ValidationError> {
        if !(-5..=50).contains(&self.floor) {
            return Err(ValidationError::new("floor", "lantai di luar rentang wajar"));
        }
        Ok(Self {
            building: required_text("building", &self.building, 80)?,
            label: required_text("label", &self.label, 80)?,
            ..self
        })
    }
}

impl Toilet {
    /// `qr_token` comes from the caller because generating it needs a CSPRNG (infrastructure).
    pub fn new(details: ToiletDetails, qr_token: String, now: OffsetDateTime) -> Result<Self, ValidationError> {
        let details = details.validate()?;
        Ok(Self {
            id: ToiletId::new(),
            area_id: details.area_id,
            building: details.building,
            floor: details.floor,
            kind: details.kind,
            label: details.label,
            qr_token,
            is_active: true,
            created_at: now,
        })
    }

    pub fn update(&mut self, details: ToiletDetails) -> Result<(), ValidationError> {
        let details = details.validate()?;
        self.area_id = details.area_id;
        self.building = details.building;
        self.floor = details.floor;
        self.kind = details.kind;
        self.label = details.label;
        Ok(())
    }

    /// Human-readable location used in messages, e.g. "Gedung C · Lt 4 · Laki-laki · WC 2".
    /// The kind is part of it because a floor often has a men's and a women's "WC 1".
    pub fn location_label(&self) -> String {
        location_label(&self.building, self.floor, self.kind, &self.label)
    }
}

pub fn location_label(building: &str, floor: i16, kind: ToiletKind, label: &str) -> String {
    format!("{building} · Lt {floor} · {} · {label}", kind.label_id())
}

pub(crate) fn required_text(field: &'static str, value: &str, max_chars: usize) -> Result<String, ValidationError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(ValidationError::new(field, "wajib diisi"));
    }
    if trimmed.chars().count() > max_chars {
        return Err(ValidationError::new(field, format!("maksimal {max_chars} karakter")));
    }
    Ok(trimmed.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_kind_round_trips_and_shows_in_the_location() {
        for kind in [
            ToiletKind::Male,
            ToiletKind::Female,
            ToiletKind::Accessible,
            ToiletKind::Guest,
            ToiletKind::Unisex,
        ] {
            assert_eq!(ToiletKind::parse(kind.as_str()), Some(kind));
        }
        assert_eq!(
            location_label("Gedung C", 2, ToiletKind::Female, "WC 1"),
            "Gedung C · Lt 2 · Perempuan · WC 1"
        );
    }
}
