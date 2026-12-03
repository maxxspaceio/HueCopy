mod batch;
mod batch_estimate;
mod cache;
mod commands;
mod gallery;
mod library;
mod oclook;
mod recipe_cube;
mod update;
#[cfg(windows)]
mod wic_jpeg;

use std::io::{Error as IoError, ErrorKind};
use std::path::Path;
use tauri::Manager;

const LEGACY_IDENTIFIER: &str = "ai.opencolorby.desktop";
const ROAMING_FILES: [&str; 4] = [
    "library.sqlite3",
    "library.sqlite3-wal",
    "library.sqlite3-shm",
    "update.json",
];

fn copy_missing_dir(source: &Path, target: &Path) {
    let Ok(entries) = std::fs::read_dir(source) else {
        return;
    };
    if std::fs::create_dir_all(target).is_err() {
        return;
    }
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name() else {
            continue;
        };
        let destination = target.join(name);
        if path.is_dir() {
            copy_missing_dir(&path, &destination);
        } else if !destination.exists() {
            let _ = std::fs::copy(&path, &destination);
        }
    }
}

fn migrate_legacy_data(data_dir: &Path, local_dir: &Path) {
    let Some(roaming_root) = data_dir.parent() else {
        return;
    };
    let legacy_roaming = roaming_root.join(LEGACY_IDENTIFIER);
    if data_dir.join("library.sqlite3").exists() {
        return;
    }
    if legacy_roaming.is_dir() {
        if std::fs::create_dir_all(data_dir).is_ok() {
            for name in ROAMING_FILES {
                let source = legacy_roaming.join(name);
                let destination = data_dir.join(name);
                if source.is_file() && !destination.exists() {
                    let _ = std::fs::copy(source, destination);
                }
            }
        }
    }
    if let Some(local_root) = local_dir.parent() {
        let legacy_local = local_root.join(LEGACY_IDENTIFIER);
        if legacy_local.is_dir() {
            copy_missing_dir(&legacy_local, local_dir);
        }
    }
}

/// Preferred startup window size in logical pixels.
const STARTUP_WINDOW_SIZE: (f64, f64) = (1280.0, 800.0);
/// Logical-pixel gap kept between the window and the work-area edges.
const STARTUP_WINDOW_MARGIN: f64 = 16.0;

/// Computes the logical window rectangle for startup: the preferred size
/// clamped to the monitor work area (excluding the taskbar) with a margin,
/// centered inside that work area.
///
/// Returns `(x, y, width, height)` relative to the work-area origin.
fn startup_window_rect(
    preferred: (f64, f64),
    work: (f64, f64),
    margin: f64,
) -> (f64, f64, f64, f64) {
    let max_width = (work.0 - margin).max(0.0);
    let max_height = (work.1 - margin).max(0.0);
    let width = preferred.0.min(max_width);
    let height = preferred.1.min(max_height);
    let x = (work.0 - width) / 2.0;
    let y = (work.1 - height) / 2.0;
    (x, y, width, height)
}

/// Sizes and centers the main window inside the current monitor's work area
/// (excluding the taskbar). A `center: true` window alone is placed against
/// the full screen, so on small displays the bottom edge can sit under the
/// taskbar.
fn center_main_window_in_work_area(app: &tauri::App) {
    use tauri::{LogicalPosition, LogicalSize};

    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let Ok(Some(monitor)) = window.current_monitor() else {
        return;
    };
    let scale = monitor.scale_factor();
    let area = monitor.work_area();
    let origin = (
        area.position.x as f64 / scale,
        area.position.y as f64 / scale,
    );
    let work = (
        area.size.width as f64 / scale,
        area.size.height as f64 / scale,
    );
    let (x, y, width, height) =
        startup_window_rect(STARTUP_WINDOW_SIZE, work, STARTUP_WINDOW_MARGIN);
    let _ = window.set_size(LogicalSize::new(width, height));
    let _ = window.set_position(LogicalPosition::new(origin.0 + x, origin.1 + y));
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(cache::StatsCache::default())
        .manage(cache::ImageCache::default())
        .manage(batch::BatchState::default())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let local_dir = app.path().app_local_data_dir()?;
            migrate_legacy_data(&data_dir, &local_dir);
            let library = library::Library::open(&data_dir.join("library.sqlite3"))
                .map_err(|message| IoError::new(ErrorKind::Other, message))?;
            app.manage(library);
            center_main_window_in_work_area(app);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::import_image,
            commands::match_colors,
            commands::match_with_stats,
            commands::suggest_adjustments,
            commands::export_photo,
            commands::export_cube,
            recipe_cube::export_recipe_cube,
            commands::import_cube,
            gallery::import_folder,
            library::list_looks,
            library::save_look,
            library::rename_look,
            library::set_look_album,
            library::set_look_cover,
            library::delete_look,
            oclook::export_oclook,
            oclook::import_oclook,
            batch::batch_export,
            batch_estimate::estimate_batch_output,
            batch::cancel_batch,
            update::check_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running HueCopy");
}

#[cfg(test)]
mod tests {
    use super::{startup_window_rect, STARTUP_WINDOW_MARGIN, STARTUP_WINDOW_SIZE};

    #[test]
    fn large_work_area_keeps_preferred_size_centered() {
        let (x, y, width, height) =
            startup_window_rect(STARTUP_WINDOW_SIZE, (1920.0, 1032.0), STARTUP_WINDOW_MARGIN);
        assert_eq!((width, height), STARTUP_WINDOW_SIZE);
        assert_eq!(x, (1920.0 - STARTUP_WINDOW_SIZE.0) / 2.0);
        assert_eq!(y, (1032.0 - STARTUP_WINDOW_SIZE.1) / 2.0);
    }

    #[test]
    fn small_work_area_clamps_height_and_stays_inside() {
        // 1366x768 laptop with a taskbar leaves ~728 logical px of height.
        let (x, y, width, height) =
            startup_window_rect(STARTUP_WINDOW_SIZE, (1366.0, 728.0), STARTUP_WINDOW_MARGIN);
        assert_eq!((width, height), (1280.0, 712.0));
        assert!(x >= 0.0 && y >= 0.0);
        assert!(y + height <= 728.0);
        assert!(x + width <= 1366.0);
    }

    #[test]
    fn tiny_work_area_stays_clamped_to_positive_size() {
        let (_, y, width, height) =
            startup_window_rect(STARTUP_WINDOW_SIZE, (900.0, 500.0), STARTUP_WINDOW_MARGIN);
        assert_eq!((width, height), (884.0, 484.0));
        assert!(y >= 0.0);
    }
}
