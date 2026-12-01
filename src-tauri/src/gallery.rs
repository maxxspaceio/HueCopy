use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use base64::{engine::general_purpose::STANDARD, Engine};
use oc_core::image_io::{encode_jpeg, load_rgb_image, resize_to_max};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

const THUMB_MAX_EDGE: u32 = 360;
const THUMB_QUALITY: u8 = 80;
const MAX_FOLDER_IMAGES: usize = 500;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryPhotoDto {
    pub path: String,
    pub name: String,
    pub thumb: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GalleryImportDto {
    pub photos: Vec<GalleryPhotoDto>,
    pub failed: usize,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct GalleryProgress {
    done: usize,
    total: usize,
    name: String,
}

#[tauri::command]
pub async fn import_folder(app: AppHandle, folder: String) -> Result<GalleryImportDto, String> {
    tauri::async_runtime::spawn_blocking(move || import_folder_inner(&app, Path::new(&folder)))
        .await
        .map_err(|error| format!("后台任务失败: {error}"))?
}

fn import_folder_inner(app: &AppHandle, folder: &Path) -> Result<GalleryImportDto, String> {
    if !folder.is_dir() {
        return Err(format!("文件夹不存在: {}", folder.display()));
    }

    let mut files: Vec<PathBuf> = std::fs::read_dir(folder)
        .map_err(|error| format!("无法读取文件夹: {error}"))?
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && is_supported(path))
        .collect();
    files.sort_by_cached_key(|path| {
        path.file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase()
    });
    files.truncate(MAX_FOLDER_IMAGES);

    if files.is_empty() {
        return Err("该文件夹中没有支持的照片（JPG / PNG / WebP / TIFF / HEIC / RAW）".into());
    }

    let cache_dir = app
        .path()
        .app_local_data_dir()
        .map_err(|error| format!("无法定位缩略图缓存目录: {error}"))?
        .join("thumbs");
    std::fs::create_dir_all(&cache_dir).map_err(|error| format!("无法创建缩略图缓存: {error}"))?;

    let total = files.len();
    let mut photos = Vec::with_capacity(total);
    let mut failed = 0usize;

    for (index, path) in files.iter().enumerate() {
        let name = path
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_string();
        match thumbnail_data_url(&cache_dir, path) {
            Ok(thumb) => photos.push(GalleryPhotoDto {
                path: path.to_string_lossy().into_owned(),
                name: name.clone(),
                thumb,
            }),
            Err(_) => failed += 1,
        }
        let _ = app.emit(
            "gallery-progress",
            GalleryProgress {
                done: index + 1,
                total,
                name,
            },
        );
    }

    Ok(GalleryImportDto { photos, failed })
}

fn is_supported(path: &Path) -> bool {
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .map(|value| value.to_ascii_lowercase());
    if matches!(
        extension.as_deref(),
        Some("jpg" | "jpeg" | "png" | "webp" | "tif" | "tiff")
    ) {
        return true;
    }
    #[cfg(windows)]
    return matches!(
        extension.as_deref(),
        Some(
            "heic" | "heif" | "raw" | "dng" | "cr2" | "cr3" | "nef" | "arw" | "raf" | "orf" | "rw2"
        )
    );
    #[cfg(not(windows))]
    false
}

fn thumbnail_data_url(cache_dir: &Path, path: &Path) -> Result<String, String> {
    let metadata = std::fs::metadata(path).map_err(|error| error.to_string())?;
    let modified = metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    let canonical = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());

    let mut hasher = DefaultHasher::new();
    canonical.hash(&mut hasher);
    metadata.len().hash(&mut hasher);
    modified.hash(&mut hasher);
    let cache_file = cache_dir.join(format!("{:016x}.jpg", hasher.finish()));

    if let Ok(bytes) = std::fs::read(&cache_file) {
        return Ok(data_url(&bytes));
    }

    let image = load_rgb_image(path).map_err(|error| error.to_string())?;
    let thumb = resize_to_max(&image, THUMB_MAX_EDGE);
    let bytes = encode_jpeg(&thumb, THUMB_QUALITY).map_err(|error| error.to_string())?;
    let _ = std::fs::write(&cache_file, &bytes);
    Ok(data_url(&bytes))
}

fn data_url(bytes: &[u8]) -> String {
    format!("data:image/jpeg;base64,{}", STANDARD.encode(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    #[test]
    fn only_known_extensions_are_accepted() {
        assert!(is_supported(Path::new("a.JPG")));
        assert!(is_supported(Path::new("b.jpeg")));
        assert!(is_supported(Path::new("c.png")));
        assert!(is_supported(Path::new("d.webp")));
        assert!(is_supported(Path::new("e.tif")));
        assert!(is_supported(Path::new("g.tiff")));
        #[cfg(windows)]
        assert!(is_supported(Path::new("h.heic")));
        assert!(!is_supported(Path::new("f")));
    }

    #[test]
    fn thumbnail_hits_the_disk_cache() {
        let stamp = std::process::id();
        let dir = std::env::temp_dir().join(format!("oc-thumbs-{stamp}"));
        let cache = dir.join("cache");
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::create_dir_all(&cache).unwrap();
        let source = dir.join("photo.png");
        RgbImage::from_fn(600, 400, |x, y| Rgb([x as u8, y as u8, 90]))
            .save(&source)
            .unwrap();

        let first = thumbnail_data_url(&cache, &source).unwrap();
        assert!(first.starts_with("data:image/jpeg;base64,"));
        let cached = std::fs::read_dir(&cache).unwrap().count();
        assert_eq!(cached, 1);

        let second = thumbnail_data_url(&cache, &source).unwrap();
        assert_eq!(first, second);
        assert_eq!(std::fs::read_dir(&cache).unwrap().count(), 1);

        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn thumbnails_are_downscaled() {
        let dir = std::env::temp_dir().join(format!("oc-thumb-size-{}", std::process::id()));
        let cache = dir.join("cache");
        std::fs::create_dir_all(&cache).unwrap();
        let source = dir.join("large.png");
        RgbImage::from_pixel(1200, 800, Rgb([40, 90, 140]))
            .save(&source)
            .unwrap();

        let url = thumbnail_data_url(&cache, &source).unwrap();
        let encoded = url.trim_start_matches("data:image/jpeg;base64,");
        let bytes = STANDARD.decode(encoded).unwrap();
        let decoded = image::load_from_memory(&bytes).unwrap();
        assert_eq!(decoded.width().max(decoded.height()), THUMB_MAX_EDGE);

        std::fs::remove_dir_all(&dir).unwrap();
    }
}
