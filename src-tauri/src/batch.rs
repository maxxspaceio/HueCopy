use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use base64::{engine::general_purpose::STANDARD, Engine};
use image::RgbImage;
use oc_core::adjust::Adjustments;
use oc_core::export::apply_lut_to_image_adjusted;
use oc_core::image_io::{
    estimate_output_bytes, load_rgb_image, save_color_managed_image, OutputColorSpace, OutputFormat,
};
use oc_core::lut::{build_match_lut, validate_lut};
use oc_core::stats::{compute_stats, ImageStats};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

const MAX_REPORTED_ERRORS: usize = 20;

fn default_format() -> String {
    "jpg".into()
}

fn default_quality() -> u8 {
    92
}

fn default_naming() -> String {
    "{name}_HueCopy".into()
}

fn default_color_space() -> String {
    "srgb".into()
}

#[derive(Default)]
pub struct BatchState {
    active: Mutex<Option<Arc<AtomicBool>>>,
}

impl BatchState {
    fn begin(&self) -> Result<Arc<AtomicBool>, String> {
        let mut slot = self
            .active
            .lock()
            .map_err(|_| "批量任务状态不可用".to_string())?;
        if slot.is_some() {
            return Err("已有批量导出任务正在进行".into());
        }
        let flag = Arc::new(AtomicBool::new(false));
        *slot = Some(flag.clone());
        Ok(flag)
    }

    fn finish(&self, flag: &Arc<AtomicBool>) {
        if let Ok(mut slot) = self.active.lock() {
            if slot
                .as_ref()
                .is_some_and(|active| Arc::ptr_eq(active, flag))
            {
                *slot = None;
            }
        }
    }

