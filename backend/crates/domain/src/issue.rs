use serde::{Deserialize, Serialize};

/// Problem types the AI tags on a report; recaps group by these.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub enum IssueCategory {
    DirtyFloor,
    WetFloor,
    Odor,
    NoSoap,
    NoTissue,
    WaterProblem,
    CloggedToilet,
    BrokenFixture,
    TrashFull,
    Other,
}

impl IssueCategory {
    pub const ALL: [IssueCategory; 10] = [
        Self::DirtyFloor,
        Self::WetFloor,
        Self::Odor,
        Self::NoSoap,
        Self::NoTissue,
        Self::WaterProblem,
        Self::CloggedToilet,
        Self::BrokenFixture,
        Self::TrashFull,
        Self::Other,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            Self::DirtyFloor => "dirty_floor",
            Self::WetFloor => "wet_floor",
            Self::Odor => "odor",
            Self::NoSoap => "no_soap",
            Self::NoTissue => "no_tissue",
            Self::WaterProblem => "water_problem",
            Self::CloggedToilet => "clogged_toilet",
            Self::BrokenFixture => "broken_fixture",
            Self::TrashFull => "trash_full",
            Self::Other => "other",
        }
    }

    pub fn parse(value: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|c| c.as_str() == value)
    }

    /// Indonesian label used in WhatsApp messages, e-mails and spreadsheets.
    pub fn label_id(self) -> &'static str {
        match self {
            Self::DirtyFloor => "Lantai kotor",
            Self::WetFloor => "Lantai becek",
            Self::Odor => "Bau tidak sedap",
            Self::NoSoap => "Sabun habis",
            Self::NoTissue => "Tisu habis",
            Self::WaterProblem => "Gangguan air",
            Self::CloggedToilet => "Kloset tersumbat/tidak bisa flush",
            Self::BrokenFixture => "Fasilitas rusak",
            Self::TrashFull => "Tempat sampah penuh",
            Self::Other => "Lainnya",
        }
    }
}
