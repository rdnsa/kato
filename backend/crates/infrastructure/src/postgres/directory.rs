//! Master data: areas, toilets, staff, supervisors, settings and WhatsApp prompts.

use async_trait::async_trait;
use kato_application::{
    AppError, AppResult,
    ports::{
        PromptOption, PromptRepository, SettingsRepository, StaffRepository, SupervisorRepository, ToiletRepository,
        WaPrompt,
    },
};
use kato_domain::{
    Area, AreaId, Email, OperationalSettings, PhoneNumber, Staff, StaffId, Supervisor, SupervisorId, Toilet, ToiletId,
    ToiletKind,
};
use time::OffsetDateTime;
use uuid::Uuid;

use sqlx::AssertSqlSafe;

use super::{PgStore, corrupt, db_error, unique_as_validation};

fn phone(value: &str) -> AppResult<PhoneNumber> {
    PhoneNumber::parse(value).map_err(|_| corrupt("phone number", value))
}

#[derive(sqlx::FromRow)]
struct ToiletRow {
    id: Uuid,
    area_id: Uuid,
    building: String,
    floor: i16,
    kind: String,
    label: String,
    qr_token: String,
    is_active: bool,
    created_at: OffsetDateTime,
}

impl TryFrom<ToiletRow> for Toilet {
    type Error = AppError;

    fn try_from(r: ToiletRow) -> Result<Self, Self::Error> {
        Ok(Toilet {
            id: r.id.into(),
            area_id: r.area_id.into(),
            building: r.building,
            floor: r.floor,
            kind: ToiletKind::parse(&r.kind).ok_or_else(|| corrupt("toilet kind", &r.kind))?,
            label: r.label,
            qr_token: r.qr_token,
            is_active: r.is_active,
            created_at: r.created_at,
        })
    }
}

const TOILET_COLUMNS: &str = "id, area_id, building, floor, kind, label, qr_token, is_active, created_at";

#[async_trait]
impl ToiletRepository for PgStore {
    async fn find(&self, id: ToiletId) -> AppResult<Option<Toilet>> {
        let sql = format!("SELECT {TOILET_COLUMNS} FROM toilets WHERE id = $1");
        let row: Option<ToiletRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(id.0)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Toilet::try_from).transpose()
    }

    async fn find_by_qr(&self, qr_token: &str) -> AppResult<Option<Toilet>> {
        let sql = format!("SELECT {TOILET_COLUMNS} FROM toilets WHERE qr_token = $1");
        let row: Option<ToiletRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(qr_token)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Toilet::try_from).transpose()
    }

    async fn list(&self) -> AppResult<Vec<Toilet>> {
        let sql = format!("SELECT {TOILET_COLUMNS} FROM toilets ORDER BY building, floor, label");
        let rows: Vec<ToiletRow> = sqlx::query_as(AssertSqlSafe(sql))
            .fetch_all(&self.pool)
            .await
            .map_err(db_error)?;
        rows.into_iter().map(Toilet::try_from).collect()
    }

    async fn insert(&self, t: &Toilet) -> AppResult<()> {
        sqlx::query(
            "INSERT INTO toilets (id, area_id, building, floor, kind, label, qr_token, is_active, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
        )
        .bind(t.id.0)
        .bind(t.area_id.0)
        .bind(&t.building)
        .bind(t.floor)
        .bind(t.kind.as_str())
        .bind(&t.label)
        .bind(&t.qr_token)
        .bind(t.is_active)
        .bind(t.created_at)
        .execute(&self.pool)
        .await
        .map_err(|e| unique_as_validation(e, "label", DUPLICATE_TOILET))?;
        Ok(())
    }

    async fn update(&self, t: &Toilet) -> AppResult<()> {
        sqlx::query(
            "UPDATE toilets SET area_id = $2, building = $3, floor = $4, kind = $5, label = $6, qr_token = $7, \
             is_active = $8, updated_at = now() WHERE id = $1",
        )
        .bind(t.id.0)
        .bind(t.area_id.0)
        .bind(&t.building)
        .bind(t.floor)
        .bind(t.kind.as_str())
        .bind(&t.label)
        .bind(&t.qr_token)
        .bind(t.is_active)
        .execute(&self.pool)
        .await
        .map_err(|e| unique_as_validation(e, "label", DUPLICATE_TOILET))?;
        Ok(())
    }

    async fn list_areas(&self) -> AppResult<Vec<Area>> {
        let rows: Vec<(Uuid, String, OffsetDateTime)> =
            sqlx::query_as("SELECT id, name, created_at FROM areas ORDER BY name")
                .fetch_all(&self.pool)
                .await
                .map_err(db_error)?;
        Ok(rows
            .into_iter()
            .map(|(id, name, created_at)| Area {
                id: id.into(),
                name,
                created_at,
            })
            .collect())
    }

    async fn find_area(&self, id: AreaId) -> AppResult<Option<Area>> {
        let row: Option<(Uuid, String, OffsetDateTime)> =
            sqlx::query_as("SELECT id, name, created_at FROM areas WHERE id = $1")
                .bind(id.0)
                .fetch_optional(&self.pool)
                .await
                .map_err(db_error)?;
        Ok(row.map(|(id, name, created_at)| Area {
            id: id.into(),
            name,
            created_at,
        }))
    }

    async fn insert_area(&self, area: &Area) -> AppResult<()> {
        sqlx::query("INSERT INTO areas (id, name, created_at) VALUES ($1, $2, $3)")
            .bind(area.id.0)
            .bind(&area.name)
            .bind(area.created_at)
            .execute(&self.pool)
            .await
            .map_err(|e| unique_as_validation(e, "name", "nama area sudah dipakai"))?;
        Ok(())
    }

    async fn update_area(&self, area: &Area) -> AppResult<()> {
        sqlx::query("UPDATE areas SET name = $2 WHERE id = $1")
            .bind(area.id.0)
            .bind(&area.name)
            .execute(&self.pool)
            .await
            .map_err(|e| unique_as_validation(e, "name", "nama area sudah dipakai"))?;
        Ok(())
    }
}