    fn cancel(&self) -> bool {
        if let Ok(slot) = self.active.lock() {
            if let Some(flag) = slot.as_ref() {
                flag.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchExportRequest {
    pub photo_paths: Vec<String>,
    pub output_dir: Option<String>,
    pub mode: String,
    pub ref_stats: Option<String>,
    pub lut_b64: Option<String>,
    pub lut_size: u32,
    pub strength: f32,
    #[serde(default = "default_format")]
    pub format: String,
    #[serde(default = "default_quality")]
    pub quality: u8,
    #[serde(default = "default_color_space")]
    pub color_space: String,
    #[serde(default)]
    pub bit_depth: u8,
    #[serde(default = "default_naming")]
    pub naming: String,
    #[serde(default)]
    pub include_cube: bool,
    #[serde(default)]
    pub adjustments: Adjustments,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BatchProgressDto {
    done: usize,
    total: usize,
    path: String,
    name: String,
    ok: bool,
    error: Option<String>,
    bytes: u64,
    estimated_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchFailureDto {
    pub path: String,
    pub error: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchResultDto {
    pub exported: usize,
    pub failed: usize,
    pub canceled: bool,
    pub output_dir: String,
    /// Actual encoded bytes of successfully exported photos (excludes .cube).
    pub bytes: u64,
    /// Sum of preflight estimates for successfully exported photos.
    pub estimated_bytes: u64,
    pub elapsed_ms: u64,
    pub errors: Vec<BatchFailureDto>,
}

struct Prepared {
    ref_stats: Option<ImageStats>,
    lut: Option<Vec<u8>>,
    size: u32,
    strength: f32,
    format: OutputFormat,
    quality: u8,
    color_space: OutputColorSpace,
    bit_depth: u8,
    naming: String,
    include_cube: bool,
    adjustments: Adjustments,
}

impl Prepared {
    fn from_request(request: &BatchExportRequest) -> Result<Self, String> {
        let strength = request.strength.clamp(0.0, 1.0);
        let adjustments = request.adjustments.sanitized();
        let format = OutputFormat::parse(&request.format).map_err(|error| error.to_string())?;
        let color_space =
            OutputColorSpace::parse(&request.color_space).map_err(|error| error.to_string())?;
        let bit_depth = if request.bit_depth == 0 {
            8
        } else {
            request.bit_depth
        };
        if format != OutputFormat::Tiff && bit_depth != 8 {
            return Err("只有 TIFF 支持 16-bit 输出".into());
        }
        if !matches!(bit_depth, 8 | 16) {
            return Err(format!("不支持的位深度: {bit_depth}"));
        }
        let naming = request.naming.trim();
        let naming = if naming.is_empty() {
            default_naming()
        } else {
            naming.to_string()
        };
        let include_cube = request.include_cube;
        let base = match request.mode.as_str() {
            "adaptive" => {
                if include_cube {
                    return Err("自适应批量没有单一 LUT，无法随包导出 .cube".into());
                }
                let raw = request
                    .ref_stats
                    .as_deref()
                    .ok_or("自适应批量需要参考图统计，请先匹配色彩或应用 Look")?;
                let stats: ImageStats = serde_json::from_str(raw)
                    .map_err(|error| format!("参考图统计无效: {error}"))?;
                Self {
                    ref_stats: Some(stats),
                    lut: None,
                    size: request.lut_size.clamp(2, 65),
                    strength,
                    format,
                    quality: request.quality,
                    color_space,
                    bit_depth,
                    naming,
                    include_cube,
                    adjustments,
                }
            }
            "fixed" => {
                let size = request.lut_size;
                if !(2..=65).contains(&size) {
                    return Err(format!("LUT 尺寸无效: {size}"));
                }
                let encoded = request.lut_b64.as_deref().ok_or("固定批量需要当前 LUT")?;
                let lut = STANDARD
                    .decode(encoded.as_bytes())
                    .map_err(|error| format!("LUT 数据损坏: {error}"))?;
                validate_lut(&lut, size).map_err(|error| error.to_string())?;
                Self {
                    ref_stats: None,
                    lut: Some(lut),
                    size,
                    strength,
                    format,
                    quality: request.quality,
                    color_space,
                    bit_depth,
                    naming,
                    include_cube,
                    adjustments,
                }
            }
            other => return Err(format!("未知的批量模式: {other}")),
        };
        Ok(Self {
            quality: base.quality.clamp(1, 100),
            ..base
        })
    }

    fn write_cube(&self, output_dir: &Path) -> Result<(), String> {
        let Some(lut) = self.lut.as_deref() else {
            return Ok(());
        };
        let path = output_dir.join("HueCopy-recipe.cube");
        oc_core::lut::write_cube(lut, self.size, &path)
            .map(|_| ())
            .map_err(|error| format!("无法写出 .cube: {error}"))
    }
}

#[tauri::command]
pub async fn batch_export(
    app: AppHandle,
    request: BatchExportRequest,
    state: State<'_, BatchState>,
) -> Result<BatchResultDto, String> {
    let flag = state.begin()?;
    let worker_flag = flag.clone();
    let joined =
        tauri::async_runtime::spawn_blocking(move || run_batch(&app, request, &worker_flag)).await;
    state.finish(&flag);
    joined.map_err(|error| format!("后台任务失败: {error}"))?
}

#[tauri::command]
pub fn cancel_batch(state: State<'_, BatchState>) -> Result<bool, String> {
    Ok(state.cancel())
}

fn run_batch(
    app: &AppHandle,
    request: BatchExportRequest,
    cancel: &AtomicBool,
) -> Result<BatchResultDto, String> {
    if request.photo_paths.is_empty() {
        return Err("没有可导出的照片".into());
    }
    let prepared = Prepared::from_request(&request)?;
    let total = request.photo_paths.len();
    let output_dir = resolve_output_dir(&request)?;
    std::fs::create_dir_all(&output_dir).map_err(|error| format!("无法创建输出目录: {error}"))?;

    let started = Instant::now();
    let mut exported = 0usize;
    let mut failed = 0usize;
    let mut bytes = 0u64;
    let mut estimated_bytes = 0u64;
    let mut errors = Vec::new();
    let mut canceled = false;

    for (index, raw) in request.photo_paths.iter().enumerate() {
        if cancel.load(Ordering::Relaxed) {
            canceled = true;
            break;
        }

        let source = Path::new(raw);
        let name = source
            .file_name()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_string();
        let result = process_file(source, &output_dir, &prepared);
        let (ok, error, actual_bytes, estimate) = match result {
            Ok((_, actual, estimate)) => {
                exported += 1;
                bytes += actual;
                estimated_bytes += estimate;
                (true, None, actual, estimate)
            }
            Err(message) => {
                failed += 1;
                if errors.len() < MAX_REPORTED_ERRORS {
                    errors.push(BatchFailureDto {
                        path: raw.clone(),
                        error: message.clone(),
                    });
                }
                (false, Some(message), 0, 0)
            }
        };
        let _ = app.emit(
            "batch-progress",
            BatchProgressDto {
                done: index + 1,
                total,
                path: raw.clone(),
                name,
                ok,
                error,
                bytes: actual_bytes,
                estimated_bytes: estimate,
            },
        );
    }

    if exported > 0 && prepared.include_cube {
        prepared.write_cube(&output_dir)?;
    }

    Ok(BatchResultDto {
        exported,
        failed,
        canceled,
        output_dir: output_dir.to_string_lossy().into_owned(),
        bytes,
        estimated_bytes,
        elapsed_ms: started.elapsed().as_millis() as u64,
        errors,
    })
}

fn process_file(
    source: &Path,
    output_dir: &Path,
    prepared: &Prepared,
) -> Result<(PathBuf, u64, u64), String> {
    let image = load_rgb_image(source).map_err(|error| format!("无法读取图片: {error}"))?;
    let image = transform(image, prepared)?;
    let output = unique_output_path(output_dir, source, prepared.format, &prepared.naming);
    let estimate = estimate_output_bytes(
        image.width(),
        image.height(),
        match prepared.format {
            OutputFormat::Jpeg => "jpeg",
            OutputFormat::Png => "png",
            OutputFormat::Tiff => "tiff",
        },
        prepared.quality,
        prepared.bit_depth,
    )
    .map_err(|error| error.to_string())?;
    save_color_managed_image(
        &image,
        &output,
        prepared.format,
        prepared.color_space,
        prepared.bit_depth,
        prepared.quality,
    )
    .map_err(|error| format!("无法写入导出文件: {error}"))?;
    let bytes = std::fs::metadata(&output)
        .map_err(|error| format!("无法读取导出结果: {error}"))?
        .len();
    Ok((output, bytes, estimate))
}

fn transform(image: RgbImage, prepared: &Prepared) -> Result<RgbImage, String> {
    if let Some(reference) = &prepared.ref_stats {
        let target = compute_stats(&image);
        let lut = build_match_lut(reference, &target, prepared.size);
        apply_lut_to_image_adjusted(
            image,
            &lut,
            prepared.size,
            prepared.strength,
            &prepared.adjustments,
        )
        .map_err(|error| error.to_string())
    } else {
        let lut = prepared
            .lut
            .as_deref()
            .expect("fixed batch has a prepared LUT");
        apply_lut_to_image_adjusted(
            image,
            lut,
            prepared.size,
            prepared.strength,
            &prepared.adjustments,
        )
        .map_err(|error| error.to_string())
    }
}

fn resolve_output_dir(request: &BatchExportRequest) -> Result<PathBuf, String> {
    if let Some(dir) = request
        .output_dir
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return Ok(PathBuf::from(dir));
    }
    let first = request.photo_paths.first().ok_or("没有可导出的照片")?;
    let parent = Path::new(first)
        .parent()
        .ok_or("无法从照片路径推导输出目录")?;
    Ok(parent.join("HueCopy-output"))
}

fn sanitize_stem(value: &str) -> String {
    let cleaned: String = value
        .chars()
        .filter(|ch| {
            !ch.is_control() && !matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*')
        })
        .collect();
    cleaned.trim_matches([' ', '.']).to_string()
}

fn output_stem(naming: &str, stem: &str) -> String {
    let expanded = naming.replace("{name}", stem).replace("{原文件名}", stem);
    let mut safe = sanitize_stem(&expanded);
    for extension in [".jpg", ".jpeg", ".png", ".tif", ".tiff"] {
        if safe.to_ascii_lowercase().ends_with(extension) {
            safe.truncate(safe.len() - extension.len());
            break;
        }
    }
    if safe.is_empty() {
        format!("{stem}_HueCopy")
    } else {
        safe
    }
}

fn unique_output_path(
    output_dir: &Path,
    source: &Path,
    format: OutputFormat,
    naming: &str,
) -> PathBuf {
    let stem = source
        .file_stem()
        .and_then(|value| value.to_str())
        .filter(|value| !value.is_empty())
        .unwrap_or("photo");
    let base = output_stem(naming, stem);
    let extension = match format {
        OutputFormat::Jpeg => "jpg",
        OutputFormat::Png => "png",
        OutputFormat::Tiff => "tiff",
    };
    let mut candidate = output_dir.join(format!("{base}.{extension}"));
    let mut index = 2u32;
    while candidate.exists() {
        candidate = output_dir.join(format!("{base}-{index}.{extension}"));
        index += 1;
    }
    candidate
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgb;
    use oc_core::lut::identity_lut;

    fn test_batch_dir(label: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("oc-batch-{label}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn fixed_prepared(size: u32) -> Prepared {
        Prepared {
            ref_stats: None,
            lut: Some(identity_lut(size)),
            size,
            strength: 1.0,
            format: OutputFormat::Jpeg,
            quality: 92,
            color_space: OutputColorSpace::Srgb,
            bit_depth: 8,
            naming: default_naming(),
            include_cube: false,
            adjustments: Adjustments::default(),
        }
    }

    #[test]
    fn batch_state_rejects_concurrent_jobs_and_cancels() {
        let state = BatchState::default();
        let flag = state.begin().unwrap();
        assert!(state.begin().is_err());
        assert!(state.cancel());
        assert!(flag.load(Ordering::Relaxed));
        state.finish(&flag);
        assert!(state.begin().is_ok());
    }

    #[test]
    fn unique_output_names_do_not_overwrite() {
        let dir = std::env::temp_dir().join(format!("oc-batch-names-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("shot.jpg");
        std::fs::write(&source, b"x").unwrap();

        let first = unique_output_path(&dir, &source, OutputFormat::Jpeg, "{name}_HueCopy");
        assert_eq!(first.file_name().unwrap(), "shot_HueCopy.jpg");
        std::fs::write(&first, b"x").unwrap();
        let second = unique_output_path(&dir, &source, OutputFormat::Jpeg, "{name}_HueCopy");
        assert_eq!(second.file_name().unwrap(), "shot_HueCopy-2.jpg");

        let localized = unique_output_path(&dir, &source, OutputFormat::Png, "{原文件名}_HueCopy");
        assert_eq!(localized.file_name().unwrap(), "shot_HueCopy.png");

        let sanitized = unique_output_path(&dir, &source, OutputFormat::Jpeg, "坏/名字");
        assert_eq!(sanitized.file_name().unwrap(), "坏名字.jpg");

        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn tiff_batch_supports_display_p3_and_16_bit_container() {
        let dir = test_batch_dir("tiff16");
        let source = dir.join("source.png");
        RgbImage::from_pixel(8, 6, Rgb([128, 64, 32]))
            .save(&source)
            .unwrap();
        let request: BatchExportRequest = serde_json::from_value(serde_json::json!({
            "photoPaths": [source.to_string_lossy()],
            "mode": "fixed",
            "lutB64": STANDARD.encode(identity_lut(5)),
            "lutSize": 5,
            "strength": 1.0,
            "format": "tiff",
            "quality": 90,
            "colorSpace": "display-p3",
            "bitDepth": 16,
            "naming": "{name}_out"
        }))
        .unwrap();
        let prepared = Prepared::from_request(&request).unwrap();
        let (output, bytes, estimate) = process_file(&source, &dir, &prepared).unwrap();
        assert_eq!(bytes, std::fs::metadata(&output).unwrap().len());
        assert!(estimate >= bytes);
        assert_eq!(output.extension().unwrap(), "tiff");
        let decoded = image::open(&output).unwrap();
        assert_eq!(decoded.color(), image::ColorType::Rgb16);
        let rgb16 = decoded.to_rgb16();
        let pixel = rgb16.get_pixel(0, 0);
        // 16-bit TIFF stores each 8-bit sample in both bytes, and Display P3
        // conversion shifts the sRGB red channel slightly.
        assert_eq!(pixel[0] & 0xFF, pixel[0] >> 8);
        assert!(pixel[0] < 0x8080, "{pixel:?}");
        // image's TIFF decoder does not surface ICC tags for 16-bit samples, so
        // verify the profile signature ("acsp") directly in the file.
        let raw = std::fs::read(&output).unwrap();
        assert!(
            raw.windows(4).any(|window| window == b"acsp"),
            "Display P3 ICC should be embedded"
        );
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn batch_defaults_keep_existing_callers_valid() {
        let request: BatchExportRequest = serde_json::from_value(serde_json::json!({
            "photoPaths": ["a.jpg"], "mode": "fixed", "lutSize": 5, "strength": 1.0
        }))
        .unwrap();
        assert_eq!(request.color_space, "srgb");
        assert_eq!(request.bit_depth, 0);
        assert!(Prepared::from_request(&request).is_err());
        assert!(OutputFormat::parse("tif").is_ok());
        assert!(OutputColorSpace::parse("display-p3").is_ok());
    }

    #[test]
    fn fixed_batch_writes_a_readable_jpeg() {
        let dir = std::env::temp_dir().join(format!("oc-batch-fixed-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let source = dir.join("source.jpg");
        RgbImage::from_fn(64, 48, |x, y| Rgb([x as u8 * 3, y as u8 * 4, 120]))
            .save_with_format(&source, image::ImageFormat::Jpeg)
            .unwrap();

        let (output, actual, estimate) = process_file(&source, &dir, &fixed_prepared(17)).unwrap();
        assert_eq!(actual, std::fs::metadata(&output).unwrap().len());
        assert!(estimate > actual / 2);
        let decoded = image::open(&output).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (64, 48));

        let (second, _, _) = process_file(&source, &dir, &fixed_prepared(17)).unwrap();
        assert_ne!(second, output);

        std::fs::remove_dir_all(dir).unwrap();
    }
}
