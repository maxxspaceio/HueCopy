use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::SystemTime;

use image::RgbImage;
use oc_core::stats::ImageStats;

const IMAGE_CACHE_CAPACITY: usize = 2;
/// Image statistics are small, but the cache used to grow without bound for
/// every photo the user touched. Keep a bounded LRU window instead.
const STATS_CACHE_CAPACITY: usize = 64;

#[derive(Default)]
pub struct StatsCache {
    /// Front = least recently used, back = most recently used.
    entries: Mutex<VecDeque<(PathBuf, CachedStats)>>,
}

struct CachedStats {
    len: u64,
    modified: Option<SystemTime>,
    stats: ImageStats,
}

impl StatsCache {
    pub fn get(&self, path: &Path) -> Option<ImageStats> {
        let metadata = std::fs::metadata(path).ok()?;
        let key = cache_key(path);
        let mut entries = self.entries.lock().ok()?;
        let position = entries
            .iter()
            .position(|(stored, _)| stored == &key)?;
        let (_, entry) = &entries[position];
        let matches = entry.len == metadata.len() && entry.modified == metadata.modified().ok();
        if !matches {
            // The file changed on disk: drop the stale entry instead of leaving
            // it to occupy a slot in the LRU window.
            entries.remove(position);
            return None;
        }
        // A hit refreshes recency, so a frequently reused reference image is
        // never evicted by a long batch of one-off photos.
        let (stored, cached) = entries.remove(position)?;
        let stats = cached.stats.clone();
        entries.push_back((stored, cached));
        Some(stats)
    }

    pub fn insert(&self, path: &Path, stats: ImageStats) {
        let Ok(metadata) = std::fs::metadata(path) else {
            return;
        };
        let key = cache_key(path);
        if let Ok(mut entries) = self.entries.lock() {
            entries.retain(|(stored, _)| stored != &key);
            while entries.len() >= STATS_CACHE_CAPACITY {
                entries.pop_front();
            }
            entries.push_back((
                key,
                CachedStats {
                    len: metadata.len(),
                    modified: metadata.modified().ok(),
                    stats,
                },
            ));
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

    fn stats(count: usize) -> ImageStats {
        ImageStats {
            l_quantiles: [0.5; oc_core::stats::QUANTILE_COUNT],
            a_mean: 0.01,
            a_std: 0.02,
            b_mean: -0.01,
            b_std: 0.02,
            count,
        }
    }

    fn temp_dir(label: &str) -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "oc-stats-{label}-{}-{unique}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn cache_hits_only_while_file_exists() {
        let path = std::env::temp_dir().join(format!("oc-stats-cache-{}.bin", std::process::id()));
        std::fs::write(&path, b"stats").unwrap();

        let stats = stats(4);

        let cache = StatsCache::default();
        assert!(cache.get(&path).is_none());
        cache.insert(&path, stats.clone());
        assert_eq!(cache.get(&path).map(|item| item.count), Some(4));

        std::fs::remove_file(&path).unwrap();
        assert!(cache.get(&path).is_none());
    }

    #[test]
    fn stats_cache_evicts_the_least_recently_used_entry() {
        let dir = temp_dir("lru");
        let cache = StatsCache::default();
        let paths: Vec<PathBuf> = (0..=STATS_CACHE_CAPACITY)
            .map(|index| {
                let path = dir.join(format!("photo-{index}.bin"));
                std::fs::write(&path, b"stats").unwrap();
                cache.insert(&path, stats(index));
                path
            })
            .collect();

        // One entry beyond capacity: only the oldest insert is gone.
        assert!(cache.get(&paths[0]).is_none());
        assert_eq!(cache.get(&paths[1]).map(|item| item.count), Some(1));
        assert_eq!(
            cache.get(&paths[STATS_CACHE_CAPACITY]).map(|item| item.count),
            Some(STATS_CACHE_CAPACITY),
        );

        for path in &paths {
            let _ = std::fs::remove_file(path);
        }
        let _ = std::fs::remove_dir(&dir);
    }

    #[test]
    fn stats_cache_hit_refreshes_recency() {
        let dir = temp_dir("touch");
        let cache = StatsCache::default();
        let paths: Vec<PathBuf> = (0..STATS_CACHE_CAPACITY)
            .map(|index| {
                let path = dir.join(format!("photo-{index}.bin"));
                std::fs::write(&path, b"stats").unwrap();
                cache.insert(&path, stats(index));
                path
            })
            .collect();

        // Touch the front entry so it becomes the most recently used one.
        assert_eq!(cache.get(&paths[0]).map(|item| item.count), Some(0));
        let extra = dir.join("one-more.bin");
        std::fs::write(&extra, b"stats").unwrap();
        cache.insert(&extra, stats(999));

        // The second-oldest entry is evicted; the touched one survives.
        assert_eq!(cache.get(&paths[0]).map(|item| item.count), Some(0));
        assert!(cache.get(&paths[1]).is_none());

        for path in &paths {
            let _ = std::fs::remove_file(path);
        }
        let _ = std::fs::remove_file(&extra);
        let _ = std::fs::remove_dir(&dir);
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
