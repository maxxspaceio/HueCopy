use oc_core::adjust::Adjustments;
use oc_core::lut::{cube_string, identity_lut};
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecipeCubeResult {
    pub output_path: String,
    pub bytes: u64,
}

/// Bake a standalone 33³ LUT from the adjustment stack.
///
/// Spatial / non-LUT effects (clarity, grain, skin protection) are zeroed so the
/// result is usable as a plain 3D LUT in other applications. Used both by the
/// "导出 .cube" command and by the `.oclook` package writer.
pub fn bake_recipe_cube_string(adjustments: &Adjustments) -> Result<String, String> {
    let size = 33u32;
    let mut settings = adjustments.sanitized();
    settings.clarity = 0.0;
    settings.grain = 0.0;
    settings.skin_protection = 0.0;
    let identity = identity_lut(size);
    let n = size as usize;
    let lut: Vec<u8> = identity
        .chunks_exact(3)
        .flat_map(|source| {
            let output = oc_core::adjust::apply_adjustments(
                [
                    source[0] as f32 / 255.0,
                    source[1] as f32 / 255.0,
                    source[2] as f32 / 255.0,
                ],
                &settings,
            );
            [
                (output[0].clamp(0.0, 1.0) * 255.0).round() as u8,
                (output[1].clamp(0.0, 1.0) * 255.0).round() as u8,
                (output[2].clamp(0.0, 1.0) * 255.0).round() as u8,
            ]
        })
        .collect();
    debug_assert_eq!(lut.len(), n * n * n * 3);
    let contents = cube_string(&lut, size).map_err(|error| error.to_string())?;
    let contents = contents.replacen(
        "TITLE \"HueCopy Look\"",
        "TITLE \"HueCopy Recipe (clarity/grain/skin-protection excluded)\"",
        1,
    );
    Ok(contents)
}

#[tauri::command]
pub async fn export_recipe_cube(
    output_path: String,
    adjustments: Adjustments,
) -> Result<RecipeCubeResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let contents = bake_recipe_cube_string(&adjustments)?;
        let bytes = contents.len() as u64;
        std::fs::write(&output_path, contents).map_err(|error| error.to_string())?;
        Ok(RecipeCubeResult { output_path, bytes })
    })
    .await
    .map_err(|error| format!("后台任务失败: {error}"))?
}
