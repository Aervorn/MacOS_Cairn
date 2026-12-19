//! Sauvegarde de la base de Cairn dans iCloud Drive : un fichier par sauvegarde (copie cohérente de la base SQLite),
//! à la demande ou automatiquement (tous les jours ou toutes les semaines), avec un nombre de sauvegardes conservées.

use crate::links::{pause, Db};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager, State};

fn icloud_root() -> Option<PathBuf> {
    let home = std::env::var("HOME").ok()?;
    let root = PathBuf::from(home).join("Library/Mobile Documents/com~apple~CloudDocs");
    root.is_dir().then_some(root)
}

/// Dossier des sauvegardes (créé au besoin) ; « icloud » si iCloud Drive n'est pas disponible
fn backup_dir() -> Result<PathBuf, String> {
    let dir = icloud_root().ok_or_else(|| "icloud".to_string())?.join("Cairn").join("Sauvegardes");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn read_setting(conn: &Connection, key: &str) -> Option<String> {
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0)).optional().ok().flatten()
}

fn is_backup(name: &str) -> bool {
    name.starts_with("cairn-") && name.ends_with(".db")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    name: String,
    size: u64,
    modified: i64,
}

/// Sauvegardes présentes, de la plus récente à la plus ancienne
fn files(dir: &PathBuf) -> Vec<BackupFile> {
    let mut list: Vec<BackupFile> = std::fs::read_dir(dir)
        .map(|rd| {
            rd.filter_map(|e| e.ok())
                .filter_map(|e| {
                    let name = e.file_name().to_string_lossy().to_string();
                    if !is_backup(&name) {
                        return None;
                    }
                    let meta = e.metadata().ok()?;
                    let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_secs() as i64;
                    Some(BackupFile { name, size: meta.len(), modified })
                })
                .collect()
        })
        .unwrap_or_default();
    list.sort_by(|a, b| b.name.cmp(&a.name));
    list
}

/// Crée une sauvegarde puis supprime les plus anciennes au-delà du nombre à conserver
fn make_backup(conn: &Connection) -> Result<(), String> {
    let dir = backup_dir()?;
    let stamp = std::process::Command::new("date")
        .arg("+%Y-%m-%d_%H-%M-%S")
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| now().to_string());
    let target = dir.join(format!("cairn-{stamp}.db"));
    let partial = dir.join(format!("cairn-{stamp}.db.partial"));
    let _ = std::fs::remove_file(&partial);
    // VACUUM INTO : copie complète et cohérente de la base, même si l'app l'utilise
    conn.execute("VACUUM INTO ?1", params![partial.to_string_lossy().to_string()]).map_err(|e| e.to_string())?;
    std::fs::rename(&partial, &target).map_err(|e| e.to_string())?;
    let _ = conn.execute(
        "INSERT INTO settings (key, value) VALUES ('backup_last', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![now().to_string()],
    );
    let keep: usize = read_setting(conn, "backup_keep").and_then(|v| v.parse().ok()).filter(|n| *n > 0).unwrap_or(7);
    for old in files(&dir).into_iter().skip(keep) {
        let _ = std::fs::remove_file(dir.join(old.name));
    }
    Ok(())
}

/// Une sauvegarde automatique est due : fréquence choisie atteinte depuis la dernière
fn is_due(conn: &Connection) -> bool {
    let every: i64 = match read_setting(conn, "backup_frequency").as_deref() {
        Some("daily") => 86_400,
        Some("weekly") => 7 * 86_400,
        _ => return false,
    };
    let last: i64 = read_setting(conn, "backup_last").and_then(|v| v.parse().ok()).unwrap_or(0);
    now() - last >= every
}

#[tauri::command]
pub fn backup_now(db: State<Db>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    make_backup(&conn)
}

#[tauri::command]
pub fn list_backups() -> Result<Vec<BackupFile>, String> {
    Ok(files(&backup_dir()?))
}

/// Remplace toute la base par une sauvegarde, puis relance Cairn.
/// L'état actuel est d'abord sauvegardé : une restauration se rattrape en restaurant cette sauvegarde-là.
/// Erreurs : « invalid_backup » (fichier illisible ou qui ne vient pas de Cairn), « safety_backup » (la sauvegarde
/// de l'état actuel a échoué : rien n'est remplacé).
#[tauri::command]
pub async fn restore_backup(app: AppHandle, name: String) -> Result<(), String> {
    if !is_backup(&name) || name.contains('/') || name.contains("..") {
        return Err("invalid_backup".into());
    }
    let source = backup_dir()?.join(&name);
    // La sauvegarde doit être une base SQLite intacte, avec la table des liens
    {
        let check = Connection::open_with_flags(&source, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| "invalid_backup".to_string())?;
        let intact: String = check.query_row("PRAGMA quick_check", [], |r| r.get(0)).map_err(|_| "invalid_backup".to_string())?;
        let has_links: i64 = check
            .query_row("SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'links'", [], |r| r.get(0))
            .map_err(|_| "invalid_backup".to_string())?;
        if intact != "ok" || has_links == 0 {
            return Err("invalid_backup".into());
        }
    }
    // Copie mise de côté avant la sauvegarde de l'état actuel, qui peut supprimer les plus anciennes
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let live = dir.join("cairn.db");
    let staged = dir.join("cairn.db.restoring");
    std::fs::copy(&source, &staged).map_err(|e| e.to_string())?;
    let db = app.state::<Db>();
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    if let Err(e) = make_backup(&conn) {
        let _ = std::fs::remove_file(&staged);
        eprintln!("[cairn] restauration annulée, sauvegarde de l'état actuel impossible : {e}");
        return Err("safety_backup".into());
    }
    // La base ouverte est fermée (une base vide en mémoire prend sa place jusqu'à la relance), puis remplacée
    let placeholder = Connection::open_in_memory().map_err(|e| e.to_string())?;
    drop(std::mem::replace(&mut *conn, placeholder));
    for extra in ["cairn.db-wal", "cairn.db-shm"] {
        let _ = std::fs::remove_file(dir.join(extra));
    }
    std::fs::rename(&staged, &live).map_err(|e| e.to_string())?;
    drop(conn);
    app.restart();
}

/// Ouvre le dossier des sauvegardes dans le Finder
#[tauri::command]
pub fn reveal_backups() -> Result<(), String> {
    let dir = backup_dir()?;
    std::process::Command::new("open").arg(dir).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Fait la sauvegarde automatique si elle est due et si iCloud Drive est disponible
fn run_if_due(app: &AppHandle) {
    if icloud_root().is_none() {
        return;
    }
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return };
    if is_due(&conn) {
        if let Err(e) = make_backup(&conn) {
            eprintln!("[cairn] sauvegarde automatique impossible : {e}");
        }
    }
}

/// Sauvegardes automatiques : vérification peu après le lancement, puis toutes les 30 minutes
pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        pause(20_000).await;
        loop {
            run_if_due(&app);
            pause(30 * 60 * 1000).await;
        }
    });
}
