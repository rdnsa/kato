use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::{AreaId, PhoneNumber, StaffId, ValidationError, toilet::required_text};

/// A cleaning staff member. Staff never log in; they act through WhatsApp and a signed ticket link.
///
/// BR-29: staff with history are deactivated, never deleted.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Staff {
    pub id: StaffId,
    pub name: String,
    pub whatsapp: PhoneNumber,
    pub area_ids: Vec<AreaId>,
    pub is_active: bool,
    pub created_at: OffsetDateTime,
}

impl Staff {
    pub fn new(
        name: &str,
        whatsapp: &str,
        area_ids: Vec<AreaId>,
        now: OffsetDateTime,
    ) -> Result<Self, ValidationError> {
        Ok(Self {
            id: StaffId::new(),
            name: required_text("name", name, 80)?,
            whatsapp: PhoneNumber::parse(whatsapp)?,
            area_ids: validate_areas(area_ids)?,
            is_active: true,
            created_at: now,
        })
    }

    pub fn update(
        &mut self,
        name: &str,
        whatsapp: &str,
        area_ids: Vec<AreaId>,
        is_active: bool,
    ) -> Result<(), ValidationError> {
        self.name = required_text("name", name, 80)?;
        self.whatsapp = PhoneNumber::parse(whatsapp)?;
        self.area_ids = validate_areas(area_ids)?;
        self.is_active = is_active;
        Ok(())
    }

    pub fn covers(&self, area: AreaId) -> bool {
        self.is_active && self.area_ids.contains(&area)
    }
}

fn validate_areas(mut area_ids: Vec<AreaId>) -> Result<Vec<AreaId>, ValidationError> {
    area_ids.sort();
    area_ids.dedup();
    if area_ids.is_empty() {
        return Err(ValidationError::new("area_ids", "pilih minimal satu wilayah kerja"));
    }
    Ok(area_ids)
}
