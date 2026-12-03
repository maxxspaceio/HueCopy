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
