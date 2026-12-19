//! Dossiers : arborescence libre (dossiers dans des dossiers), avec une icône facultative (un emoji).

use crate::links::Db;
use rusqlite::params;
use serde::Serialize;
use tauri::State;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    id: i64,
    parent_id: Option<i64>,
    name: String,
    icon: Option<String>,
    /// Nombre de liens rangés directement dans ce dossier (sans les sous-dossiers)
    count: i64,
}

fn clean_name(name: &str) -> Result<String, String> {
    let n = name.trim();
    if n.is_empty() {
        return Err("empty_name".into());
    }
    Ok(n.chars().take(80).collect())
}

/// Icône d'un dossier : un emoji, « lucide:Nom », ou une petite image PNG (adresse « data: » produite par l'app)
fn clean_icon(icon: Option<String>) -> Option<String> {
    icon.map(|i| {
        let i = i.trim();
        if i.starts_with("data:image/png;base64,") {
            if i.len() <= 200_000 { i.to_string() } else { String::new() }
        } else if let Some(rest) = i.strip_prefix("lucide:") {
            // « lucide:Nom » ou « lucide:Nom:3 » (numéro de la couleur dans la palette)
            let (name, color) = rest.split_once(':').unwrap_or((rest, ""));
            let name: String = name.chars().filter(|c| c.is_ascii_alphanumeric()).take(40).collect();
            match color.parse::<u8>() {
                Ok(c) if c < 10 => format!("lucide:{name}:{c}"),
                _ => format!("lucide:{name}"),
            }
        } else if i.starts_with("data:") {
            String::new()
        } else {
            i.chars().take(8).collect()
        }
    })
    .filter(|i| !i.is_empty())
}

fn read(conn: &rusqlite::Connection, id: i64) -> Result<Folder, String> {
    conn.query_row(
        "SELECT id, parent_id, name, icon, (SELECT COUNT(*) FROM links WHERE folder_id = folders.id AND deleted_at IS NULL) FROM folders WHERE id = ?1",
        params![id],
        |r| Ok(Folder { id: r.get(0)?, parent_id: r.get(1)?, name: r.get(2)?, icon: r.get(3)?, count: r.get(4)? }),
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_folders(db: State<Db>) -> Result<Vec<Folder>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT id, parent_id, name, icon, (SELECT COUNT(*) FROM links WHERE folder_id = folders.id AND deleted_at IS NULL)
             FROM folders ORDER BY name COLLATE NOCASE, id",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok(Folder { id: r.get(0)?, parent_id: r.get(1)?, name: r.get(2)?, icon: r.get(3)?, count: r.get(4)? }))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_folder(db: State<Db>, parent_id: Option<i64>, name: String, icon: Option<String>) -> Result<Folder, String> {
    let name = clean_name(&name)?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("INSERT INTO folders (parent_id, name, icon) VALUES (?1, ?2, ?3)", params![parent_id, name, clean_icon(icon)])
        .map_err(|e| e.to_string())?;
    read(&conn, conn.last_insert_rowid())
}

#[tauri::command]
pub fn update_folder(db: State<Db>, id: i64, name: String, icon: Option<String>) -> Result<(), String> {
    let name = clean_name(&name)?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE folders SET name = ?1, icon = ?2 WHERE id = ?3", params![name, clean_icon(icon), id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Supprime le dossier et ses sous-dossiers ; les liens qu'ils contenaient ne sont pas supprimés (ils n'ont plus de dossier)
#[tauri::command]
pub fn delete_folder(db: State<Db>, id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("DELETE FROM folders WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Range un lien dans un dossier (il quitte alors la boîte de réception) ou le sort de son dossier (`None`)
#[tauri::command]
pub fn set_link_folder(db: State<Db>, id: i64, folder_id: Option<i64>) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "UPDATE links SET folder_id = ?1, inbox = CASE WHEN ?1 IS NULL THEN inbox ELSE 0 END WHERE id = ?2",
        params![folder_id, id],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// Convertit une icône macOS (.icns, reçue telle quelle) en PNG de 256 px au plus, avec l'outil « sips » de macOS :
/// la vue web ne sait pas lire ce format.
#[tauri::command]
pub async fn icns_to_png(request: tauri::ipc::Request<'_>) -> Result<tauri::ipc::Response, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("invalid".into()) };
    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let dir = std::env::temp_dir();
    let input = dir.join(format!("cairn-icon-{}-{stamp}.icns", std::process::id()));
    let output = input.with_extension("png");
    std::fs::write(&input, bytes).map_err(|e| e.to_string())?;
    let status = std::process::Command::new("/usr/bin/sips")
        .args(["-s", "format", "png", "-Z", "256"])
        .arg(&input)
        .arg("--out")
        .arg(&output)
        .output();
    let png = match status {
        Ok(o) if o.status.success() => std::fs::read(&output).map_err(|e| e.to_string()),
        Ok(_) => Err("unreadable".to_string()),
        Err(e) => Err(e.to_string()),
    };
    let _ = std::fs::remove_file(&input);
    let _ = std::fs::remove_file(&output);
    Ok(tauri::ipc::Response::new(png?))
}
