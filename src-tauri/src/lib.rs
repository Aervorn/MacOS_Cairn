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

/// Quitte puis rouvre Cairn, au premier plan. La relance de Tauri (`open -g`) laisserait la nouvelle fenêtre derrière les autres.
/// Un petit script attend la fin de cet exemplaire, puis ouvre l'app. En développement (pas de Cairn.app), ou si le script ne part pas : la relance de Tauri.
#[tauri::command]
fn relaunch(app: tauri::AppHandle) {
    let exe = std::env::current_exe().unwrap_or_default();
    // Cairn.app/Contents/MacOS/cairn
    let Some(bundle) = exe.ancestors().nth(3).filter(|p| p.extension().is_some_and(|e| e == "app")) else {
        return app.request_restart();
    };
    let script = std::process::Command::new("/bin/sh")
        .args(["-c", r#"while /bin/kill -0 "$1" 2>/dev/null; do /bin/sleep 0.1; done; exec /usr/bin/open -n "$2""#, "sh"])
        .arg(std::process::id().to_string())
        .arg(bundle)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn();
    match script {
        Ok(_) => app.exit(0),
        Err(_) => app.request_restart(),
    }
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
            // Après une restauration : les fichiers inconnus de la base restaurée sont mis de côté, pas effacés
            if let Err(e) = files::settle_restore(&app.path().app_data_dir()?, &conn) {
                eprintln!("[cairn] restauration : fichiers non rangés, nouvel essai au prochain lancement ({e})");
            }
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
            relaunch,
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
            links::work_in_progress,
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
