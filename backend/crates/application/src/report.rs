//! Reporter use cases: open the form from a QR code, submit a report, check its status.
//! Reporters are anonymous (BR-04, BR-31).

use std::time::Duration;

use kato_domain::{NewTicket, PhotoId, ReportDescription, Ticket, TicketStatus, Toilet, ToiletKind, ValidationError};
use serde::{Deserialize, Serialize};
use tracing::warn;
use uuid::Uuid;

use crate::{
    App, AppError, AppResult,
    jobs::{Job, ScheduledJob},
    ports::{NormalizedImage, PhotoRecord, TicketCommit},
    queries::PublicTicketStatus,
};

/// Toilet data shown on the report form; safe to expose publicly.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct PublicToilet {
    pub building: String,
    pub floor: i16,
    pub kind: ToiletKind,
    pub label: String,
    pub min_description_chars: u32,
}

pub struct SubmitReport {
    pub qr_token: String,
    pub description: String,
    pub photo: Vec<u8>,
    pub device_id: String,
    pub client_request_id: Uuid,
    pub client_ip: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "openapi", derive(utoipa::ToSchema))]
pub struct ReportReceipt {
    pub ticket_number: String,
    pub status: TicketStatus,
}

/// Shared campus Wi-Fi puts many reporters behind one IP, so the IP cap is deliberately loose.
const REPORTS_PER_IP_PER_HOUR: u32 = 60;
const HOUR: Duration = Duration::from_secs(3600);

impl App {
    /// FR-01: resolve a scanned QR code. Unknown or deactivated codes are refused (BR-02).
    pub async fn toilet_for_qr(&self, qr_token: &str) -> AppResult<PublicToilet> {
        let toilet = self.active_toilet_by_qr(qr_token).await?;
        let settings = self.current_settings().await?;
        Ok(PublicToilet {
            building: toilet.building,
            floor: toilet.floor,
            kind: toilet.kind,
            label: toilet.label,
            min_description_chars: settings.min_description_chars,
        })
    }

    /// FR-02/FR-03: validate the form, store the photo and create the ticket. AI validation runs
    /// afterwards as a job, so the reporter gets a ticket number immediately.
    pub async fn submit_report(&self, input: SubmitReport) -> AppResult<ReportReceipt> {
        if let Some(existing) = self.tickets.find_by_client_request(input.client_request_id).await? {
            return Ok(receipt(&existing));
        }
        let toilet = self.active_toilet_by_qr(&input.qr_token).await?;
        let settings = self.current_settings().await?;
        let description = ReportDescription::parse(&input.description, settings.min_description_chars)?;
        let device_id = input.device_id.trim();
        if !(8..=128).contains(&device_id.len()) {
            return Err(ValidationError::new("device_id", "identitas perangkat tidak valid").into());
        }
        let device_hash = self.crypto.fingerprint(device_id);
        self.limit(
            &format!("report:device:{device_hash}"),
            settings.reports_per_device_per_hour,
        )
        .await?;
        if let Some(ip) = &input.client_ip {
            self.limit(&format!("report:ip:{ip}"), REPORTS_PER_IP_PER_HOUR).await?;
        }

        let image = self.images.normalize(input.photo).await?;
        let photo = self.store_photo(image).await?;
        let number = self.tickets.next_number().await?;
        let now = self.now();
        let (ticket, created) = Ticket::submit(
            NewTicket {
                number,
                toilet_id: toilet.id,
                description,
                report_photo_id: photo.id,
                device_hash,
                client_request_id: input.client_request_id,
            },
            now,
        );

        let mut commit = TicketCommit::new_ticket(ticket.clone());
        commit.photos.push(photo);
        commit.events.push(created);
        commit
            .jobs
            .push(ScheduledJob::now(Job::ValidateTicket { ticket_id: ticket.id }, now));
        match self.commit(commit).await {
            Ok(()) => Ok(receipt(&ticket)),
            // Two retries of the same offline submission raced; the other one won.
            Err(AppError::Conflict) => self
                .tickets
                .find_by_client_request(input.client_request_id)
                .await?
                .map(|t| receipt(&t))
                .ok_or(AppError::Conflict),
            Err(error) => Err(error),
        }
    }

    pub async fn public_ticket_status(&self, number: &str) -> AppResult<PublicTicketStatus> {
        let number = number.trim().to_uppercase();
        self.ticket_queries
            .public_status(&number)
            .await?
            .ok_or(AppError::NotFound("ticket"))
    }

    pub(crate) async fn active_toilet_by_qr(&self, qr_token: &str) -> AppResult<Toilet> {
        let cache_key = format!("toilet:qr:{qr_token}");
        let toilet = match self
            .cache
            .get(&cache_key)
            .await
            .and_then(|v| serde_json::from_value::<Toilet>(v).ok())
        {
            Some(toilet) => Some(toilet),
            None => {
                let found = self.toilets.find_by_qr(qr_token).await?;
                if let Some(toilet) = &found
                    && let Ok(value) = serde_json::to_value(toilet)
                {
                    self.cache.set(&cache_key, &value, Duration::from_secs(600)).await;
                }
                found
            }
        };
        match toilet {
            Some(toilet) if toilet.is_active => Ok(toilet),
            _ => {
                warn!(qr_token, "rejected scan of unknown or inactive QR code");
                Err(AppError::NotFound("toilet"))
            }
        }
    }

    pub(crate) async fn store_photo(&self, image: NormalizedImage) -> AppResult<PhotoRecord> {
        let id = PhotoId::new();
        let now = self.now();
        let storage_key = format!("{}/{:02}/{id}.jpg", now.year(), u8::from(now.month()));
        self.photo_storage.put(&storage_key, &image.jpeg).await?;
        Ok(PhotoRecord {
            id,
            storage_key,
            sha256: image.source_sha256,
            width: image.width,
            height: image.height,
            size_bytes: u32::try_from(image.jpeg.len()).unwrap_or(u32::MAX),
            created_at: now,
        })
    }

    pub(crate) async fn limit(&self, key: &str, per_hour: u32) -> AppResult<()> {
        let decision = self.rate_limiter.hit(key, per_hour, HOUR).await?;
        if decision.allowed {
            Ok(())
        } else {
            Err(AppError::RateLimited {
                retry_after_secs: decision.retry_after_secs,
            })
        }
    }
}

fn receipt(ticket: &Ticket) -> ReportReceipt {
    ReportReceipt {
        ticket_number: ticket.number.clone(),
        status: ticket.status,
    }
}
