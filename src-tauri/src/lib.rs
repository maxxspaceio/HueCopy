mod batch;
mod cache;
mod commands;
mod gallery;
mod library;
mod update;
#[cfg(windows)]
mod wic_jpeg;

use std::io::{Error as IoError, ErrorKind};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .manage(cache::StatsCache::default())
        .manage(cache::ImageCache::default())
        .manage(batch::BatchState::default())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            let library = library::Library::open(&data_dir.join("library.sqlite3"))
                .map_err(|message| IoError::new(ErrorKind::Other, message))?;
            app.manage(library);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::import_image,
            commands::match_colors,
            commands::match_with_stats,
            commands::export_photo,
            commands::export_cube,
            commands::import_cube,
            gallery::import_folder,
            library::list_looks,
            library::save_look,
            library::rename_look,
            library::set_look_album,
            library::set_look_cover,
            library::delete_look,
            batch::batch_export,
            batch::cancel_batch,
            update::check_update
        ])
        .run(tauri::generate_context!())
        .expect("error while running OpenColorby");
}