#[derive(sqlx::FromRow)]
struct StaffRow {
    id: Uuid,
    name: String,
    whatsapp: String,
    is_active: bool,
    created_at: OffsetDateTime,
    area_ids: Vec<Uuid>,
}

impl TryFrom<StaffRow> for Staff {
    type Error = AppError;

    fn try_from(r: StaffRow) -> Result<Self, Self::Error> {
        Ok(Staff {
            id: r.id.into(),
            name: r.name,
            whatsapp: phone(&r.whatsapp)?,
            area_ids: r.area_ids.into_iter().map(Into::into).collect(),
            is_active: r.is_active,
            created_at: r.created_at,
        })
    }
}

const STAFF_SELECT: &str = "SELECT s.id, s.name, s.whatsapp, s.is_active, s.created_at, \
    coalesce(array_agg(sa.area_id ORDER BY sa.area_id) FILTER (WHERE sa.area_id IS NOT NULL), '{}') AS area_ids \
    FROM staff s LEFT JOIN staff_areas sa ON sa.staff_id = s.id";

impl PgStore {
    async fn staff_where(&self, condition: &str, id: Option<Uuid>) -> AppResult<Vec<Staff>> {
        let sql = format!("{STAFF_SELECT} {condition} GROUP BY s.id ORDER BY s.name");
        let mut query = sqlx::query_as::<_, StaffRow>(AssertSqlSafe(sql));
        if let Some(id) = id {
            query = query.bind(id);
        }
        let rows = query.fetch_all(&self.pool).await.map_err(db_error)?;
        rows.into_iter().map(Staff::try_from).collect()
    }

    async fn write_staff_areas(tx: &mut sqlx::PgConnection, staff: &Staff) -> AppResult<()> {
        let areas: Vec<Uuid> = staff.area_ids.iter().map(|a| a.0).collect();
        sqlx::query("DELETE FROM staff_areas WHERE staff_id = $1")
            .bind(staff.id.0)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        sqlx::query("INSERT INTO staff_areas (staff_id, area_id) SELECT $1, unnest($2::uuid[])")
            .bind(staff.id.0)
            .bind(&areas)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        Ok(())
    }
}

