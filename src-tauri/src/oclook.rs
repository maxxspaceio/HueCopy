use std::io::{Read, Write};
use std::path::Path;

use base64::Engine;
use oc_core::stats::ImageStats;
use serde::{Deserialize, Serialize};
use tauri::State;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::library::{Library, LookDto, SaveLookRequest};

const SCHEMA_VERSION: u32 = 1;
const MANIFEST_NAME: &str = "look.json";
const CUBE_NAME: &str = "recipe.cube";
const COVER_JPEG: &str = "cover.jpg";
const COVER_PNG: &str = "cover.png";
const MAX_COVER_LEN: usize = 2_000_000;

const BASE64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

/// On-disk manifest for a `.oclook` package. A package is a ZIP archive whose
/// root contains this `look.json`, an optional baked `recipe.cube` and an
/// optional `cover.jpg` / `cover.png`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LookManifest {
    pub schema_version: u32,
    pub app_version: String,
    pub name: String,
    pub album: String,
    pub strength: f32,
    pub adjustments: oc_core::adjust::Adjustments,
    pub ref_stats: ImageStats,
    pub cover: Option<String>,
    pub created_at: u64,
}

/// Write a saved look out as a self-contained `.oclook` ZIP package.
pub fn export_look(look: &LookDto, output: &Path) -> Result<(), String> {
    let ref_stats: ImageStats = serde_json::from_str(&look.ref_stats)
        .map_err(|error| format!("参考图统计无效: {error}"))?;
    validate_cover(&look.cover)?;

    let manifest = LookManifest {
        schema_version: SCHEMA_VERSION,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        name: look.name.clone(),
        album: look.album.clone(),
        strength: look.strength,
        adjustments: look.adjustments.clone(),
        ref_stats,
        cover: look.cover.clone(),
        created_at: look.created_at,
    };
    let manifest_json = serde_json::to_vec_pretty(&manifest)
        .map_err(|error| format!("无法序列化 Look: {error}"))?;
    let cube = crate::recipe_cube::bake_recipe_cube_string(&look.adjustments)?;

    let file = std::fs::File::create(output).map_err(|error| format!("无法创建文件: {error}"))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .unix_permissions(0o644);

    zip.start_file(MANIFEST_NAME, options)
        .map_err(|error| error.to_string())?;
    zip.write_all(&manifest_json)
        .map_err(|error| error.to_string())?;

    zip.start_file(CUBE_NAME, options)
        .map_err(|error| error.to_string())?;
    zip.write_all(cube.as_bytes())
        .map_err(|error| error.to_string())?;

    if let Some((name, bytes)) = look.cover.as_deref().and_then(decode_data_url) {
        zip.start_file(name, options)
            .map_err(|error| error.to_string())?;
        zip.write_all(&bytes)
            .map_err(|error| error.to_string())?;
    }

    zip.finish().map_err(|error| error.to_string())?;
    Ok(())
}

