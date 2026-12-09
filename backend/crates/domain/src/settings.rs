use serde::{Deserialize, Serialize};

use crate::ValidationError;

/// Operational parameters supervisors can change without a deploy (BR-30, NFR maintainability).
///
/// Every save is stored as a new revision, and running tickets keep the values they started with
/// (e.g. an assignment's deadline is fixed when the notification is sent).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct OperationalSettings {
    /// BR-17: minutes a PIC has to press "Saya Kerjakan" before escalation.
    pub response_timeout_minutes: u32,
    /// BR-08: minimum report description length after trimming.
    pub min_description_chars: u32,
    /// BR-31: reports a single device may submit per hour.
    pub reports_per_device_per_hour: u32,
    /// Recaps flag a toilet as problematic at this many reports in the period.
    pub problem_toilet_threshold: u32,
    /// BR-28: day of month (1-28) and hour (WIB) the monthly recap e-mail goes out.
    pub monthly_report_day: u8,
    pub monthly_report_hour: u8,
    pub templates: MessageTemplates,
}

/// WhatsApp message bodies. Placeholders in braces are filled by the application layer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct MessageTemplates {
    /// Placeholders: {ticket} {location} {issues} {task} {link} {minutes}
    pub assignment: String,
    /// Placeholders: {ticket} {location} {task} {link}
    pub accepted: String,
    /// Placeholders: {ticket} {location} {issues} {reason} {staff} {staff_phone} {link}
    pub escalation: String,
}

impl Default for OperationalSettings {
    fn default() -> Self {
        Self {
            response_timeout_minutes: 10,
            min_description_chars: 15,
            reports_per_device_per_hour: 5,
            problem_toilet_threshold: 5,
            monthly_report_day: 1,
            monthly_report_hour: 7,
            templates: MessageTemplates::default(),
        }
    }
}

impl Default for MessageTemplates {
    fn default() -> Self {
        Self {
            assignment: "*Tugas kebersihan baru* ({ticket})\n\n\
                📍 {location}\n\
                ⚠️ Masalah: {issues}\n\n\
                *Saran tugas:*\n{task}\n\n\
                Detail tiket: {link}\n\n\
                Pilih *Saya Kerjakan* pada polling di bawah dalam {minutes} menit."
                .into(),
            accepted: "Terima kasih, tugas {ticket} tercatat sedang Anda kerjakan.\n\n\
                📍 {location}\n\
                {task}\n\n\
                Setelah selesai, buka tautan ini dan ambil foto bukti langsung dengan kamera:\n{link}"
                .into(),
            escalation: "*Eskalasi tiket {ticket}*\n\n\
                📍 {location}\n\
                ⚠️ Masalah: {issues}\n\
                Alasan: {reason}\n\
                PIC: {staff} {staff_phone}\n\n\
                Dashboard: {link}\n\n\
                Pilih petugas pada polling di bawah untuk meneruskan tugas."
                .into(),
        }
    }
}

impl OperationalSettings {
    pub fn validate(self) -> Result<Self, ValidationError> {
        check_range("response_timeout_minutes", self.response_timeout_minutes, 1, 120)?;
        check_range("min_description_chars", self.min_description_chars, 5, 200)?;
        check_range("reports_per_device_per_hour", self.reports_per_device_per_hour, 1, 100)?;
        check_range("problem_toilet_threshold", self.problem_toilet_threshold, 1, 1000)?;
        check_range("monthly_report_day", self.monthly_report_day.into(), 1, 28)?;
        check_range("monthly_report_hour", self.monthly_report_hour.into(), 0, 23)?;
        for (field, body) in [
            ("templates.assignment", &self.templates.assignment),
            ("templates.accepted", &self.templates.accepted),
            ("templates.escalation", &self.templates.escalation),
        ] {
            if body.trim().is_empty() || body.chars().count() > 2000 {
                return Err(ValidationError::new(field, "wajib diisi, maksimal 2000 karakter"));
            }
            if !body.contains("{link}") {
                return Err(ValidationError::new(field, "harus memuat {link}"));
            }
        }
        Ok(self)
    }
}

fn check_range(field: &'static str, value: u32, min: u32, max: u32) -> Result<(), ValidationError> {
    if (min..=max).contains(&value) {
        Ok(())
    } else {
        Err(ValidationError::new(field, format!("harus di antara {min} dan {max}")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_follow_the_proposal_and_validate() {
        let settings = OperationalSettings::default().validate().unwrap();
        assert_eq!(settings.response_timeout_minutes, 10);
        assert_eq!(settings.min_description_chars, 15);
    }

    #[test]
    fn partial_json_falls_back_to_defaults() {
        let settings: OperationalSettings = serde_json::from_str(r#"{"response_timeout_minutes": 5}"#).unwrap();
        assert_eq!(settings.response_timeout_minutes, 5);
        assert_eq!(settings.templates, MessageTemplates::default());
    }

    #[test]
    fn templates_must_keep_the_link() {
        let mut settings = OperationalSettings::default();
        settings.templates.accepted = "selesai".into();
        assert!(settings.validate().is_err());
    }
}
