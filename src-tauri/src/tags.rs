//! Tags : étiquettes libres, plusieurs par lien, comparées sans tenir compte des majuscules.
//! Un tag peut avoir une couleur (numéro de la palette) et exister sans aucun lien.

use crate::links::{reindex, Db};
use rusqlite::{params, Connection, ErrorCode};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tag {
    id: i64,
    name: String,
    color: Option<i64>,
    count: i64,
}

pub(crate) fn clean_name(raw: &str) -> Result<String, String> {
    let name: String = raw.trim().trim_start_matches('#').split_whitespace().collect::<Vec<_>>().join(" ").chars().take(40).collect();
    if name.is_empty() { Err("empty_name".into()) } else { Ok(name) }
}

fn clean_color(color: Option<i64>) -> Option<i64> {
    color.filter(|c| (0..10).contains(c))
}

/// « exists » quand un autre tag porte déjà ce nom
fn map_err(e: rusqlite::Error) -> String {
    match e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == ErrorCode::ConstraintViolation => "exists".to_string(),
        other => other.to_string(),
    }
}

fn linked_ids(conn: &Connection, tag_id: i64) -> Result<Vec<i64>, String> {
    let mut stmt = conn.prepare("SELECT link_id FROM link_tags WHERE tag_id = ?1").map_err(|e| e.to_string())?;
    let rows = stmt.query_map(params![tag_id], |r| r.get(0)).map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<i64>, _>>().map_err(|e| e.to_string())
}

fn read(conn: &Connection, id: i64) -> Result<Tag, String> {
    conn.query_row(
        "SELECT t.id, t.name, t.color, (SELECT COUNT(*) FROM link_tags lt2 JOIN links l2 ON l2.id = lt2.link_id WHERE lt2.tag_id = t.id AND l2.deleted_at IS NULL) FROM tags t WHERE t.id = ?1",
        params![id],
        |r| Ok(Tag { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, count: r.get(3)? }),
    )
    .map_err(|e| e.to_string())
}

/// Tous les tags, y compris ceux qui n'ont encore aucun lien
#[tauri::command]
pub fn list_tags(db: State<Db>) -> Result<Vec<Tag>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn
        .prepare(
            "SELECT t.id, t.name, t.color, COUNT(l.id) FROM tags t LEFT JOIN link_tags lt ON lt.tag_id = t.id
             LEFT JOIN links l ON l.id = lt.link_id AND l.deleted_at IS NULL
             GROUP BY t.id ORDER BY t.name COLLATE NOCASE",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok(Tag { id: r.get(0)?, name: r.get(1)?, color: r.get(2)?, count: r.get(3)? }))
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_tag(app: AppHandle, db: State<Db>, name: String, color: Option<i64>) -> Result<Tag, String> {
    let name = clean_name(&name)?;
    let tag = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute("INSERT INTO tags (name, color) VALUES (?1, ?2)", params![name, clean_color(color)]).map_err(map_err)?;
        read(&conn, conn.last_insert_rowid())?
    };
    let _ = app.emit("links-changed", ());
    Ok(tag)
}

/// Renomme et recolore un tag ; tous les liens concernés suivent
#[tauri::command]
pub fn update_tag(app: AppHandle, db: State<Db>, id: i64, name: String, color: Option<i64>) -> Result<(), String> {
    let name = clean_name(&name)?;
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE tags SET name = ?1, color = ?2 WHERE id = ?3", params![name, clean_color(color), id]).map_err(map_err)?;
        for link_id in linked_ids(&conn, id)? {
            reindex(&conn, link_id);
        }
    }
    let _ = app.emit("links-changed", ());
    Ok(())
}

/// Supprime le tag : il est retiré de tous les liens, qui sont conservés
#[tauri::command]
pub fn delete_tag(app: AppHandle, db: State<Db>, id: i64) -> Result<(), String> {
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let ids = linked_ids(&conn, id)?;
        conn.execute("DELETE FROM tags WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        for link_id in ids {
            reindex(&conn, link_id);
        }
    }
    let _ = app.emit("links-changed", ());
    Ok(())
}

/// Remplace les tags d'un lien. Un « # » au début est ignoré ; un tag qui n'existe pas encore est créé.
#[tauri::command]
pub fn set_link_tags(db: State<Db>, id: i64, tags: Vec<String>) -> Result<(), String> {
    let mut names: Vec<String> = Vec::new();
    for raw in tags {
        if let Ok(name) = clean_name(&raw) {
            if !names.iter().any(|n| n.to_lowercase() == name.to_lowercase()) {
                names.push(name);
            }
        }
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    tx.execute("DELETE FROM link_tags WHERE link_id = ?1", params![id]).map_err(|e| e.to_string())?;
    for name in &names {
        tx.execute("INSERT OR IGNORE INTO tags (name) VALUES (?1)", params![name]).map_err(|e| e.to_string())?;
        let tag_id: i64 = tx.query_row("SELECT id FROM tags WHERE name = ?1", params![name], |r| r.get(0)).map_err(|e| e.to_string())?;
        tx.execute("INSERT OR IGNORE INTO link_tags (link_id, tag_id) VALUES (?1, ?2)", params![id, tag_id]).map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    reindex(&conn, id);
    Ok(())
}
