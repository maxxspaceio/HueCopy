use std::path::{Path, PathBuf};
use std::time::Instant;

use base64::{engine::general_purpose::STANDARD, Engine};
use oc_core::adjust::Adjustments;
use oc_core::export::apply_lut_to_image_adjusted;
use oc_core::image_io::{
    load_rgb_image, load_rgb_image_info, make_preview, save_color_managed_image, ExifMetadata,
    OutputColorSpace, OutputFormat,
};
use oc_core::lut::{build_match_lut, parse_cube, validate_lut, write_cube, DEFAULT_LUT_SIZE};
use oc_core::stats::{compute_stats, ImageStats};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::cache::{ImageCache, StatsCache};

const PREVIEW_MAX_EDGE: u32 = oc_core::contract::PREVIEW_MAX_EDGE;
const PREVIEW_QUALITY: u8 = oc_core::contract::PREVIEW_QUALITY as u8;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedImageDto {
    pub path: String,
    pub width: u32,
    pub height: u32,
    pub preview: String,
    pub preview_width: u32,
    pub preview_height: u32,
    pub elapsed_ms: u64,
    /// "sRGB", "Display P3", "Adobe RGB", or a generic profile label.
    pub source_color_space: String,
    pub has_icc_profile: bool,
    pub exif: ExifMetadata,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MatchResultDto {
    pub lut_b64: String,
    pub lut_size: u32,
    pub elapsed_ms: u64,
    pub ref_stats: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPhotoRequest {
    pub photo_path: String,
    pub output_path: String,
    pub lut_b64: String,
    pub lut_size: u32,
    pub strength: f32,
    #[serde(default)]
    pub quality: Option<u8>,
    /// Defaults to the output file extension for backwards compatibility.
    #[serde(default)]
    pub format: Option<String>,
    #[serde(default = "default_color_space")]
    pub color_space: String,
    #[serde(default)]
    pub bit_depth: u8,
    #[serde(default)]
    pub adjustments: Adjustments,
}

fn default_color_space() -> String {
    "srgb".into()
}

impl ExportPhotoRequest {
    fn output_format(&self) -> Result<OutputFormat, String> {
        match self.format.as_deref() {
            Some(value) => OutputFormat::parse(value).map_err(|error| error.to_string()),
            None => {
                let extension = Path::new(&self.output_path)
                    .extension()
                    .and_then(|value| value.to_str())
                    .unwrap_or_default();
                OutputFormat::parse(extension).map_err(|error| error.to_string())
            }
        }
    }

    fn bit_depth(&self) -> u8 {
        if self.bit_depth == 0 {
            8
        } else {
            self.bit_depth
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPhotoResultDto {
    pub output_path: String,
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
    pub elapsed_ms: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportCubeRequest {
    pub output_path: String,
    pub lut_b64: String,
    pub lut_size: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportCubeResultDto {
    pub output_path: String,
    pub bytes: u64,
    pub elapsed_ms: u64,
}

#[tauri::command]
pub async fn import_image(
    path: String,
    cache: State<'_, StatsCache>,
    images: State<'_, ImageCache>,
) -> Result<ImportedImageDto, String> {
    let cache_key = path.clone();
    let image_key = path.clone();
    let (dto, stats, image) = tauri::async_runtime::spawn_blocking(
        move || -> Result<(ImportedImageDto, ImageStats, image::RgbImage), String> {
            let started = Instant::now();
            let source = PathBuf::from(&path);
            let loaded =
                load_rgb_image_info(&source).map_err(|error| format!("无法读取图片: {error}"))?;
            let image = loaded.image;

            // Stats are cheap next to preview encoding, so overlap them.
            let (preview, stats) = std::thread::scope(|scope| {
                let stats = scope.spawn(|| compute_stats(&image));
                let preview = make_preview(&image, PREVIEW_MAX_EDGE, PREVIEW_QUALITY);
                (preview, stats.join().expect("stats thread panicked"))
            });
            let preview = preview.map_err(|error| format!("无法生成预览: {error}"))?;

            Ok((
                ImportedImageDto {
                    path,
                    width: image.width(),
                    height: image.height(),
                    preview: preview.data_url,
                    preview_width: preview.width,
                    preview_height: preview.height,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    source_color_space: loaded.source_color_space,
                    has_icc_profile: loaded.has_icc_profile,
                    exif: loaded.exif,
                },
                stats,
                image,
            ))
        },
    )
    .await
    .map_err(|error| format!("后台任务失败: {error}"))??;

    cache.insert(Path::new(&cache_key), stats);
    images.insert(Path::new(&image_key), image);
    Ok(dto)
}

#[tauri::command]
pub async fn suggest_adjustments(
    image_path: String,
    cache: State<'_, StatsCache>,
) -> Result<Vec<oc_core::suggest::ColorSuggestion>, String> {
    let source = PathBuf::from(&image_path);
    if let Some(cached) = cache.get(&source) {
        return Ok(oc_core::suggest::suggest_adjustments(&cached));
    }

    let stats = tauri::async_runtime::spawn_blocking(move || -> Result<ImageStats, String> {
        let loaded = load_rgb_image_info(&source)
            .map_err(|error| format!("无法读取图片: {error}"))?;
        Ok(compute_stats(&loaded.image))
    })
    .await
    .map_err(|error| format!("后台任务失败: {error}"))??;

    cache.insert(Path::new(&image_path), stats.clone());
    Ok(oc_core::suggest::suggest_adjustments(&stats))
}

#[tauri::command]
pub async fn match_colors(
    reference_path: String,
    target_path: String,
    lut_size: Option<u32>,
    cache: State<'_, StatsCache>,
    images: State<'_, ImageCache>,
) -> Result<MatchResultDto, String> {
    let cached_reference = cache.get(Path::new(&reference_path));
    let cached_target = cache.get(Path::new(&target_path));
    let reference_key = reference_path.clone();
    let target_key = target_path.clone();

    let (dto, reference_stats, target_stats) = tauri::async_runtime::spawn_blocking(
        move || -> Result<(MatchResultDto, ImageStats, ImageStats), String> {
            let started = Instant::now();
            let size = lut_size.unwrap_or(DEFAULT_LUT_SIZE).clamp(2, 65);

            let reference_stats = match cached_reference {
                Some(stats) => stats,
                None => {
                    let reference = load_rgb_image(&PathBuf::from(&reference_path))
                        .map_err(|error| format!("无法读取参考图: {error}"))?;
                    compute_stats(&reference)
                }
            };
            let target_stats = match cached_target {
                Some(stats) => stats,
                None => {
                    let target = load_rgb_image(&PathBuf::from(&target_path))
                        .map_err(|error| format!("无法读取目标图: {error}"))?;
                    compute_stats(&target)
                }
            };

            let lut = build_match_lut(&reference_stats, &target_stats, size);
            let ref_stats = serde_json::to_string(&reference_stats)
                .map_err(|error| format!("无法序列化参考图统计: {error}"))?;

            Ok((
                MatchResultDto {
                    lut_b64: STANDARD.encode(lut),
                    lut_size: size,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    ref_stats,
                },
                reference_stats,
                target_stats,
            ))
        },
    )
    .await
    .map_err(|error| format!("后台任务失败: {error}"))??;

    cache.insert(Path::new(&reference_key), reference_stats);
    cache.insert(Path::new(&target_key), target_stats);
    if reference_key != target_key {
        // Reference pixels are only needed for import-time stats; keep the target for export.
        drop(images.take(Path::new(&reference_key)));
    }
    Ok(dto)
}

#[tauri::command]
pub async fn match_with_stats(
    target_path: String,
    ref_stats: String,
    lut_size: Option<u32>,
    cache: State<'_, StatsCache>,
) -> Result<MatchResultDto, String> {
    let cached_target = cache.get(Path::new(&target_path));
    let target_key = target_path.clone();

    let (dto, target_stats) = tauri::async_runtime::spawn_blocking(
        move || -> Result<(MatchResultDto, ImageStats), String> {
            let started = Instant::now();
            let reference: ImageStats = serde_json::from_str(&ref_stats)
                .map_err(|error| format!("参考图统计无效: {error}"))?;
            let canonical = serde_json::to_string(&reference)
                .map_err(|error| format!("无法序列化参考图统计: {error}"))?;
            let size = lut_size.unwrap_or(DEFAULT_LUT_SIZE).clamp(2, 65);

            let target_stats = match cached_target {
                Some(stats) => stats,
                None => {
                    let target = load_rgb_image(&PathBuf::from(&target_path))
                        .map_err(|error| format!("无法读取目标图: {error}"))?;
                    compute_stats(&target)
                }
            };

            let lut = build_match_lut(&reference, &target_stats, size);
            Ok((
                MatchResultDto {
                    lut_b64: STANDARD.encode(lut),
                    lut_size: size,
                    elapsed_ms: started.elapsed().as_millis() as u64,
                    ref_stats: canonical,
                },
                target_stats,
            ))
        },
    )
    .await
    .map_err(|error| format!("后台任务失败: {error}"))??;

    cache.insert(Path::new(&target_key), target_stats);
    Ok(dto)
}

#[tauri::command]
pub async fn export_photo(
    request: ExportPhotoRequest,
    images: State<'_, ImageCache>,
) -> Result<ExportPhotoResultDto, String> {
    let cached_image = images.take(Path::new(&request.photo_path));
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let lut = STANDARD
            .decode(request.lut_b64.as_bytes())
            .map_err(|error| format!("LUT 数据损坏: {error}"))?;
        validate_lut(&lut, request.lut_size).map_err(|error| error.to_string())?;

        let output = PathBuf::from(&request.output_path);
        let image = match cached_image {
            Some(image) => image,
            None => load_rgb_image(&PathBuf::from(&request.photo_path))
                .map_err(|error| format!("无法读取图片: {error}"))?,
        };
        let width = image.width();
        let height = image.height();
        let image = apply_lut_to_image_adjusted(
            image,
            &lut,
            request.lut_size,
            request.strength,
            &request.adjustments,
        )
        .map_err(|error| error.to_string())?;
        let quality = request.quality.unwrap_or(90).clamp(1, 100);
        let format = request.output_format()?;
        let color_space =
            OutputColorSpace::parse(&request.color_space).map_err(|error| error.to_string())?;
        save_color_managed_image(
            &image,
            &output,
            format,
            color_space,
            request.bit_depth(),
            quality,
        )
        .map_err(|error| format!("无法写入导出文件: {error}"))?;

        let bytes = std::fs::metadata(&output)
            .map_err(|error| format!("无法读取导出结果: {error}"))?
            .len();

        Ok(ExportPhotoResultDto {
            output_path: request.output_path,
            width,
            height,
            bytes,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|error| format!("后台任务失败: {error}"))?
}

#[tauri::command]
pub async fn export_cube(request: ExportCubeRequest) -> Result<ExportCubeResultDto, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let lut = STANDARD
            .decode(request.lut_b64.as_bytes())
            .map_err(|error| format!("LUT 数据损坏: {error}"))?;
        let output = PathBuf::from(&request.output_path);
        let bytes =
            write_cube(&lut, request.lut_size, &output).map_err(|error| error.to_string())?;

        Ok(ExportCubeResultDto {
            output_path: request.output_path,
            bytes,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|error| format!("后台任务失败: {error}"))?
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportCubeDto {
    pub lut_b64: String,
    pub lut_size: u32,
    pub elapsed_ms: u64,
}

#[tauri::command]
pub async fn import_cube(path: String) -> Result<ImportCubeDto, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let started = Instant::now();
        let contents =
            std::fs::read_to_string(&path).map_err(|error| format!("无法读取 .cube: {error}"))?;
        let (lut, size) = parse_cube(&contents).map_err(|error| error.to_string())?;
        Ok(ImportCubeDto {
            lut_b64: STANDARD.encode(lut),
            lut_size: size,
            elapsed_ms: started.elapsed().as_millis() as u64,
        })
    })
    .await
    .map_err(|error| format!("后台任务失败: {error}"))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(json: serde_json::Value) -> ExportPhotoRequest {
        serde_json::from_value(json).unwrap()
    }

    #[test]
    fn old_export_requests_default_to_extension_and_srgb() {
        let request = request(serde_json::json!({
            "photoPath": "source.jpg", "outputPath": "out.tiff", "lutB64": "", "lutSize": 2, "strength": 0.0
        }));
        assert_eq!(request.output_format().unwrap(), OutputFormat::Tiff);
        assert_eq!(request.bit_depth(), 8);
        assert_eq!(
            OutputColorSpace::parse(&request.color_space).unwrap(),
            OutputColorSpace::Srgb
        );
    }

    #[test]
    fn explicit_export_format_and_color_space_are_parsed() {
        let request = request(serde_json::json!({
            "photoPath": "source.jpg", "outputPath": "out.bin", "lutB64": "", "lutSize": 2, "strength": 0.0,
            "format": "jpeg", "colorSpace": "display-p3", "bitDepth": 16
        }));
        assert_eq!(request.output_format().unwrap(), OutputFormat::Jpeg);
        assert_eq!(request.bit_depth(), 16);
        assert_eq!(
            OutputColorSpace::parse(&request.color_space).unwrap(),
            OutputColorSpace::DisplayP3
        );
    }
}
