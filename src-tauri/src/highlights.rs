//! Surlignages et annotations des articles archivés.
//! Un surlignage est ancré par la position de son texte dans l'article et par quelques caractères avant et après,
//! pour pouvoir le retrouver même si la position exacte a changé (nouvel archivage).

use crate::links::{reindex, Db};
use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Highlight {
    id: i64,
    link_id: i64,
    text: String,
    prefix: String,
    suffix: String,
    start: i64,
    color: i64,
    note: Option<String>,
    created_at: i64,
    /// Page du PDF (à partir de 1) ; absent pour un article archivé
    page: Option<i64>,
}

const SELECT: &str = "SELECT id, link_id, text, prefix, suffix, start, color, note, created_at, page FROM highlights";

fn row(r: &rusqlite::Row) -> rusqlite::Result<Highlight> {
    Ok(Highlight {
        id: r.get(0)?,
        link_id: r.get(1)?,
        text: r.get(2)?,
        prefix: r.get(3)?,
        suffix: r.get(4)?,
        start: r.get(5)?,
        color: r.get(6)?,
        note: r.get::<_, Option<String>>(7)?.filter(|n| !n.trim().is_empty()),
        created_at: r.get(8)?,
        page: r.get(9)?,
    })
}

fn clean_color(color: i64) -> i64 {
    if (0..10).contains(&color) { color } else { 2 }
}

fn clean_note(note: Option<String>) -> Option<String> {
    note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty())
}

fn get(conn: &Connection, id: i64) -> Result<Highlight, String> {
    conn.query_row(&format!("{SELECT} WHERE id = ?1"), params![id], row).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_highlights(db: State<Db>, link_id: i64) -> Result<Vec<Highlight>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare(&format!("{SELECT} WHERE link_id = ?1 ORDER BY COALESCE(page, 0), start, id")).map_err(|e| e.to_string())?;
    let rows = stmt.query_map(params![link_id], row).map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn add_highlight(
    app: AppHandle,
    db: State<Db>,
    link_id: i64,
    text: String,
    prefix: String,
    suffix: String,
    start: i64,
    color: i64,
    note: Option<String>,
    page: Option<i64>,
) -> Result<Highlight, String> {
    if text.trim().is_empty() {
        return Err("empty".into());
    }
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO highlights (link_id, text, prefix, suffix, start, color, note, created_at, page)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, strftime('%s','now'), ?8)",
        params![link_id, text, prefix, suffix, start, clean_color(color), clean_note(note), page],
    )
    .map_err(|e| e.to_string())?;
    let id = conn.last_insert_rowid();
    reindex(&conn, link_id);
    let h = get(&conn, id)?;
    drop(conn);
    let _ = app.emit("links-changed", ());
    Ok(h)
}

#[tauri::command]
pub fn update_highlight(app: AppHandle, db: State<Db>, id: i64, color: i64, note: Option<String>) -> Result<Highlight, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE highlights SET color = ?1, note = ?2 WHERE id = ?3", params![clean_color(color), clean_note(note), id])
        .map_err(|e| e.to_string())?;
    let h = get(&conn, id)?;
    reindex(&conn, h.link_id);
    drop(conn);
    let _ = app.emit("links-changed", ());
    Ok(h)
}

#[tauri::command]
pub fn delete_highlight(app: AppHandle, db: State<Db>, id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let link_id: Option<i64> = conn.query_row("SELECT link_id FROM highlights WHERE id = ?1", params![id], |r| r.get(0)).ok();
    conn.execute("DELETE FROM highlights WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    if let Some(link_id) = link_id {
        reindex(&conn, link_id);
    }
    drop(conn);
    let _ = app.emit("links-changed", ());
    Ok(())
}