const DUPLICATE_TOILET: &str = "toilet dengan gedung, lantai, peruntukan dan zona ini sudah ada";

#[async_trait]
impl StaffRepository for PgStore {
    async fn list(&self) -> AppResult<Vec<Staff>> {
        self.staff_where("", None).await
    }

    async fn find(&self, id: StaffId) -> AppResult<Option<Staff>> {
        Ok(self.staff_where("WHERE s.id = $1", Some(id.0)).await?.pop())
    }

    async fn active_for_area(&self, area: AreaId) -> AppResult<Vec<Staff>> {
        self.staff_where(
            "WHERE s.is_active AND s.id IN (SELECT staff_id FROM staff_areas WHERE area_id = $1)",
            Some(area.0),
        )
        .await
    }

    async fn insert(&self, staff: &Staff) -> AppResult<()> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        sqlx::query("INSERT INTO staff (id, name, whatsapp, is_active, created_at) VALUES ($1, $2, $3, $4, $5)")
            .bind(staff.id.0)
            .bind(&staff.name)
            .bind(staff.whatsapp.as_str())
            .bind(staff.is_active)
            .bind(staff.created_at)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        Self::write_staff_areas(&mut tx, staff).await?;
        tx.commit().await.map_err(db_error)
    }

    async fn update(&self, staff: &Staff) -> AppResult<()> {
        let mut tx = self.pool.begin().await.map_err(db_error)?;
        sqlx::query("UPDATE staff SET name = $2, whatsapp = $3, is_active = $4, updated_at = now() WHERE id = $1")
            .bind(staff.id.0)
            .bind(&staff.name)
            .bind(staff.whatsapp.as_str())
            .bind(staff.is_active)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
        Self::write_staff_areas(&mut tx, staff).await?;
        tx.commit().await.map_err(db_error)
    }
}

#[derive(sqlx::FromRow)]
struct SupervisorRow {
    id: Uuid,
    name: String,
    email: String,
    whatsapp: String,
    password_hash: String,
    created_at: OffsetDateTime,
}

impl TryFrom<SupervisorRow> for Supervisor {
    type Error = AppError;

    fn try_from(r: SupervisorRow) -> Result<Self, Self::Error> {
        Ok(Supervisor {
            id: r.id.into(),
            name: r.name,
            email: Email::parse(&r.email).map_err(|_| corrupt("email", &r.email))?,
            whatsapp: phone(&r.whatsapp)?,
            password_hash: r.password_hash,
            created_at: r.created_at,
        })
    }
}

const SUPERVISOR_COLUMNS: &str = "id, name, email, whatsapp, password_hash, created_at";

impl PgStore {
    async fn supervisors_where(&self, condition: &str, value: Option<String>) -> AppResult<Vec<Supervisor>> {
        let sql = format!("SELECT {SUPERVISOR_COLUMNS} FROM supervisors {condition} ORDER BY name");
        let mut query = sqlx::query_as::<_, SupervisorRow>(AssertSqlSafe(sql));
        if let Some(value) = value {
            query = query.bind(value);
        }
        let rows = query.fetch_all(&self.pool).await.map_err(db_error)?;
        rows.into_iter().map(Supervisor::try_from).collect()
    }
}

#[async_trait]
impl SupervisorRepository for PgStore {
    async fn list(&self) -> AppResult<Vec<Supervisor>> {
        self.supervisors_where("", None).await
    }

