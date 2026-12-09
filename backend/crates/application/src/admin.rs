//! Supervisor dashboard use cases: tickets, master data (areas, toilets, staff), settings and the
//! WhatsApp gateway link (FR-13, FR-15, BR-26, BR-29, BR-30). Callers must be authenticated.

use std::time::Duration;

use kato_domain::{
    Area, AreaId, OperationalSettings, PhotoId, Staff, StaffId, SupervisorId, TicketId, Toilet, ToiletDetails,
    ToiletId, ValidationError,
};
use serde::Serialize;
use time::Time;

use crate::{
    App, AppError, AppResult, WIB,
    ports::WhatsAppSession,
    queries::{DashboardSummary, Page, TicketDetail, TicketFilter, TicketListItem},
};

#[derive(Debug, Clone)]
pub struct StaffInput {
    pub name: String,
    pub whatsapp: String,
    pub area_ids: Vec<AreaId>,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct StaffView {
    pub id: StaffId,
    pub name: String,
    pub whatsapp: String,
    pub area_ids: Vec<AreaId>,
    pub is_active: bool,
}

impl From<Staff> for StaffView {
    fn from(s: Staff) -> Self {
        Self {
            id: s.id,
            name: s.name,
            whatsapp: s.whatsapp.to_string(),
            area_ids: s.area_ids,
            is_active: s.is_active,
        }
    }
}

const MAX_PAGE_SIZE: u32 = 100;

impl App {
    pub async fn dashboard_summary(&self) -> AppResult<DashboardSummary> {
        let now = self.now().to_offset(WIB);
        let today_start = now.replace_time(Time::MIDNIGHT);
        let week_start = today_start - time::Duration::days(7);
        self.cached(
            &format!("summary:{}", today_start.date()),
            Duration::from_secs(300),
            self.ticket_queries.summary(today_start, week_start),
        )
        .await
    }

    pub async fn list_tickets(&self, mut filter: TicketFilter) -> AppResult<Page<TicketListItem>> {
        filter.page = filter.page.max(1);
        filter.per_page = filter.per_page.clamp(1, MAX_PAGE_SIZE);
        self.ticket_queries.list(&filter).await
    }

    pub async fn ticket_detail(&self, id: TicketId) -> AppResult<TicketDetail> {
        self.ticket_queries
            .detail(id)
            .await?
            .ok_or(AppError::NotFound("ticket"))
    }

    pub async fn photo(&self, id: PhotoId) -> AppResult<Vec<u8>> {
        self.photo_bytes(id).await
    }

    // Areas ------------------------------------------------------------------------------

    pub async fn list_areas(&self) -> AppResult<Vec<Area>> {
        self.toilets.list_areas().await
    }

    pub async fn create_area(&self, name: &str) -> AppResult<Area> {
        let area = Area::new(name, self.now())?;
        self.toilets.insert_area(&area).await?;
        Ok(area)
    }

    pub async fn rename_area(&self, id: AreaId, name: &str) -> AppResult<Area> {
        let mut area = self.toilets.find_area(id).await?.ok_or(AppError::NotFound("area"))?;
        area.name = Area::new(name, area.created_at)?.name;
        self.toilets.update_area(&area).await?;
        Ok(area)
    }

    // Toilets ----------------------------------------------------------------------------

    pub async fn list_toilets(&self) -> AppResult<Vec<Toilet>> {
        self.toilets.list().await
    }

    pub async fn create_toilet(&self, details: ToiletDetails) -> AppResult<Toilet> {
        self.require_area(details.area_id).await?;
        let toilet = Toilet::new(details, self.crypto.random_token(), self.now())?;
        self.toilets.insert(&toilet).await?;
        Ok(toilet)
    }

    pub async fn update_toilet(&self, id: ToiletId, details: ToiletDetails, is_active: bool) -> AppResult<Toilet> {
        self.require_area(details.area_id).await?;
        let mut toilet = self.find_toilet(id).await?;
        toilet.update(details)?;
        toilet.is_active = is_active;
        self.save_toilet(&toilet).await?;
        Ok(toilet)
    }

    /// Issues a new QR code; the old printed code stops working immediately (BR-01, BR-02).
    pub async fn rotate_toilet_qr(&self, id: ToiletId) -> AppResult<Toilet> {
        let mut toilet = self.find_toilet(id).await?;
        self.cache.delete(&format!("toilet:qr:{}", toilet.qr_token)).await;
        toilet.qr_token = self.crypto.random_token();
        self.save_toilet(&toilet).await?;
        Ok(toilet)
    }

    async fn save_toilet(&self, toilet: &Toilet) -> AppResult<()> {
        self.toilets.update(toilet).await?;
        self.cache.delete(&format!("toilet:qr:{}", toilet.qr_token)).await;
        Ok(())
    }

    async fn find_toilet(&self, id: ToiletId) -> AppResult<Toilet> {
        self.toilets.find(id).await?.ok_or(AppError::NotFound("toilet"))
    }

    async fn require_area(&self, id: AreaId) -> AppResult<()> {
        self.toilets
            .find_area(id)
            .await?
            .map(|_| ())
            .ok_or_else(|| ValidationError::new("area_id", "wilayah tidak ditemukan").into())
    }

    // Staff (BR-29: deactivate, never delete) --------------------------------------------

    pub async fn list_staff(&self) -> AppResult<Vec<StaffView>> {
        Ok(self.staff.list().await?.into_iter().map(Into::into).collect())
    }

    pub async fn create_staff(&self, input: StaffInput) -> AppResult<StaffView> {
        self.require_areas(&input.area_ids).await?;
        let mut staff = Staff::new(&input.name, &input.whatsapp, input.area_ids, self.now())?;
        staff.is_active = input.is_active;
        self.staff.insert(&staff).await?;
        Ok(staff.into())
    }

    pub async fn update_staff(&self, id: StaffId, input: StaffInput) -> AppResult<StaffView> {
        self.require_areas(&input.area_ids).await?;
        let mut staff = self.find_staff(id).await?;
        staff.update(&input.name, &input.whatsapp, input.area_ids, input.is_active)?;
        self.staff.update(&staff).await?;
        Ok(staff.into())
    }

    async fn require_areas(&self, ids: &[AreaId]) -> AppResult<()> {
        let known = self.toilets.list_areas().await?;
        if ids.iter().all(|id| known.iter().any(|a| a.id == *id)) {
            Ok(())
        } else {
            Err(ValidationError::new("area_ids", "wilayah tidak ditemukan").into())
        }
    }

    // Settings (BR-30) -------------------------------------------------------------------

    pub async fn update_settings(
        &self,
        settings: OperationalSettings,
        by: SupervisorId,
    ) -> AppResult<OperationalSettings> {
        let settings = settings.validate()?;
        self.settings.save(&settings, by).await?;
        self.cache.delete("settings:current").await;
        Ok(settings)
    }

    // WhatsApp gateway -------------------------------------------------------------------

    pub async fn whatsapp_session(&self) -> AppResult<WhatsAppSession> {
        self.whatsapp.session().await
    }

    pub async fn connect_whatsapp(&self) -> AppResult<WhatsAppSession> {
        self.whatsapp.connect().await
    }
}
