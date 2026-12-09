use std::path::{Component, Path, PathBuf};

use async_trait::async_trait;
use kato_application::{AppError, AppResult, ports::PhotoStorage};

/// Photos on the VPS disk (a Docker volume). Keys look like `2026/12/<uuid>.jpg`.
pub struct LocalPhotoStorage {
    root: PathBuf,
}

impl LocalPhotoStorage {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    /// Keys are generated internally, but a traversal guard keeps a future bug from escaping the root.
    fn path(&self, key: &str) -> AppResult<PathBuf> {
        let relative = Path::new(key);
        if key.is_empty() || !relative.components().all(|c| matches!(c, Component::Normal(_))) {
            return Err(AppError::Internal(anyhow::anyhow!("invalid storage key: {key}")));
        }
        Ok(self.root.join(relative))
    }
}

#[async_trait]
impl PhotoStorage for LocalPhotoStorage {
    async fn put(&self, key: &str, bytes: &[u8]) -> AppResult<()> {
        let path = self.path(key)?;
        if let Some(dir) = path.parent() {
            tokio::fs::create_dir_all(dir).await.map_err(anyhow::Error::from)?;
        }
        // Write then rename so a crash never leaves a half-written photo under the final name.
        let partial = path.with_extension("part");
        tokio::fs::write(&partial, bytes).await.map_err(anyhow::Error::from)?;
        tokio::fs::rename(&partial, &path).await.map_err(anyhow::Error::from)?;
        Ok(())
    }

    async fn get(&self, key: &str) -> AppResult<Vec<u8>> {
        match tokio::fs::read(self.path(key)?).await {
            Ok(bytes) => Ok(bytes),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Err(AppError::NotFound("photo")),
            Err(error) => Err(AppError::Internal(error.into())),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn stores_reads_and_guards_keys() {
        let dir = std::env::temp_dir().join(format!("kato-storage-{}", uuid::Uuid::now_v7()));
        let storage = LocalPhotoStorage::new(&dir);
        storage.put("2026/12/a.jpg", b"jpeg").await.unwrap();
        assert_eq!(storage.get("2026/12/a.jpg").await.unwrap(), b"jpeg");
        assert!(matches!(
            storage.get("2026/12/missing.jpg").await,
            Err(AppError::NotFound(_))
        ));
        assert!(storage.put("../escape.jpg", b"x").await.is_err());
        assert!(storage.put("/etc/passwd", b"x").await.is_err());
        tokio::fs::remove_dir_all(dir).await.unwrap();
    }
}
