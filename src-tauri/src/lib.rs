//! Commandes communes aux apps Aervorn : polices installées, dossier des données dans le Finder.

mod adblock;
mod backup;
mod bridge;
mod capture;
mod files;
mod health;
mod highlights;
mod fonts;
mod folders;
mod import;
mod links;
mod live;
mod menu;
mod pdf;
mod sites;
mod stats;
mod tags;
mod video;

use std::sync::Mutex;
use tauri::Manager;


/// Familles de polices installées sur le Mac, pour le réglage de la police de l'interface
#[tauri::command]
async fn font_families(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    let dirs = fonts::font_dirs(&home);
    // Quelques centaines de fichiers : hors du fil principal
    tauri::async_runtime::spawn_blocking(move || fonts::families(&dirs)).await.map_err(|e| e.to_string())
}

/// Montre le dossier des données de l'app dans le Finder (carte du bas de la barre latérale)
#[tauri::command]
fn reveal_data_folder(app: tauri::AppHandle) -> Result<(), String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::process::Command::new("open").arg(&dir).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        // Seule la fenêtre principale garde sa taille et sa position : le plugin afficherait sinon toute nouvelle fenêtre,
        // y compris celle, cachée, qui lit les pages à archiver
        .plugin(tauri_plugin_window_state::Builder::default().with_filter(|label| label == "main").build())
        .plugin(tauri_plugin_notification::init())
        .plugin(capture::plugin())
        .plugin(tauri_plugin_deep_link::init())
        .on_menu_event(|app, event| menu::on_event(app, event.id().as_ref()))
        .setup(|app| {
            // En attendant la langue de l'interface (`set_menu_language`), celle de macOS
            menu::install(app.handle(), if capture::system_french() { "fr" } else { "en" });
            let conn = links::open_db(app.handle())?;
            app.manage(links::Db(Mutex::new(conn)));
            app.manage(links::Busy::default());
            backup::start(app.handle().clone());
            capture::init(app.handle());
            bridge::start(app.handle().clone());
            // Bouton « + Cairn » des navigateurs : adresses cairn://add?url=…, au lancement comme pendant l'exécution
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    for u in urls {
                        capture::open_url(app.handle(), u.as_str());
                    }
                }
                let handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    for u in event.urls() {
                        capture::open_url(&handle, u.as_str());
                    }
                });
            }
            files::sweep(app.handle());
            health::start_auto(app.handle().clone());
            let thumbs = app.handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                files::backfill_thumbnails(&thumbs);
                files::backfill_text(&thumbs);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            font_families,
            reveal_data_folder,
            links::add_link,
            links::list_links,
            links::search_links,
            links::link_counts,
            links::rename_link,
            links::set_inbox,
            links::set_link_note,
            links::delete_link,
            links::restore_link,
            links::purge_link,
            links::empty_trash,
            links::reset_data,
            links::archive_links,
            links::delete_archives,
            links::set_read,
            files::get_file,
            files::reveal_file,
            files::open_file,
            files::import_files,
            stats::storage_stats,
            video::video_tool,
            video::download_video,
            capture::set_capture_shortcut,
            live::live_open,
            live::live_bounds,
            live::live_close,
            live::live_visible,
            links::open_url,
            links::save_text_file,
            links::print_page,
            pdf::export_pdf,
            import::read_text_file,
            import::import_links,
            backup::backup_now,
            backup::list_backups,
            backup::reveal_backups,
            backup::restore_backup,
            sites::list_login_sites,
            sites::site_login,
            sites::site_logout,
            sites::site_remove,
            links::get_archive,
            links::archive_link,
            links::archive_status,
            links::get_setting,
            links::set_setting,
            folders::list_folders,
            folders::create_folder,
            folders::update_folder,
            folders::delete_folder,
            folders::set_link_folder,
            folders::icns_to_png,
            bridge::bridge_info,
            bridge::reveal_extension,
            menu::set_menu_language,
            health::check_links,
            health::check_info,
            health::find_duplicates,
            health::keep_duplicate,
            health::ignore_duplicates,
            highlights::list_highlights,
            highlights::add_highlight,
            highlights::update_highlight,
            highlights::delete_highlight,
            tags::list_tags,
            tags::create_tag,
            tags::update_tag,
            tags::delete_tag,
            tags::set_link_tags
        ])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'app");
}
