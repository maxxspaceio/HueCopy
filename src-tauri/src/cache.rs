use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use image::RgbImage;
use oc_core::stats::ImageStats;

const IMAGE_CACHE_CAPACITY: usize = 2;

#[derive(Default)]
pub struct StatsCache {
    entries: Mutex<HashMap<PathBuf, CachedStats>>,
}

struct CachedStats {
    len: u64,
    modified: Option<SystemTime>,
    stats: ImageStats,
}

impl StatsCache {
    pub fn get(&self, path: &Path) -> Option<ImageStats> {
        let metadata = std::fs::metadata(path).ok()?;
        let entries = self.entries.lock().ok()?;
        let entry = entries.get(&cache_key(path))?;
        let matches = entry.len == metadata.len() && entry.modified == metadata.modified().ok();
        matches.then(|| entry.stats.clone())
    }

    pub fn insert(&self, path: &Path, stats: ImageStats) {
        let Ok(metadata) = std::fs::metadata(path) else {
            return;
        };
        if let Ok(mut entries) = self.entries.lock() {
            entries.insert(
                cache_key(path),
                CachedStats {
                    len: metadata.len(),
                    modified: metadata.modified().ok(),
                    stats,
                },
            );
        }
    }
}

fn cache_key(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

/// Keeps the decoded target/reference bitmaps around between import and export
/// so a 45MP export does not pay the ~450ms JPEG decode again. `take` hands
/// ownership out because the export pipeline consumes the pixels in place.
#[derive(Default, Clone)]
pub struct ImageCache {
    entries: Arc<Mutex<VecDeque<CachedImage>>>,
}

struct CachedImage {
    key: PathBuf,
    len: u64,
    modified: Option<SystemTime>,
    image: RgbImage,
}

impl ImageCache {
    pub fn insert(&self, path: &Path, image: RgbImage) {
        let Ok(metadata) = std::fs::metadata(path) else {
            return;
        };
        let key = cache_key(path);
        if let Ok(mut entries) = self.entries.lock() {
            entries.retain(|entry| entry.key != key);
            while entries.len() >= IMAGE_CACHE_CAPACITY {
                entries.pop_front();
            }
            entries.push_back(CachedImage {
                key,
                len: metadata.len(),
                modified: metadata.modified().ok(),
                image,
            });
        }
    }

    pub fn take(&self, path: &Path) -> Option<RgbImage> {
        let key = cache_key(path);
        let mut entries = self.entries.lock().ok()?;
        let position = entries.iter().position(|entry| entry.key == key)?;
        let current = std::fs::metadata(path).ok();
        let entry = entries.remove(position)?;
        let matches = current.is_some_and(|metadata| {
            entry.len == metadata.len() && entry.modified == metadata.modified().ok()
        });
        matches.then_some(entry.image)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_hits_only_while_file_exists() {
        let path = std::env::temp_dir().join(format!("oc-stats-cache-{}.bin", std::process::id()));
        std::fs::write(&path, b"stats").unwrap();

        let stats = ImageStats {
            l_quantiles: [0.5; oc_core::stats::QUANTILE_COUNT],
            a_mean: 0.01,
            a_std: 0.02,
            b_mean: -0.01,
            b_std: 0.02,
            count: 4,
        };

        let cache = StatsCache::default();
        assert!(cache.get(&path).is_none());
        cache.insert(&path, stats.clone());
        assert_eq!(cache.get(&path).map(|item| item.count), Some(4));

        std::fs::remove_file(&path).unwrap();
        assert!(cache.get(&path).is_none());
    }

    #[test]
    fn image_cache_hands_ownership_out_once() {
        let path = std::env::temp_dir().join(format!("oc-image-cache-{}.bin", std::process::id()));
        std::fs::write(&path, b"image").unwrap();

        let cache = ImageCache::default();
        cache.insert(&path, RgbImage::from_pixel(2, 2, image::Rgb([1, 2, 3])));
        assert!(cache.take(&path).is_some());
        assert!(cache.take(&path).is_none());

        std::fs::remove_file(&path).unwrap();
    }
}
