//! Import de liens depuis un autre outil (Raindrop, navigateurs…) : le fichier est lu et analysé par l'interface,
//! puis les liens sont créés ici avec leurs dossiers, tags, notes et dates.

use crate::links::{normalize, process_link, reindex, Busy, Db};
use crate::tags::clean_name;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::time::{SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State};

/// Lit un fichier d'import choisi par l'utilisateur (.html, .htm, .csv ou .json, 50 Mo au plus)
#[tauri::command]
pub fn read_text_file(path: String) -> Result<String, String> {
    let p = std::path::Path::new(&path);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if !["html", "htm", "csv", "json"].contains(&ext.as_str()) {
        return Err("invalid".into());
    }
    let meta = std::fs::metadata(p).map_err(|e| e.to_string())?;
    if meta.len() > 50 * 1024 * 1024 {
        return Err("too_big".into());
    }
    let bytes = std::fs::read(p).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    url: String,
    title: Option<String>,
    note: Option<String>,
    #[serde(default)]
    tags: Vec<String>,
    /// Dossiers du plus haut au plus profond
    #[serde(default)]
    folder: Vec<String>,
    added_at: Option<i64>,
    image: Option<String>,
}

#[derive(Serialize)]
pub struct ImportResult {
    added: usize,
    duplicates: usize,
    invalid: usize,
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

/// Dossier correspondant au chemin (créé au besoin), `None` pour un chemin vide
fn folder_for(conn: &Connection, path: &[String], cache: &mut HashMap<String, i64>) -> Result<Option<i64>, String> {
    let mut parent: Option<i64> = None;
    let mut key = String::new();
    for raw in path {
        let name: String = raw.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(80).collect();
        if name.is_empty() {
            continue;
        }
        key.push('\u{1f}');
        key.push_str(&name.to_lowercase());
        if let Some(id) = cache.get(&key) {
            parent = Some(*id);
            continue;
        }
        let existing: Option<i64> = conn
            .query_row("SELECT id FROM folders WHERE name = ?1 COLLATE NOCASE AND parent_id IS ?2", params![name, parent], |r| r.get(0))
            .optional()
            .map_err(|e| e.to_string())?;
        let id = match existing {
            Some(id) => id,
            None => {
                conn.execute("INSERT INTO folders (parent_id, name) VALUES (?1, ?2)", params![parent, name]).map_err(|e| e.to_string())?;
                conn.last_insert_rowid()
            }
        };
        cache.insert(key.clone(), id);
        parent = Some(id);
    }
    Ok(parent)
}

/// Crée les liens importés. Les liens déjà présents (même dans la corbeille) sont ignorés.
/// `archive` : titre, image et version lisible sont ensuite récupérés en arrière-plan, un lien après l'autre.
#[tauri::command]
pub fn import_links(app: AppHandle, db: State<Db>, busy: State<Busy>, items: Vec<ImportItem>, archive: bool) -> Result<ImportResult, String> {
    let mut result = ImportResult { added: 0, duplicates: 0, invalid: 0 };
    let mut queue: Vec<(i64, String)> = Vec::new();
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let mut folders: HashMap<String, i64> = HashMap::new();
        let today = now();
        for item in items {
            let Ok((clean, norm, domain)) = normalize(&item.url) else {
                result.invalid += 1;
                continue;
            };
            let exists: Option<i64> =
                tx.query_row("SELECT id FROM links WHERE norm_url = ?1", params![norm], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
            if exists.is_some() {
                result.duplicates += 1;
                continue;
            }
            let folder_id = folder_for(&tx, &item.folder, &mut folders)?;
            let title = item.title.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
            let note = item.note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
            let image = item.image.filter(|i| i.starts_with("http"));
            let added_at = item.added_at.filter(|t| *t > 0 && *t <= today + 86_400).unwrap_or(today);
            tx.execute(
                "INSERT INTO links (url, norm_url, domain, page_title, note, image, added_at, inbox, folder_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![clean, norm, domain, title, note, image, added_at, folder_id.is_none(), folder_id],
            )
            .map_err(|e| e.to_string())?;
            let id = tx.last_insert_rowid();
            for raw in &item.tags {
                if let Ok(name) = clean_name(raw) {
                    tx.execute("INSERT OR IGNORE INTO tags (name) VALUES (?1)", params![name]).map_err(|e| e.to_string())?;
                    let tag_id: i64 = tx.query_row("SELECT id FROM tags WHERE name = ?1", params![name], |r| r.get(0)).map_err(|e| e.to_string())?;
                    tx.execute("INSERT OR IGNORE INTO link_tags (link_id, tag_id) VALUES (?1, ?2)", params![id, tag_id]).map_err(|e| e.to_string())?;
                }
            }
            reindex(&tx, id);
            queue.push((id, clean));
            result.added += 1;
        }
        tx.commit().map_err(|e| e.to_string())?;
    }
    let _ = app.emit("links-changed", ());
    if archive && !queue.is_empty() {
        if let Ok(mut set) = busy.0.lock() {
            for (id, _) in &queue {
                set.insert(*id);
            }
        }
        let task_app = app.clone();
        tauri::async_runtime::spawn(async move {
            for (id, url) in queue {
                process_link(task_app.clone(), id, url, true).await;
                crate::links::pause(300).await;
            }
        });
    }
    Ok(result)
}
