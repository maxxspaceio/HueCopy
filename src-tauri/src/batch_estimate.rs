use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchEstimate {
    pub min_bytes: u64,
    pub max_bytes: u64,
    pub measured: usize,
    pub failed: usize,
}

#[tauri::command]
pub async fn estimate_batch_output(
    paths: Vec<String>,
    format: String,
    quality: u8,
    bit_depth: u8,
) -> Result<BatchEstimate, String> {
    tauri::async_runtime::spawn_blocking(move || {
        if !matches!(format.as_str(), "jpg" | "png" | "tiff") {
            return Err("不支持的导出格式".into());
        }
        if bit_depth != 8 && bit_depth != 16 {
            return Err("位深必须为 8 或 16".into());
        }
        let mut min_bytes = 0u64;
        let mut max_bytes = 0u64;
        let mut measured = 0usize;
        let mut failed = 0usize;
        for path in paths {
            let Ok(reader) =
                image::ImageReader::open(&path).and_then(|reader| reader.with_guessed_format())
            else {
                failed += 1;
                continue;
            };
            let Ok((width, height)) = reader.into_dimensions() else {
                failed += 1;
                continue;
            };
            let pixels = width as u64 * height as u64;
            let (min, max) = match format.as_str() {
                "jpg" => {
                    let factor = 0.06 + (quality.clamp(40, 100) as f64 - 40.0) / 60.0 * 0.42;
                    (
                        (pixels as f64 * factor * 0.55) as u64,
                        (pixels as f64 * factor * 1.8) as u64,
                    )
                }
                "png" => ((pixels as f64 * 0.35) as u64, (pixels as f64 * 1.45) as u64),
                _ => (
                    pixels * 3 * bit_depth as u64 / 8 + 2048,
                    pixels * 3 * bit_depth as u64 / 8 + 2048,
                ),
            };
            min_bytes += min;
            max_bytes += max;
            measured += 1;
        }
        Ok(BatchEstimate {
            min_bytes,
            max_bytes,
            measured,
            failed,
        })
    })
    .await
    .map_err(|error| format!("后台任务失败: {error}"))?
}
