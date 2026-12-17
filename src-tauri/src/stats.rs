//! Statistiques de stockage affichées sur l'écran d'accueil.

use crate::files;
use crate::links::Db;
use serde::Serialize;
use tauri::{AppHandle, Manager, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Storage {
    /// Taille de la base de données (liens, textes archivés, index de recherche)
    db_bytes: u64,
    /// Dont textes archivés
    text_bytes: i64,
    /// Fichiers enregistrés (PDF, images, vidéos, audio)
    files_bytes: u64,
    files_count: u64,
}

#[tauri::command]
pub fn storage_stats(app: AppHandle, db: State<Db>) -> Result<Storage, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let db_bytes = ["cairn.db", "cairn.db-wal", "cairn.db-shm"].iter().filter_map(|n| std::fs::metadata(dir.join(n)).ok()).map(|m| m.len()).sum();
    let mut files_bytes = 0u64;
    let mut files_count = 0u64;
    if let Ok(entries) = std::fs::read_dir(files::dir(&app)?) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            if name.ends_with(".partial") || name.starts_with("tmp-") {
                continue;
            }
            if let Ok(meta) = entry.metadata() {
                files_bytes += meta.len();
                if !name.contains(".thumb.") {
                    files_count += 1;
                }
            }
        }
    }
    let text_bytes: i64 = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT COALESCE(SUM(LENGTH(content)), 0) FROM archives", [], |r| r.get(0)).unwrap_or(0)
    };
    Ok(Storage { db_bytes, text_bytes, files_bytes, files_count })
}