/// Read and validate a `.oclook` package, returning its manifest.
pub fn import_look(path: &Path) -> Result<LookManifest, String> {
    let file = std::fs::File::open(path).map_err(|error| format!("无法打开文件: {error}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|error| format!("不是有效的 .oclook 文件: {error}"))?;
    let mut entry = archive
        .by_name(MANIFEST_NAME)
        .map_err(|_| "缺少 look.json，不是有效的 .oclook 文件".to_string())?;
    let mut json = String::new();
    entry
        .read_to_string(&mut json)
        .map_err(|error| format!("无法读取 look.json: {error}"))?;
    let manifest: LookManifest =
        serde_json::from_str(&json).map_err(|error| format!("look.json 格式无效: {error}"))?;
    if manifest.schema_version != SCHEMA_VERSION {
        return Err(format!(
            "不支持的 .oclook 版本: {}（当前支持 {SCHEMA_VERSION}）",
            manifest.schema_version
        ));
    }
    validate_cover(&manifest.cover)?;
    Ok(manifest)
}

#[tauri::command]
pub fn export_oclook(
    library: State<'_, Library>,
    look_id: String,
    output_path: String,
) -> Result<(), String> {
    let look = library.get(&look_id)?;
    export_look(&look, Path::new(&output_path))
}

#[tauri::command]
pub fn import_oclook(library: State<'_, Library>, path: String) -> Result<LookDto, String> {
    let manifest = import_look(Path::new(&path))?;
    let ref_stats =
        serde_json::to_string(&manifest.ref_stats).map_err(|error| error.to_string())?;
    let source = Path::new(&path)
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("import");
    let name = unique_name(&library, manifest.name)?;
    library.save(SaveLookRequest {
        name,
        ref_path: format!(".oclook:{source}"),
        ref_stats,
        cover: manifest.cover,
        album: manifest.album,
        strength: manifest.strength,
        adjustments: manifest.adjustments,
    })
}

fn unique_name(library: &Library, desired: String) -> Result<String, String> {
    let existing: std::collections::HashSet<String> =
        library.list()?.into_iter().map(|look| look.name).collect();
    let base = desired.trim();
    // Cap the base so the " (N)" suffix still fits the 80-char limit.
    let base: String = base.chars().take(74).collect();
    let base = if base.is_empty() { "Look".to_string() } else { base };
    if !existing.contains(&base) {
        return Ok(base);
    }
    for i in 2..=9999 {
        let candidate = format!("{base} ({i})");
        if !existing.contains(&candidate) {
            return Ok(candidate);
        }
    }
    Err("名称冲突过多，请重命名后重试".into())
}

fn validate_cover(cover: &Option<String>) -> Result<(), String> {
    if let Some(cover) = cover {
        if !cover.starts_with("data:image/") || cover.len() > MAX_COVER_LEN {
            return Err("Look 封面不是有效的图片数据".into());
        }
    }
    Ok(())
}

fn decode_data_url(data_url: &str) -> Option<(&'static str, Vec<u8>)> {
    let (header, b64) = data_url.split_once(',')?;
    let name = if header.contains("image/png") {
        COVER_PNG
    } else if header.contains("image/jpeg") || header.contains("image/jpg") {
        COVER_JPEG
    } else {
        return None;
    };
    let bytes = BASE64.decode(b64.trim()).ok()?;
    Some((name, bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use oc_core::adjust::Adjustments;
    use oc_core::stats::QUANTILE_COUNT;
    use rusqlite::Connection;

    fn stats() -> ImageStats {
        ImageStats {
            l_quantiles: [0.5; QUANTILE_COUNT],
            a_mean: 0.01,
            a_std: 0.02,
            b_mean: -0.01,
            b_std: 0.02,
            count: 16,
        }
    }

    fn sample_look() -> LookDto {
        LookDto {
            id: "look-1".into(),
            name: "Warm dusk".into(),
            ref_path: "C:/photos/warm.jpg".into(),
            ref_stats: serde_json::to_string(&stats()).unwrap(),
            cover: Some("data:image/png;base64,AAAA".into()),
            album: "Sunsets".into(),
            strength: 0.8,
            adjustments: Adjustments {
                exposure: 0.3,
                ..Adjustments::default()
            },
            created_at: 1_700_000_000_000,
            updated_at: 1_700_000_000_000,
        }
    }

    fn temp_dir(tag: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("oc-oclook-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn export_then_import_round_trips_core_fields() {
        let dir = temp_dir("roundtrip");
        let path = dir.join("warm.oclook");
        let look = sample_look();

        export_look(&look, &path).unwrap();
        assert!(path.exists());

        // The package is a real zip containing the expected entries.
        let file = std::fs::File::open(&path).unwrap();
        let archive = ZipArchive::new(file).unwrap();
        let names: Vec<String> = archive.file_names().map(|s| s.to_string()).collect();
        assert!(names.contains(&MANIFEST_NAME.to_string()));
        assert!(names.contains(&CUBE_NAME.to_string()));
        assert!(names.contains(&COVER_PNG.to_string()));

        let imported = import_look(&path).unwrap();
        assert_eq!(imported.schema_version, SCHEMA_VERSION);
        assert_eq!(imported.name, look.name);
        assert_eq!(imported.album, look.album);
        assert!((imported.strength - look.strength).abs() < 1e-6);
        assert!(
            (imported.adjustments.exposure - look.adjustments.exposure).abs() < 1e-6
        );
        let original = stats();
        assert_eq!(imported.ref_stats.count, original.count);
        for (a, b) in imported.ref_stats.l_quantiles.iter().zip(original.l_quantiles.iter()) {
            assert!((a - b).abs() < 1e-6);
        }
        assert!((imported.ref_stats.a_mean - original.a_mean).abs() < 1e-6);
        assert_eq!(imported.cover, look.cover);

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_non_zip_and_missing_manifest() {
        let dir = temp_dir("bad");
        let garbage = dir.join("garbage.oclook");
        std::fs::write(&garbage, b"not a zip").unwrap();
        assert!(import_look(&garbage).is_err());

        // A zip without look.json is rejected.
        let no_manifest = dir.join("no-manifest.oclook");
        let file = std::fs::File::create(&no_manifest).unwrap();
        let mut zip = ZipWriter::new(file);
        let options = SimpleFileOptions::default()
            .compression_method(CompressionMethod::Stored)
            .unix_permissions(0o644);
        zip.start_file("readme.txt", options).unwrap();
        zip.write_all(b"hi").unwrap();
        zip.finish().unwrap();
        assert!(import_look(&no_manifest).is_err());

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn import_collision_gets_suffixed_name() {
        let dir = temp_dir("collide");
        let library = Library::open(&dir.join("looks.sqlite3")).unwrap();
        let saved = library
            .save(SaveLookRequest {
                name: "Dup".into(),
                ref_path: "C:/r.jpg".into(),
                ref_stats: serde_json::to_string(&stats()).unwrap(),
                cover: None,
                album: String::new(),
                strength: 0.7,
                adjustments: Adjustments::default(),
            })
            .unwrap();
        assert_eq!(saved.name, "Dup");

        let pkg = dir.join("dup.oclook");
        export_look(&saved, &pkg).unwrap();
        let imported = import_oclook_inner(&library, &pkg);
        assert_eq!(imported.name, "Dup (2)");

        let again = import_oclook_inner(&library, &pkg);
        assert_eq!(again.name, "Dup (3)");

        drop(library);
        let _ = std::fs::remove_dir_all(&dir);
    }

    // Mirror of the command without Tauri State so tests can call it directly.
    fn import_oclook_inner(library: &Library, path: &std::path::Path) -> LookDto {
        let manifest = import_look(path).unwrap();
        let ref_stats = serde_json::to_string(&manifest.ref_stats).unwrap();
        let source = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("import");
        let name = unique_name(library, manifest.name).unwrap();
        library
            .save(SaveLookRequest {
                name,
                ref_path: format!(".oclook:{source}"),
                ref_stats,
                cover: manifest.cover,
                album: manifest.album,
                strength: manifest.strength,
                adjustments: manifest.adjustments,
            })
            .unwrap()
    }
}
