//! Commandes communes aux apps Aervorn : polices installées, dossier des données dans le Finder.

mod fonts;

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
        .invoke_handler(tauri::generate_handler![font_families, reveal_data_folder])
        .run(tauri::generate_context!())
        .expect("erreur au lancement de l'app");
}
