pub mod admin;
pub mod health;
pub mod public;
pub mod webhooks;

use std::collections::HashMap;

use axum::{
    extract::{Multipart, multipart::MultipartError},
    http::{
        HeaderValue, StatusCode,
        header::{CACHE_CONTROL, CONTENT_TYPE},
    },
    response::{IntoResponse, Response},
};

use crate::error::ApiError;

/// Largest accepted upload; phones produce 3-8 MB photos and the server downsizes them anyway.
pub const UPLOAD_LIMIT_BYTES: usize = 15 * 1024 * 1024;
const TEXT_FIELD_LIMIT: usize = 4 * 1024;

/// A multipart form with short text fields and at most one file, named `photo`.
pub struct UploadForm {
    pub fields: HashMap<String, String>,
    pub photo: Option<Vec<u8>>,
}

fn upload_error(error: &MultipartError) -> ApiError {
    if error.status() == StatusCode::PAYLOAD_TOO_LARGE {
        ApiError::invalid("photo", "ukuran foto terlalu besar, maksimal 15 MB")
    } else {
        ApiError::invalid("photo", "unggahan terputus, coba kirim ulang")
    }
}

impl UploadForm {
    pub async fn read(mut multipart: Multipart) -> Result<Self, ApiError> {
        let mut form = Self {
            fields: HashMap::new(),
            photo: None,
        };
        while let Some(field) = multipart.next_field().await.map_err(|e| upload_error(&e))? {
            let name = field.name().unwrap_or_default().to_owned();
            if name == "photo" {
                form.photo = Some(field.bytes().await.map_err(|e| upload_error(&e))?.to_vec());
            } else {
                let value = field.text().await.map_err(|e| upload_error(&e))?;
                if value.len() > TEXT_FIELD_LIMIT {
                    return Err(ApiError::invalid("form", "isian terlalu panjang"));
                }
                form.fields.insert(name, value);
            }
        }
        Ok(form)
    }

    pub fn text(&self, name: &str) -> String {
        self.fields.get(name).cloned().unwrap_or_default()
    }

    pub fn require_photo(&mut self) -> Result<Vec<u8>, ApiError> {
        self.photo
            .take()
            .filter(|p| !p.is_empty())
            .ok_or_else(|| ApiError::invalid("photo", "foto wajib dilampirkan"))
    }
}

/// Stored photos are immutable (new id per upload), so browsers may keep them.
pub fn jpeg(bytes: Vec<u8>) -> Response {
    (
        [
            (CONTENT_TYPE, HeaderValue::from_static("image/jpeg")),
            (
                CACHE_CONTROL,
                HeaderValue::from_static("private, max-age=86400, immutable"),
            ),
        ],
        bytes,
    )
        .into_response()
}