    async fn find(&self, id: SupervisorId) -> AppResult<Option<Supervisor>> {
        let sql = format!("SELECT {SUPERVISOR_COLUMNS} FROM supervisors WHERE id = $1");
        let row: Option<SupervisorRow> = sqlx::query_as(AssertSqlSafe(sql))
            .bind(id.0)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_error)?;
        row.map(Supervisor::try_from).transpose()
    }

    async fn find_by_email(&self, email: &Email) -> AppResult<Option<Supervisor>> {
        Ok(self
            .supervisors_where("WHERE lower(email) = lower($1)", Some(email.as_str().to_owned()))
            .await?
            .pop())
    }

    async fn find_by_phone(&self, phone: &PhoneNumber) -> AppResult<Option<Supervisor>> {
        Ok(self
            .supervisors_where("WHERE whatsapp = $1", Some(phone.as_str().to_owned()))
            .await?
            .pop())
    }

    async fn insert(&self, s: &Supervisor) -> AppResult<()> {
        sqlx::query(
            "INSERT INTO supervisors (id, name, email, whatsapp, password_hash, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6)",
        )
        .bind(s.id.0)
        .bind(&s.name)
        .bind(s.email.as_str())
        .bind(s.whatsapp.as_str())
        .bind(&s.password_hash)
        .bind(s.created_at)
        .execute(&self.pool)
        .await
        .map_err(|e| unique_as_validation(e, "email", "e-mail sudah terdaftar"))?;
        Ok(())
    }
}

#[async_trait]
impl SettingsRepository for PgStore {
    async fn current(&self) -> AppResult<OperationalSettings> {
        let value: Option<serde_json::Value> =
            sqlx::query_scalar("SELECT value FROM settings_revisions ORDER BY id DESC LIMIT 1")
                .fetch_optional(&self.pool)
                .await
                .map_err(db_error)?;
        match value {
            Some(value) => Ok(serde_json::from_value(value).map_err(anyhow::Error::from)?),
            None => Ok(OperationalSettings::default()),
        }
    }

    async fn save(&self, settings: &OperationalSettings, by: SupervisorId) -> AppResult<()> {
        let value = serde_json::to_value(settings).map_err(anyhow::Error::from)?;
        sqlx::query("INSERT INTO settings_revisions (value, created_by) VALUES ($1, $2)")
            .bind(value)
            .bind(by.0)
            .execute(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(())
    }
}

#[derive(sqlx::FromRow)]
struct PromptRow {
    message_id: String,
    ticket_id: Uuid,
    assignment_id: Option<Uuid>,
    recipient: String,
    options: serde_json::Value,
    answered_at: Option<OffsetDateTime>,
    created_at: OffsetDateTime,
}

#[async_trait]
impl PromptRepository for PgStore {
    async fn insert(&self, p: &WaPrompt) -> AppResult<()> {
        let options = serde_json::to_value(&p.options).map_err(anyhow::Error::from)?;
        sqlx::query(
            "INSERT INTO wa_prompts (message_id, ticket_id, assignment_id, recipient, options, answered_at, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (message_id) DO NOTHING",
        )
        .bind(&p.message_id)
        .bind(p.ticket_id.0)
        .bind(p.assignment_id.map(|a| a.0))
        .bind(p.recipient.as_str())
        .bind(options)
        .bind(p.answered_at)
        .bind(p.created_at)
        .execute(&self.pool)
        .await
        .map_err(db_error)?;
        Ok(())
    }

    async fn find(&self, message_id: &str) -> AppResult<Option<WaPrompt>> {
        let row: Option<PromptRow> = sqlx::query_as(
            "SELECT message_id, ticket_id, assignment_id, recipient, options, answered_at, created_at \
             FROM wa_prompts WHERE message_id = $1",
        )
        .bind(message_id)
        .fetch_optional(&self.pool)
        .await
        .map_err(db_error)?;
        let Some(r) = row else { return Ok(None) };
        let options: Vec<PromptOption> = serde_json::from_value(r.options).map_err(anyhow::Error::from)?;
        Ok(Some(WaPrompt {
            message_id: r.message_id,
            ticket_id: r.ticket_id.into(),
            assignment_id: r.assignment_id.map(Into::into),
            recipient: phone(&r.recipient)?,
            options,
            answered_at: r.answered_at,
            created_at: r.created_at,
        }))
    }

    async fn mark_answered(&self, message_id: &str, at: OffsetDateTime) -> AppResult<bool> {
        let done = sqlx::query("UPDATE wa_prompts SET answered_at = $2 WHERE message_id = $1 AND answered_at IS NULL")
            .bind(message_id)
            .bind(at)
            .execute(&self.pool)
            .await
            .map_err(db_error)?;
        Ok(done.rows_affected() == 1)
    }
}
