//! Upload normalization (BR-09): decode, apply EXIF orientation, check size, downscale, re-encode.
//! Re-encoding also drops EXIF, so GPS coordinates in phone photos are never stored.

use std::io::Cursor;

use async_trait::async_trait;
use image::{DynamicImage, ImageDecoder, ImageReader, Limits, codecs::jpeg::JpegEncoder, imageops::FilterType};
use kato_application::{
    AppError, AppResult,
    ports::{ImageProcessor, NormalizedImage},
};
use kato_domain::ValidationError;
use sha2::{Digest, Sha256};

#[derive(Debug, Clone, Copy)]
pub struct ImageNormalizer {
    /// Shorter side below this is too small to judge cleanliness.
    pub min_side: u32,
    /// Longer side is scaled down to this.
    pub max_side: u32,
    pub jpeg_quality: u8,
}

impl Default for ImageNormalizer {
    fn default() -> Self {
        Self {
            min_side: 320,
            max_side: 1600,
            jpeg_quality: 82,
        }
    }
}

fn invalid(message: &str) -> AppError {
    ValidationError::new("photo", message).into()
}

impl ImageNormalizer {
    fn normalize_blocking(&self, upload: &[u8]) -> AppResult<NormalizedImage> {
        if upload.is_empty() {
            return Err(invalid("foto wajib diunggah"));
        }
        let mut limits = Limits::default();
        // Guards against decompression bombs: a tiny file declaring a huge canvas.
        limits.max_image_width = Some(12_000);
        limits.max_image_height = Some(12_000);
        limits.max_alloc = Some(256 * 1024 * 1024);

        let mut reader = ImageReader::new(Cursor::new(upload))
            .with_guessed_format()
            .map_err(|_| invalid("file bukan foto yang bisa dibaca"))?;
        reader.limits(limits);
        let mut decoder = reader
            .into_decoder()
            .map_err(|_| invalid("format foto tidak didukung"))?;
        let orientation = decoder.orientation().ok();
        let mut photo =
            DynamicImage::from_decoder(decoder).map_err(|_| invalid("file foto rusak atau terlalu besar"))?;
        if let Some(orientation) = orientation {
            photo.apply_orientation(orientation);
        }

        if photo.width().min(photo.height()) < self.min_side {
            return Err(invalid("resolusi foto terlalu kecil, ambil ulang dengan kamera"));
        }
        if photo.width().max(photo.height()) > self.max_side {
            photo = photo.resize(self.max_side, self.max_side, FilterType::CatmullRom);
        }

        let rgb = photo.into_rgb8();
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, self.jpeg_quality)
            .encode_image(&rgb)
            .map_err(|e| AppError::Internal(e.into()))?;
        Ok(NormalizedImage {
            width: rgb.width(),
            height: rgb.height(),
            jpeg,
            source_sha256: hex::encode(Sha256::digest(upload)),
        })
    }
}

#[async_trait]
impl ImageProcessor for ImageNormalizer {
    async fn normalize(&self, upload: Vec<u8>) -> AppResult<NormalizedImage> {
        let worker = *self;
        tokio::task::spawn_blocking(move || worker.normalize_blocking(&upload))
            .await
            .map_err(anyhow::Error::from)?
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageFormat, RgbImage};

    fn png(width: u32, height: u32) -> Vec<u8> {
        let mut out = Cursor::new(Vec::new());
        RgbImage::from_pixel(width, height, image::Rgb([200, 180, 160]))
            .write_to(&mut out, ImageFormat::Png)
            .unwrap();
        out.into_inner()
    }

    #[tokio::test]
    async fn downscales_and_reencodes_as_jpeg() {
        let upload = png(2400, 1800);
        let expected_hash = hex::encode(Sha256::digest(&upload));
        let out = ImageNormalizer::default().normalize(upload).await.unwrap();
        assert_eq!((out.width, out.height), (1600, 1200));
        assert_eq!(&out.jpeg[..2], &[0xFF, 0xD8]);
        assert_eq!(out.source_sha256, expected_hash);
    }

    #[tokio::test]
    async fn rejects_small_empty_and_garbage_uploads() {
        let n = ImageNormalizer::default();
        for upload in [png(200, 200), Vec::new(), b"not an image".to_vec()] {
            assert!(matches!(n.normalize(upload).await, Err(AppError::Validation(_))));
        }
    }
}
