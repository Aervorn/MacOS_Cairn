//! Liens de Cairn : base SQLite locale, normalisation des URL (détection de doublons),
//! récupération du titre et de l'icône de la page en arrière-plan.

use block2::RcBlock;
use dom_smoothie::Readability;
use objc2::runtime::AnyObject;
use objc2_foundation::{NSError, NSString};
use objc2_web_kit::WKWebView;
use rusqlite::{params, Connection, OptionalExtension};
use scraper::{Html, Selector};
use serde::Serialize;
use std::collections::HashSet;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};
use url::Url;
use crate::files;

pub struct Db(pub Mutex<Connection>);

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Link {
    id: i64,
    url: String,
    /// Titre affiché : titre choisi par l'utilisateur, sinon titre de la page, sinon domaine
    title: String,
    renamed: bool,
    pub(crate) domain: String,
    favicon: Option<String>,
    /// Image de couverture de la page (og:image), adresse distante
    image: Option<String>,
    folder_id: Option<i64>,
    tags: Vec<String>,
    /// Note personnelle, affichée en tête du lien
    note: Option<String>,
    added_at: i64,
    inbox: bool,
    /// Une version lisible de la page est enregistrée dans Cairn
    archived: bool,
    /// Archivage en cours (suivi en mémoire)
    archiving: bool,
    /// Code de la raison pour laquelle le dernier archivage a échoué, s'il a échoué
    archive_error: Option<String>,
    /// Le lien a déjà été ouvert (dans Cairn ou dans le navigateur)
    read: bool,
    /// Genre du fichier enregistré (« pdf », « image », « video », « audio »), si le lien est un fichier
    file_kind: Option<String>,
    /// Nombre de passages surlignés dans l'article archivé
    highlights: i64,
    /// Raison pour laquelle le lien est considéré comme mort (« http_404 », « dns »…), s'il l'est
    dead_reason: Option<String>,
}

/// Liens dont l'archivage est en cours
#[derive(Default)]
pub struct Busy(pub Mutex<HashSet<i64>>);

pub(crate) fn flag_busy(links: &mut [Link], busy: &Busy) {
    if let Ok(set) = busy.0.lock() {
        for l in links {
            l.archiving = set.contains(&l.id);
        }
    }
}

#[derive(Serialize)]
pub struct AddResult {
    pub(crate) link: Link,
    /// `true` si l'adresse était déjà enregistrée : on renvoie alors le lien existant
    pub(crate) duplicate: bool,
    /// `true` si le lien était dans la corbeille : il vient d'en être sorti
    pub(crate) restored: bool,
}

#[derive(Serialize)]
pub struct Counts {
    inbox: i64,
    all: i64,
    trash: i64,
}

pub(crate) const SELECT: &str = "SELECT id, url, \
    COALESCE(NULLIF(custom_title, ''), NULLIF(page_title, ''), domain), \
    (custom_title IS NOT NULL AND custom_title <> ''), domain, favicon, added_at, inbox, \
    (EXISTS(SELECT 1 FROM archives WHERE archives.link_id = links.id) OR EXISTS(SELECT 1 FROM files WHERE files.link_id = links.id)), archive_error, image, folder_id, \
    (SELECT GROUP_CONCAT(t.name, char(31)) FROM link_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.link_id = links.id), note, read_at IS NOT NULL, (SELECT kind FROM files WHERE files.link_id = links.id), \
    (SELECT COUNT(*) FROM highlights WHERE highlights.link_id = links.id), dead_reason FROM links";

pub(crate) fn row_to_link(r: &rusqlite::Row) -> rusqlite::Result<Link> {
    Ok(Link {
        id: r.get(0)?,
        url: r.get(1)?,
        title: r.get(2)?,
        renamed: r.get(3)?,
        domain: r.get(4)?,
        favicon: r.get(5)?,
        added_at: r.get(6)?,
        inbox: r.get(7)?,
        archived: r.get(8)?,
        archiving: false,
        archive_error: r.get(9)?,
        image: r.get(10)?,
        folder_id: r.get(11)?,
        tags: {
            let raw: Option<String> = r.get(12)?;
            let mut v: Vec<String> = raw.map(|s| s.split('\u{1f}').map(str::to_string).collect()).unwrap_or_default();
            v.sort_by_key(|t| t.to_lowercase());
            v
        },
        note: r.get::<_, Option<String>>(13)?.filter(|n| !n.is_empty()),
        read: r.get(14)?,
        file_kind: r.get(15)?,
        highlights: r.get(16)?,
        dead_reason: r.get(17)?,
    })
}

/// Ouvre (et crée au besoin) la base dans le dossier des données de l'app
/// Ancien identifiant de l'app (avant l'harmonisation avec les autres apps Aervorn)
const OLD_IDENTIFIER: &str = "com.aervorn.cairn";

/// Données rangées sous l'ancien identifiant : déplacées une fois pour toutes vers le dossier actuel.
/// Ce qui existe déjà dans le nouveau dossier (créé par exemple par la mémorisation de la fenêtre) n'est pas écrasé.
fn migrate_old_data(dir: &std::path::Path) {
    let Some(old) = dir.parent().map(|p| p.join(OLD_IDENTIFIER)) else { return };
    if old == dir || !old.join("cairn.db").exists() || dir.join("cairn.db").exists() {
        return;
    }
    let _ = std::fs::create_dir_all(dir);
    if let Ok(entries) = std::fs::read_dir(&old) {
        for entry in entries.flatten() {
            let target = dir.join(entry.file_name());
            if !target.exists() {
                if let Err(e) = std::fs::rename(entry.path(), &target) {
                    eprintln!("[cairn] migration : {} non déplacé ({e})", entry.path().display());
                }
            }
        }
    }
    let _ = std::fs::remove_dir(&old); // seulement s'il est vide
    eprintln!("[cairn] données déplacées de {} vers {}", old.display(), dir.display());
}

pub fn open_db(app: &AppHandle) -> Result<Connection, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?;
    migrate_old_data(&dir);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let conn = Connection::open(dir.join("cairn.db")).map_err(|e| e.to_string())?;
    // Miniatures et images locales : leur adresse contient le chemin du dossier, qui a changé avec l'identifiant
    let _ = conn.execute(
        &format!("UPDATE links SET image = REPLACE(image, '%2F{OLD_IDENTIFIER}%2F', '%2F' || ?1 || '%2F') WHERE image LIKE 'asset://%{OLD_IDENTIFIER}%'"),
        params![dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()],
    );
    // Version 2 de l'index de recherche : colonnes des tags et de la note ajoutées, l'ancien index est reconstruit
    let version: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap_or(0);
    if version < 2 {
        let _ = conn.execute("DROP TABLE IF EXISTS search", []);
    }
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         CREATE TABLE IF NOT EXISTS links (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             url TEXT NOT NULL,
             norm_url TEXT NOT NULL UNIQUE,
             page_title TEXT,
             custom_title TEXT,
             domain TEXT NOT NULL,
             favicon TEXT,
             added_at INTEGER NOT NULL,
             inbox INTEGER NOT NULL DEFAULT 1,
             fetched INTEGER NOT NULL DEFAULT 0
         );
         CREATE TABLE IF NOT EXISTS archives (
             link_id INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
             title TEXT NOT NULL,
             byline TEXT,
             content TEXT NOT NULL,
             text TEXT NOT NULL,
             archived_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS folders (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             parent_id INTEGER REFERENCES folders(id) ON DELETE CASCADE,
             name TEXT NOT NULL,
             icon TEXT
         );
         CREATE TABLE IF NOT EXISTS tags (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             name TEXT NOT NULL UNIQUE COLLATE NOCASE
         );
         CREATE TABLE IF NOT EXISTS link_tags (
             link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
             tag_id INTEGER NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
             PRIMARY KEY (link_id, tag_id)
         );
         CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(
             link_id UNINDEXED, s_custom, s_page, s_url, s_domain, s_tags, s_note, s_body,
             tokenize = 'unicode61 remove_diacritics 2'
         );
         CREATE TABLE IF NOT EXISTS files (
             link_id INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
             name TEXT NOT NULL,
             mime TEXT NOT NULL,
             size INTEGER NOT NULL,
             kind TEXT NOT NULL,
             ext TEXT NOT NULL,
             saved_at INTEGER NOT NULL
         );
         CREATE TABLE IF NOT EXISTS highlights (
             id INTEGER PRIMARY KEY AUTOINCREMENT,
             link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
             text TEXT NOT NULL,
             prefix TEXT NOT NULL DEFAULT '',
             suffix TEXT NOT NULL DEFAULT '',
             start INTEGER NOT NULL DEFAULT 0,
             color INTEGER NOT NULL DEFAULT 2,
             note TEXT,
             created_at INTEGER NOT NULL
         );
         CREATE INDEX IF NOT EXISTS highlights_link ON highlights(link_id);
         CREATE TABLE IF NOT EXISTS settings (
             key TEXT PRIMARY KEY,
             value TEXT NOT NULL
         );",
    )
    .map_err(|e| e.to_string())?;
    // Colonne ajoutée après la première version ; l'erreur « existe déjà » est sans importance
    let _ = conn.execute("ALTER TABLE links ADD COLUMN archive_error TEXT", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN image TEXT", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN note TEXT", []);
    let _ = conn.execute("ALTER TABLE tags ADD COLUMN color INTEGER", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN folder_id INTEGER REFERENCES folders(id) ON DELETE SET NULL", []);
    // Corbeille : date de mise à la corbeille (vide : le lien est dans la bibliothèque)
    let _ = conn.execute("ALTER TABLE links ADD COLUMN deleted_at INTEGER", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN read_at INTEGER", []);
    // Texte extrait des PDF, pour la recherche
    let _ = conn.execute("ALTER TABLE files ADD COLUMN text TEXT", []);
    // Vérification des liens : adresse finale (après redirections), échecs, lien mort
    let _ = conn.execute("ALTER TABLE links ADD COLUMN final_url TEXT", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN checked_at INTEGER", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN fail_since INTEGER", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN fail_reason TEXT", []);
    let _ = conn.execute("ALTER TABLE links ADD COLUMN dead_reason TEXT", []);
    let _ = conn.execute("ALTER TABLE highlights ADD COLUMN page INTEGER", []);
    let _ = conn.execute("CREATE TABLE IF NOT EXISTS dup_ignores (group_key TEXT PRIMARY KEY)", []);
    purge_expired(&conn);
    // Index de recherche : reconstruit en entier s'il ne correspond pas aux liens (première utilisation)
    let indexed: i64 = conn.query_row("SELECT COUNT(*) FROM search", [], |r| r.get(0)).unwrap_or(0);
    let total: i64 = conn.query_row("SELECT COUNT(*) FROM links", [], |r| r.get(0)).unwrap_or(0);
    if version < 2 || indexed != total {
        let _ = conn.execute("DELETE FROM search", []);
        let _ = conn.execute(&format!("{INDEX_INSERT} FROM links"), []);
        let _ = conn.execute("PRAGMA user_version = 2", []);
    }
    Ok(conn)
}

const INDEX_INSERT: &str = "INSERT INTO search (link_id, s_custom, s_page, s_url, s_domain, s_tags, s_note, s_body)
    SELECT id, COALESCE(custom_title, ''), COALESCE(page_title, ''), url, domain,
           COALESCE((SELECT GROUP_CONCAT(t.name, ' ') FROM link_tags lt JOIN tags t ON t.id = lt.tag_id WHERE lt.link_id = links.id), ''),
           COALESCE(note, '') || ' ' ||
           COALESCE((SELECT GROUP_CONCAT(COALESCE(h.note, ''), ' ') FROM highlights h WHERE h.link_id = links.id), ''),
           COALESCE((SELECT text FROM archives WHERE link_id = links.id), '') || ' ' ||
           COALESCE((SELECT text FROM files WHERE link_id = links.id), '')";

/// Remet à jour la ligne de recherche d'un lien (titre, adresse, domaine, texte archivé)
pub(crate) fn reindex(conn: &Connection, id: i64) {
    let _ = conn.execute("DELETE FROM search WHERE link_id = ?1", params![id]);
    let _ = conn.execute(&format!("{INDEX_INSERT} FROM links WHERE id = ?1"), params![id]);
}

/// Supprime pour de bon les liens restés dans la corbeille plus longtemps que le délai choisi (réglage « trash_days » ; 0 ou absent : jamais)
fn purge_expired(conn: &Connection) {
    let days: i64 = conn
        .query_row("SELECT value FROM settings WHERE key = 'trash_days'", [], |r| r.get::<_, String>(0))
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(0);
    if days <= 0 {
        return;
    }
    let limit = now() - days * 86_400;
    let _ = conn.execute("DELETE FROM search WHERE link_id IN (SELECT id FROM links WHERE deleted_at IS NOT NULL AND deleted_at < ?1)", params![limit]);
    let _ = conn.execute("DELETE FROM links WHERE deleted_at IS NOT NULL AND deleted_at < ?1", params![limit]);
}

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

fn is_tracking(key: &str) -> bool {
    key.starts_with("utm_")
        || matches!(key, "fbclid" | "gclid" | "dclid" | "msclkid" | "yclid" | "mc_cid" | "mc_eid" | "igshid" | "_hsenc" | "_hsmi")
}

/// Ce qui suit `#` désigne une page du site (`#/page`, `#!/page`), et non un simple endroit de la page
fn is_route(fragment: &str) -> bool {
    fragment.starts_with(['/', '!'])
}

/// Renvoie (URL nettoyée à enregistrer, clé de comparaison pour les doublons, domaine)
pub(crate) fn normalize(raw: &str) -> Result<(String, String, String), String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.contains(char::is_whitespace) {
        return Err("invalid".into());
    }
    let with_scheme = if raw.contains("://") { raw.to_string() } else { format!("https://{raw}") };
    let mut u = Url::parse(&with_scheme).map_err(|_| "invalid".to_string())?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return Err("invalid".into());
    }
    let host = u.host_str().ok_or_else(|| "invalid".to_string())?.to_string();
    // Sans point (`http://nas:5000`), l'adresse doit commencer par http:// ou https:// : un simple mot n'est pas un lien
    if !host.contains('.') && !raw.contains("://") {
        return Err("invalid".into());
    }
    if !u.fragment().is_some_and(is_route) {
        u.set_fragment(None);
    }
    // `#/` et `#!/` seuls sont l'accueil du site : même page que l'adresse sans rien
    let route = u.fragment().map(|f| f.trim_end_matches('/')).filter(|f| !f.is_empty() && *f != "!").map(|f| format!("#{f}")).unwrap_or_default();
    let pairs: Vec<(String, String)> = u
        .query_pairs()
        .filter(|(k, _)| !is_tracking(k))
        .map(|(k, v)| (k.into_owned(), v.into_owned()))
        .collect();
    if pairs.is_empty() {
        u.set_query(None);
    } else {
        u.query_pairs_mut().clear().extend_pairs(&pairs);
    }
    let domain = host.strip_prefix("www.").unwrap_or(&host).to_string();
    let port = u.port().map(|p| format!(":{p}")).unwrap_or_default();
    let path = u.path().trim_end_matches('/').to_string();
    let mut sorted = pairs;
    sorted.sort();
    let query = sorted.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("&");
    let norm = if query.is_empty() { format!("{domain}{port}{path}{route}") } else { format!("{domain}{port}{path}?{query}{route}") };
    Ok((u.to_string(), norm, domain))
}

/// Réglage « archivage automatique » (activé par défaut)
fn auto_archive(app: &AppHandle) -> bool {
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return true };
    let value: Option<String> = conn.query_row("SELECT value FROM settings WHERE key = 'auto_archive'", [], |r| r.get(0)).optional().ok().flatten();
    value.as_deref() != Some("0")
}

#[tauri::command]
pub fn add_link(app: AppHandle, db: State<Db>, busy: State<Busy>, url: String, folder_id: Option<i64>) -> Result<AddResult, String> {
    let (clean, norm, domain) = normalize(&url)?;
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    // Un lien qui est dans la corbeille y est sorti plutôt que d'être enregistré une seconde fois
    // Comme un lien ajouté : dans le dossier ouvert, sinon dans la boîte de réception
    let restored = conn
        .execute(
            "UPDATE links SET deleted_at = NULL, folder_id = ?2, inbox = ?3 WHERE norm_url = ?1 AND deleted_at IS NOT NULL",
            params![norm, folder_id, folder_id.is_none()],
        )
        .unwrap_or(0)
        > 0;
    let existing = conn
        .query_row(&format!("{SELECT} WHERE norm_url = ?1"), params![norm], row_to_link)
        .ok();
    if let Some(mut link) = existing {
        flag_busy(std::slice::from_mut(&mut link), &busy);
        return Ok(AddResult { link, duplicate: true, restored });
    }
    conn.execute(
        "INSERT INTO links (url, norm_url, domain, added_at, inbox, folder_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![clean, norm, domain, now(), folder_id.is_none(), folder_id],
    )
    .map_err(|e| e.to_string())?;
    let id = conn.last_insert_rowid();
    reindex(&conn, id);
    let mut link = conn.query_row(&format!("{SELECT} WHERE id = ?1"), params![id], row_to_link).map_err(|e| e.to_string())?;
    drop(conn);
    // Archivage automatique désactivé : on ne récupère que le titre, l'icône et l'image (pas la version lisible)
    let archive = auto_archive(&app);
    link.archiving = true;
    busy.0.lock().map_err(|e| e.to_string())?.insert(id);
    // Titre, icône et version lisible : en arrière-plan, la liste se rafraîchit à la fin
    tauri::async_runtime::spawn(process_link(app, id, clean, archive));
    Ok(AddResult { link, duplicate: false, restored: false })
}

/// Condition SQL d'une vue : « inbox », « all », « trash » ou « folder:<id> » (les liens rangés directement dans ce dossier, sans ceux de ses sous-dossiers).
/// Hors corbeille, les liens mis à la corbeille sont toujours exclus.
fn view_condition(view: &str) -> String {
    if view == "trash" {
        return "deleted_at IS NOT NULL".to_string();
    }
    let cond = if let Some(id) = view.strip_prefix("folder:").and_then(|s| s.parse::<i64>().ok()) {
        format!("folder_id = {id}")
    } else if let Some(id) = view.strip_prefix("tag:").and_then(|s| s.parse::<i64>().ok()) {
        format!("id IN (SELECT link_id FROM link_tags WHERE tag_id = {id})")
    } else if view == "inbox" {
        "inbox = 1".to_string()
    } else {
        "1".to_string()
    };
    format!("deleted_at IS NULL AND ({cond})")
}

#[tauri::command]
pub fn list_links(db: State<Db>, busy: State<Busy>, view: String) -> Result<Vec<Link>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    if view == "trash" {
        purge_expired(&conn);
    }
    let cond = view_condition(&view);
    let mut stmt = conn.prepare(&format!("{SELECT} WHERE {cond} ORDER BY added_at DESC, id DESC")).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], row_to_link).map_err(|e| e.to_string())?;
    let mut links = rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    flag_busy(&mut links, &busy);
    Ok(links)
}

/// Chaque mot saisi doit se retrouver (début de mot accepté), sans tenir compte des accents ni des majuscules
fn match_query(q: &str) -> Option<String> {
    let terms: Vec<String> = q
        .split_whitespace()
        .map(|w| w.replace('"', ""))
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .map(|w| format!("\"{w}\"*"))
        .collect();
    if terms.is_empty() { None } else { Some(terms.join(" ")) }
}

/// Recherche dans les titres, adresses, domaines et textes archivés, limitée à la vue en cours
#[tauri::command]
pub fn search_links(db: State<Db>, busy: State<Busy>, query: String, view: String) -> Result<Vec<Link>, String> {
    let Some(m) = match_query(&query) else {
        return list_links(db, busy, view);
    };
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let cond = view_condition(&view);
    let sql = format!(
        "{SELECT} JOIN search ON search.link_id = links.id WHERE search MATCH ?1 AND {cond} \
         ORDER BY bm25(search, 0, 10, 8, 3, 2, 8, 6, 1), added_at DESC"
    );
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let rows = stmt.query_map(params![m], row_to_link).map_err(|e| e.to_string())?;
    let mut links = rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())?;
    flag_busy(&mut links, &busy);
    Ok(links)
}

#[tauri::command]
pub fn link_counts(db: State<Db>) -> Result<Counts, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.query_row(
        "SELECT COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN inbox ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN deleted_at IS NULL THEN 1 ELSE 0 END), 0),
                COALESCE(SUM(CASE WHEN deleted_at IS NOT NULL THEN 1 ELSE 0 END), 0)
         FROM links",
        [],
        |r| Ok(Counts { inbox: r.get(0)?, all: r.get(1)?, trash: r.get(2)? }),
    )
    .map_err(|e| e.to_string())
}

/// `title` vide ou absent : on revient au titre de la page
#[tauri::command]
pub fn rename_link(db: State<Db>, id: i64, title: Option<String>) -> Result<(), String> {
    let title = title.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE links SET custom_title = ?1 WHERE id = ?2", params![title, id]).map_err(|e| e.to_string())?;
    reindex(&conn, id);
    Ok(())
}

/// Note personnelle d'un lien (vide : aucune note)
#[tauri::command]
pub fn set_link_note(app: AppHandle, db: State<Db>, id: i64, note: Option<String>) -> Result<(), String> {
    let note = note.map(|n| n.trim().to_string()).filter(|n| !n.is_empty());
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute("UPDATE links SET note = ?1 WHERE id = ?2", params![note, id]).map_err(|e| e.to_string())?;
        reindex(&conn, id);
    }
    let _ = app.emit("links-changed", ());
    Ok(())
}

#[tauri::command]
pub fn set_inbox(db: State<Db>, id: i64, inbox: bool) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE links SET inbox = ?1 WHERE id = ?2", params![inbox, id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Marque des liens comme lus ou non lus
#[tauri::command]
pub fn set_read(db: State<Db>, ids: Vec<i64>, read: bool) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    for id in ids {
        if read {
            conn.execute("UPDATE links SET read_at = COALESCE(read_at, ?1) WHERE id = ?2", params![now(), id]).map_err(|e| e.to_string())?;
        } else {
            conn.execute("UPDATE links SET read_at = NULL WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Met le lien à la corbeille (il peut être restauré)
#[tauri::command]
pub fn delete_link(db: State<Db>, id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE links SET deleted_at = ?1 WHERE id = ?2", params![now(), id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Sort le lien de la corbeille
#[tauri::command]
pub fn restore_link(db: State<Db>, id: i64) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("UPDATE links SET deleted_at = NULL WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

/// Supprime définitivement un lien qui est dans la corbeille
#[tauri::command]
pub fn purge_link(app: AppHandle, db: State<Db>, id: i64) -> Result<(), String> {
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM links WHERE id = ?1 AND deleted_at IS NOT NULL", params![id]).map_err(|e| e.to_string())?;
        let _ = conn.execute("DELETE FROM search WHERE link_id NOT IN (SELECT id FROM links)", []);
    }
    files::sweep(&app);
    Ok(())
}

/// Vide la corbeille
#[tauri::command]
pub fn empty_trash(app: AppHandle, db: State<Db>) -> Result<(), String> {
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM links WHERE deleted_at IS NOT NULL", []).map_err(|e| e.to_string())?;
        let _ = conn.execute("DELETE FROM search WHERE link_id NOT IN (SELECT id FROM links)", []);
    }
    files::sweep(&app);
    Ok(())
}

/// Vide l'app : « archives » supprime seulement les versions lisibles, « links » supprime tous les liens (dossiers et tags restent), « all » supprime aussi les dossiers et les tags.
/// Les réglages ne sont jamais touchés.
#[tauri::command]
pub fn reset_data(app: AppHandle, db: State<Db>, scope: String) -> Result<(), String> {
    if scope != "links" && scope != "all" && scope != "archives" {
        return Err("invalid".into());
    }
    {
        let mut conn = db.0.lock().map_err(|e| e.to_string())?;
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        if scope == "archives" {
            // Les liens restent : seules les versions lisibles disparaissent, et l'index de recherche est refait
            tx.execute("DELETE FROM archives", []).map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM files", []).map_err(|e| e.to_string())?;
            tx.execute("UPDATE links SET archive_error = NULL", []).map_err(|e| e.to_string())?;
            tx.execute("UPDATE links SET image = NULL WHERE image LIKE 'asset://%'", []).map_err(|e| e.to_string())?;
            let ids: Vec<i64> = {
                let mut stmt = tx.prepare("SELECT id FROM links").map_err(|e| e.to_string())?;
                let rows = stmt.query_map([], |r| r.get(0)).map_err(|e| e.to_string())?;
                rows.filter_map(|r| r.ok()).collect()
            };
            for id in ids {
                reindex(&tx, id);
            }
            tx.commit().map_err(|e| e.to_string())?;
            drop(conn);
            files::sweep(&app);
            files::clear_aside(&app);
            let _ = app.emit("links-changed", ());
            return Ok(());
        }
        tx.execute("DELETE FROM links", []).map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM search", []).map_err(|e| e.to_string())?;
        if scope == "all" {
            tx.execute("DELETE FROM folders", []).map_err(|e| e.to_string())?;
            tx.execute("DELETE FROM tags", []).map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
    }
    files::sweep(&app);
    files::clear_aside(&app);
    let _ = app.emit("links-changed", ());
    Ok(())
}

/// Ouvre l'adresse dans le navigateur par défaut (http et https seulement)
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    let u = Url::parse(&url).map_err(|_| "invalid".to_string())?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return Err("invalid".into());
    }
    std::process::Command::new("open").arg(u.as_str()).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Enregistre un fichier texte choisi par l'utilisateur (export d'un article) ; seuls .md, .html, .txt et .csv sont acceptés
#[tauri::command]
pub fn save_text_file(path: String, contents: String) -> Result<(), String> {
    let p = std::path::Path::new(&path);
    let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if !["md", "html", "txt", "csv"].contains(&ext.as_str()) {
        return Err("invalid".into());
    }
    std::fs::write(p, contents).map_err(|e| e.to_string())
}

/// Ouvre la fenêtre d'impression de macOS (bouton « PDF » → « Enregistrer au format PDF »)
#[tauri::command]
pub fn print_page(window: tauri::WebviewWindow) -> Result<(), String> {
    window.print().map_err(|e| e.to_string())
}

struct Extracted {
    title: String,
    byline: Option<String>,
    content: String,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Archive {
    title: String,
    byline: Option<String>,
    content_html: String,
    archived_at: i64,
}

/// Version lisible enregistrée pour un lien (`None` : pas encore archivé)
#[tauri::command]
pub fn get_archive(db: State<Db>, id: i64) -> Result<Option<Archive>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.query_row("SELECT title, byline, content, archived_at FROM archives WHERE link_id = ?1", params![id], |r| {
        Ok(Archive { title: r.get(0)?, byline: r.get(1)?, content_html: r.get(2)?, archived_at: r.get(3)? })
    })
    .optional()
    .map_err(|e| e.to_string())
}

/// (Re)lance l'archivage d'un lien
#[tauri::command]
pub fn archive_link(app: AppHandle, db: State<Db>, busy: State<Busy>, id: i64) -> Result<(), String> {
    let url: String = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT url FROM links WHERE id = ?1", params![id], |r| r.get(0)).map_err(|e| e.to_string())?
    };
    if !busy.0.lock().map_err(|e| e.to_string())?.insert(id) {
        return Ok(()); // déjà en cours
    }
    // Le bandeau de progression apparaît tout de suite
    let _ = app.emit("links-changed", ());
    tauri::async_runtime::spawn(process_link(app, id, url, true));
    Ok(())
}

/// Supprime l'archivage de ces liens (version lisible, fichier ou vidéo enregistrés). Les liens sont conservés.
#[tauri::command]
pub fn delete_archives(app: AppHandle, db: State<Db>, ids: Vec<i64>) -> Result<(), String> {
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        for id in &ids {
            conn.execute("DELETE FROM archives WHERE link_id = ?1", params![id]).map_err(|e| e.to_string())?;
            conn.execute("DELETE FROM files WHERE link_id = ?1", params![id]).map_err(|e| e.to_string())?;
            conn.execute("UPDATE links SET archive_error = NULL WHERE id = ?1", params![id]).map_err(|e| e.to_string())?;
            // Miniature et copie locales disparaissent avec le fichier
            conn.execute("UPDATE links SET image = NULL WHERE id = ?1 AND image LIKE 'asset://%'", params![id]).map_err(|e| e.to_string())?;
            reindex(&conn, *id);
        }
    }
    files::sweep(&app);
    let _ = app.emit("links-changed", ());
    Ok(())
}

/// Archive plusieurs liens d'affilée (un à la fois, avec une courte pause, pour ne pas surcharger les sites)
#[tauri::command]
pub fn archive_links(app: AppHandle, db: State<Db>, busy: State<Busy>, ids: Vec<i64>) -> Result<(), String> {
    let mut queue: Vec<(i64, String)> = Vec::new();
    {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let mut set = busy.0.lock().map_err(|e| e.to_string())?;
        for id in ids {
            let url: Option<String> = conn.query_row("SELECT url FROM links WHERE id = ?1", params![id], |r| r.get(0)).optional().map_err(|e| e.to_string())?;
            if let Some(url) = url {
                if set.insert(id) {
                    queue.push((id, url));
                }
            }
        }
    }
    if queue.is_empty() {
        return Ok(());
    }
    let _ = app.emit("links-changed", ());
    tauri::async_runtime::spawn(async move {
        for (id, url) in queue {
            process_link(app.clone(), id, url, true).await;
            pause(300).await;
        }
    });
    Ok(())
}

#[tauri::command]
pub fn get_setting(db: State<Db>, key: String) -> Result<Option<String>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0)).optional().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn set_setting(db: State<Db>, key: String, value: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

pub(crate) fn setting(app: &AppHandle, key: &str) -> Option<String> {
    let db = app.state::<Db>();
    let guard = db.0.lock().ok()?;
    let value = guard.query_row("SELECT value FROM settings WHERE key = ?1", params![key], |r| r.get(0)).optional().ok().flatten();
    value
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveStatus {
    archiving: bool,
    error: Option<String>,
}

/// État de l'archivage d'un lien : en cours, ou code de l'erreur du dernier essai
#[tauri::command]
pub fn archive_status(db: State<Db>, busy: State<Busy>, id: i64) -> Result<ArchiveStatus, String> {
    let archiving = busy.0.lock().map_err(|e| e.to_string())?.contains(&id);
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let error: Option<String> = conn
        .query_row("SELECT archive_error FROM links WHERE id = ?1", params![id], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    Ok(ArchiveStatus { archiving, error })
}

/// Un archivage ou un téléchargement de vidéo est-il en cours ? (une relance le couperait)
#[tauri::command]
pub fn work_in_progress(busy: State<Busy>) -> Result<bool, String> {
    Ok(!busy.0.lock().map_err(|e| e.to_string())?.is_empty())
}

/// Télécharge la page une fois, en tire le titre, l'icône et l'article lisible, puis enregistre le tout
/// `archive` à faux : seuls le titre, l'icône et l'image sont récupérés, sans enregistrer la version lisible.
pub(crate) async fn process_link(app: AppHandle, id: i64, url: String, archive: bool) {
    let mut title = None;
    let mut favicon = None;
    let mut image = None;
    let mut article = None;
    // Langue de traduction demandée (vide : version d'origine des pages)
    let translate_to = setting(&app, "translate_to").filter(|v| !v.is_empty());
    let mut error: Option<String> = None;
    // Fichier (PDF, image, vidéo, audio) : une copie est enregistrée au lieu d'une version lisible
    let mut file_attempted = false;
    if files::looks_like_file(&url) {
        file_attempted = true;
        match files::try_save(&app, id, &url).await {
            Ok(Some((name, kind))) => {
                title = Some(name);
                if kind == "image" {
                    image = Some(url.clone());
                } else {
                    image = files::thumbnail_async(&app, id).await;
                }
            }
            Ok(None) => file_attempted = false,
            Err(code) => error = Some(code),
        }
    }
    // Site connecté : sa session ne sert qu'en dernier recours (voir plus bas, navigateur caché)
    let session = crate::sites::store_for(&app, &url);
    if !file_attempted {
        match download_page(&url, translate_to.as_deref()).await {
            Err(code) => error = Some(code),
            Ok((None, _)) => {
                // Pas une page web : c'est peut-être un fichier dont l'adresse n'a pas d'extension
                file_attempted = true;
                match files::try_save(&app, id, &url).await {
                    Ok(Some((name, kind))) => {
                        title = Some(name);
                        if kind == "image" {
                            image = Some(url.clone());
                        } else {
                            image = files::thumbnail_async(&app, id).await;
                        }
                    }
                    Ok(None) => error = Some("not_html".to_string()),
                    Err(code) => error = Some(code),
                }
            }
            Ok((Some(html), final_url)) => {
                let base = final_url.to_string();
                // L'extraction est un calcul long : hors du fil asynchrone
                let (t, f, i, a) = tauri::async_runtime::spawn_blocking(move || analyze(&html, &base)).await.unwrap_or((None, None, None, None));
                title = t;
                favicon = f;
                image = i;
                error = if a.is_some() { None } else { Some("unreadable".to_string()) };
                article = a;
                if !archive {
                    article = None;
                    if title.is_some() {
                        error = None;
                    }
                }
            }
        }
    }
    // Page vide ou refusée : on la recharge dans un vrai moteur de navigateur (caché), qui exécute le JavaScript
    // Sites de vidéo : pas de texte à lire. Le titre et la vignette suffisent, et on évite d'ouvrir la page dans une fenêtre cachée
    // (la vidéo s'y lancerait). Ce n'est pas une erreur.
    let video_site = is_video_site(&url);
    if video_site && title.is_some() && error.as_deref() == Some("unreadable") {
        error = None;
    }
    let retry = !file_attempted && !video_site && matches!(error.as_deref(), Some(c) if c == "unreadable" || c.starts_with("http_"));
    if retry {
        eprintln!("[cairn] #{id} : lecture directe sans résultat ({error:?}), essai avec le navigateur caché");
        // Navigation privée d'abord : la page vue sans compte est la plus propre (Reddit connecté ajoute publicités et
        // suggestions, qui faussent l'extraction). La session d'un site connecté ne sert que si cette lecture échoue.
        let attempts: Vec<Option<[u8; 16]>> = match session {
            Some(store) => vec![None, Some(store)],
            None => vec![None],
        };
        for attempt in attempts {
            if attempt.is_some() {
                eprintln!("[cairn] #{id} : nouvel essai avec la session du site connecté");
            }
            let rendered = render_page(&app, id, &url, translate_to.is_some(), attempt).await;
            if let Err(e) = &rendered {
                eprintln!("[cairn] #{id} : navigateur caché en échec : {e}");
            }
            if let Ok((html, href)) = rendered {
                eprintln!("[cairn] #{id} : HTML reçu du navigateur caché ({} octets)", html.len());
                let (t, f, i, a) = tauri::async_runtime::spawn_blocking(move || analyze(&html, &href)).await.unwrap_or((None, None, None, None));
                title = t.or(title);
                favicon = f.or(favicon);
                image = i.or(image);
                if !archive {
                    if title.is_some() {
                        error = None;
                    }
                } else if a.is_some() {
                    error = None;
                    article = a;
                } else {
                    eprintln!("[cairn] #{id} : aucun article trouvé dans le HTML rendu");
                    error = Some("unreadable".to_string());
                }
            }
            if error.is_none() {
                break;
            }
        }
    }
    eprintln!("[cairn] #{id} : image de couverture = {image:?}, erreur = {error:?}");
    // Reddit sans image dans le post : une ancienne couverture (souvent une publicité) est retirée
    let clear_cover = image.is_none() && Url::parse(&url).map(|u| is_reddit(&u)).unwrap_or(false);
    {
        let db = app.state::<Db>();
        let guard = db.0.lock();
        if let Ok(conn) = guard {
            if let Some(a) = article {
                // Garde-fou : un texte beaucoup plus court que la version déjà enregistrée est suspect
                // (page de connexion, blocage…) : on conserve l'ancienne version
                let old_len: Option<i64> =
                    conn.query_row("SELECT LENGTH(text) FROM archives WHERE link_id = ?1", params![id], |r| r.get(0)).optional().ok().flatten();
                let too_short = old_len.map(|n| (a.text.chars().count() as i64) * 3 < n).unwrap_or(false);
                if too_short {
                    eprintln!("[cairn] #{id} : nouvelle version beaucoup plus courte, ancienne version conservée");
                    error = Some("shorter".to_string());
                } else {
                    let _ = conn.execute(
                        "INSERT INTO archives (link_id, title, byline, content, text, archived_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                         ON CONFLICT(link_id) DO UPDATE SET title = excluded.title, byline = excluded.byline,
                             content = excluded.content, text = excluded.text, archived_at = excluded.archived_at",
                        params![id, a.title, a.byline, a.content, a.text, now()],
                    );
                }
            }
            if clear_cover {
                let _ = conn.execute("UPDATE links SET image = NULL WHERE id = ?1", params![id]);
            }
            let _ = conn.execute(
                "UPDATE links SET page_title = COALESCE(?1, page_title), favicon = COALESCE(?2, favicon), image = COALESCE(?5, image), fetched = 1, archive_error = ?4 WHERE id = ?3",
                params![title, favicon, id, error, image],
            );
            reindex(&conn, id);
        }
    }
    {
        let busy = app.state::<Busy>();
        let guard = busy.0.lock();
        if let Ok(mut set) = guard {
            set.remove(&id);
        }
    }
    let _ = app.emit("links-changed", ());
}

/// Sites dont les pages sont des vidéos (rien à archiver comme texte)
fn is_video_site(url: &str) -> bool {
    let Some(host) = Url::parse(url).ok().and_then(|u| u.host_str().map(|h| h.to_lowercase())) else { return false };
    const SITES: &[&str] = &["youtube.com", "youtu.be", "vimeo.com", "dailymotion.com", "twitch.tv"];
    SITES.iter().any(|s| host == *s || host.ends_with(&format!(".{s}")))
}

/// Titre, icône et article lisible d'un HTML
fn analyze(html: &str, base: &str) -> (Option<String>, Option<String>, Option<String>, Option<Extracted>) {
    let Ok(base_url) = Url::parse(base) else { return (None, None, None, None) };
    let (title, favicon, image) = parse_meta(html, &base_url);
    // Reddit : sa page est faite de composants que l'extraction générique ne sait pas lire
    if is_reddit(&base_url) {
        // Couverture : seulement une image du post ; les autres images de la page sont des publicités ou des suggestions
        return match extract_reddit(html, &base_url) {
            Some((article, post_image)) => (title, favicon, post_image, Some(article)),
            None => (title, favicon, None, extract_article(html, base)),
        };
    }
    (title, favicon, image, extract_article(html, base))
}

fn is_reddit(url: &Url) -> bool {
    url.host_str().map(|h| h == "reddit.com" || h.ends_with(".reddit.com")).unwrap_or(false)
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Commentaire Reddit le plus proche qui contient cet élément (l'élément lui-même exclu)
fn owner_comment<'a>(el: scraper::ElementRef<'a>) -> Option<scraper::ElementRef<'a>> {
    let mut node = el.parent();
    while let Some(n) = node {
        if let Some(e) = scraper::ElementRef::wrap(n) {
            if e.value().name() == "shreddit-comment" {
                return Some(e);
            }
        }
        node = n.parent();
    }
    None
}

/// Archive d'une page Reddit : le post (titre, auteur, texte, images) puis les commentaires, imbriqués selon leur
/// profondeur. Publicités, suggestions et avatars sont ignorés. `None` si la page n'a pas de post reconnaissable.
fn extract_reddit(html: &str, base: &Url) -> Option<(Extracted, Option<String>)> {
    let doc = Html::parse_document(html);
    let sel = |q: &str| Selector::parse(q).ok();
    let post = doc.select(&sel("shreddit-post")?).next()?;
    let title = post
        .value()
        .attr("post-title")
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .or_else(|| doc.select(&sel("h1")?).next().map(|h| h.text().collect::<String>().trim().to_string()))
        .unwrap_or_default();
    let author = post.value().attr("author").map(|a| a.trim().to_string()).filter(|a| !a.is_empty());

    let mut content = String::new();
    let mut text = String::new();
    // Texte du post
    if let Some(body) = sel("div[slot='text-body']").and_then(|s| post.select(&s).next()) {
        content.push_str(&body.inner_html());
        text.push_str(&body.text().collect::<Vec<_>>().join(" "));
        text.push('\n');
    }
    // Images du post (photo seule ou galerie), sans doublon
    let mut images: Vec<String> = Vec::new();
    if let Some(img_sel) = sel("img") {
        for img in post.select(&img_sel) {
            let v = img.value();
            let Some(src) = v.attr("src").or_else(|| v.attr("data-lazy-src")) else { continue };
            let src = src.trim().replace("&amp;", "&");
            if !(src.contains("i.redd.it") || src.contains("preview.redd.it")) {
                continue;
            }
            let Ok(url) = base.join(&src) else { continue };
            let url = url.to_string();
            if !images.contains(&url) {
                images.push(url);
            }
        }
    }
    for url in &images {
        content.push_str(&format!("<p><img src=\"{}\" alt=\"\"></p>", escape_html(url)));
    }
    // Lien externe partagé par le post
    if let Some(href) = post.value().attr("content-href").filter(|h| h.starts_with("http") && !h.contains("reddit.com") && !h.contains("redd.it")) {
        content.push_str(&format!("<p><a href=\"{0}\">{0}</a></p>", escape_html(href)));
    }

    // Commentaires, dans l'ordre de la page ; un niveau de citation par niveau de profondeur
    let mut comments = String::new();
    let mut count = 0;
    if let (Some(comment_sel), Some(body_sel)) = (sel("shreddit-comment"), sel("div[slot='comment']")) {
        let mut open = 0usize;
        for comment in doc.select(&comment_sel).take(500) {
            let depth: usize = comment.value().attr("depth").and_then(|d| d.parse().ok()).unwrap_or(0).min(8);
            // Chaque commentaire de premier niveau ouvre un fil (séparé du précédent par une ligne fine)
            if depth == 0 {
                while open > 0 {
                    comments.push_str("</blockquote>");
                    open -= 1;
                }
                if count > 0 {
                    comments.push_str("</div>");
                }
                comments.push_str("<div class=\"rd-thread\">");
            }
            while open > depth {
                comments.push_str("</blockquote>");
                open -= 1;
            }
            while open < depth {
                comments.push_str("<blockquote>");
                open += 1;
            }
            let who = comment.value().attr("author").unwrap_or("[deleted]");
            comments.push_str(&format!("<p class=\"rd-author\"><strong>u/{}</strong></p>", escape_html(who)));
            // Corps du commentaire lui-même, pas celui d'une réponse
            if let Some(body) = comment.select(&body_sel).find(|b| owner_comment(*b).map(|o| o.id() == comment.id()).unwrap_or(false)) {
                comments.push_str(&body.inner_html());
                text.push_str(&body.text().collect::<Vec<_>>().join(" "));
                text.push('\n');
            }
            count += 1;
        }
        while open > 0 {
            comments.push_str("</blockquote>");
            open -= 1;
        }
        if count > 0 {
            comments.push_str("</div>");
        }
    }
    if count > 0 {
        content.push_str("<hr>");
        content.push_str(&comments);
    }
    if content.trim().is_empty() {
        return None;
    }
    let text = format!("{title}\n{text}");
    Some((
        Extracted {
            title,
            byline: author.map(|a| format!("u/{a}")),
            // Les boutons (« Lire la suite »…) disparaissent avec leur texte
            content: ammonia::Builder::default()
                .add_clean_content_tags(&["button"])
                .add_allowed_classes("div", &["rd-thread"])
                .add_allowed_classes("p", &["rd-author"])
                .clean(&content)
                .to_string(),
            text,
        },
        images.first().cloned(),
    ))
}

pub(crate) async fn pause(ms: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(Duration::from_millis(ms))).await;
}

/// Charge la page dans une fenêtre cachée et sans mémoire (aucun cookie conservé), puis renvoie son HTML
/// et son adresse finale. Cette fenêtre n'a aucune permission : la page n'accède pas à l'API de Cairn.
/// `session` : espace de navigation d'un site connecté (sinon, navigation privée, sans cookies)
async fn render_page(app: &AppHandle, id: i64, url: &str, translate: bool, session: Option<[u8; 16]>) -> Result<(String, String), String> {
    let parsed = Url::parse(url).map_err(|_| "invalid".to_string())?;
    let loaded = Arc::new(AtomicUsize::new(0));
    let counter = loaded.clone();
    let builder = WebviewWindowBuilder::new(app, format!("archiver-{id}"), WebviewUrl::External(parsed));
    let builder = match session {
        Some(store) => builder.profile_identifier(store),
        None => builder.incognito(true),
    };
    let window = builder
        .visible(false)
        .focused(false)
        .inner_size(1280.0, 900.0)
        // Une boîte de message du site (alert, confirm, prompt) ou une nouvelle fenêtre (window.open) s'afficherait
        // à l'écran : dans ce navigateur caché, elles sont neutralisées
        .initialization_script("window.alert = function () {}; window.confirm = function () { return false; }; window.prompt = function () { return null; }; window.open = function () { return null; };")
        .on_new_window(|_url, _features| tauri::webview::NewWindowResponse::Deny)
        .on_page_load(move |_w, payload| {
            if matches!(payload.event(), PageLoadEvent::Finished) {
                counter.fetch_add(1, Ordering::SeqCst);
                eprintln!("[cairn] #{id} : page chargée ({})", payload.url());
            }
        })
        .build()
        .map_err(|e| e.to_string())?;
    let result = capture(&window, &loaded, id, translate).await;
    let _ = window.destroy();
    result
}

/// Certaines pages (Reddit…) se rechargent seules après un défi JavaScript : on attend que ça se calme
async fn settle(loaded: &AtomicUsize, start: Instant) {
    loop {
        let seen = loaded.load(Ordering::SeqCst);
        pause(3000).await;
        if loaded.load(Ordering::SeqCst) == seen || start.elapsed() > Duration::from_secs(50) {
            break;
        }
    }
}

pub(crate) async fn recv_string(rx: mpsc::Receiver<Result<String, String>>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(Duration::from_secs(20)))
        .await
        .map_err(|e| e.to_string())?
        .map_err(|_| "pas de réponse de la page".to_string())?
}

/// Reddit traduit ses pages d'après `?tl=xx` : l'adresse sans ce paramètre donne la version d'origine
fn without_translation(href: &str) -> Option<String> {
    let mut u = Url::parse(href).ok()?;
    let host = u.host_str()?.to_string();
    if !(host == "reddit.com" || host.ends_with(".reddit.com")) || !u.query_pairs().any(|(k, _)| k == "tl") {
        return None;
    }
    let rest: Vec<(String, String)> = u.query_pairs().filter(|(k, _)| k != "tl").map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    if rest.is_empty() {
        u.set_query(None);
    } else {
        u.query_pairs_mut().clear().extend_pairs(&rest);
    }
    Some(u.to_string())
}

async fn capture(window: &tauri::WebviewWindow, loaded: &AtomicUsize, id: i64, translate: bool) -> Result<(String, String), String> {
    let start = Instant::now();
    while loaded.load(Ordering::SeqCst) == 0 {
        if start.elapsed() > Duration::from_secs(30) {
            return Err("la page n'a pas fini de se charger en 30 s".to_string());
        }
        pause(200).await;
    }
    settle(loaded, start).await;
    if !translate {
        // Version d'origine demandée : si le site a ajouté un paramètre de traduction, on recharge sans lui
        if let Ok(rx) = evaluate(window, "location.href") {
            let href = recv_string(rx).await.unwrap_or_default();
            if let Some(clean) = without_translation(&href) {
                eprintln!("[cairn] #{id} : rechargement sans traduction ({clean})");
                let before = loaded.load(Ordering::SeqCst);
                let _ = window.eval(format!("location.replace({})", serde_json::to_string(&clean).unwrap_or_default()));
                let waiting = Instant::now();
                while loaded.load(Ordering::SeqCst) == before && waiting.elapsed() < Duration::from_secs(20) {
                    pause(200).await;
                }
                settle(loaded, start).await;
            }
        }
    }
    // Un défilement jusqu'en bas déclenche les contenus chargés à la demande
    let _ = window.eval("window.scrollTo(0, document.body ? document.body.scrollHeight : 0)");
    pause(1500).await;
    let rx = evaluate(window, "JSON.stringify({ href: location.href, html: '<!doctype html>' + document.documentElement.outerHTML })")?;
    let json = recv_string(rx).await?;
    let value: serde_json::Value = serde_json::from_str(&json).map_err(|e| e.to_string())?;
    let html = value["html"].as_str().unwrap_or_default().to_string();
    let href = value["href"].as_str().unwrap_or_default().to_string();
    eprintln!("[cairn] #{id} : HTML reçu de WebKit ({} octets)", html.len());
    Ok((html, href))
}

/// Exécute du JavaScript dans la page et renvoie son résultat (une chaîne), grâce à l'appel natif de WebKit
pub(crate) fn evaluate(window: &tauri::WebviewWindow, js: &str) -> Result<mpsc::Receiver<Result<String, String>>, String> {
    let (tx, rx) = mpsc::channel::<Result<String, String>>();
    let js = js.to_string();
    window
        .with_webview(move |platform| unsafe {
            let view: &WKWebView = &*(platform.inner() as *const WKWebView);
            let script = NSString::from_str(&js);
            let handler = RcBlock::new(move |result: *mut AnyObject, error: *mut NSError| {
                if !error.is_null() {
                    let _ = tx.send(Err((*error).localizedDescription().to_string()));
                } else if result.is_null() {
                    let _ = tx.send(Err("résultat vide".to_string()));
                } else {
                    let any: &AnyObject = &*result;
                    match any.downcast_ref::<NSString>() {
                        Some(text) => {
                            let _ = tx.send(Ok(text.to_string()));
                        }
                        None => {
                            let _ = tx.send(Err("résultat inattendu".to_string()));
                        }
                    }
                }
            });
            view.evaluateJavaScript_completionHandler(&script, Some(&handler));
        })
        .map_err(|e| e.to_string())?;
    Ok(rx)
}

/// Renvoie le HTML de la page (`None` si ce n'est pas du HTML) et son adresse finale après redirections.
/// En cas d'échec : un code (`network`, `timeout`, `http_403`…) que l'interface traduit.
async fn download_page(url: &str, lang: Option<&str>) -> Result<(Option<String>, Url), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15")
        .build()
        .map_err(|_| "network".to_string())?;
    let mut request = client.get(url).header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8");
    // Sans langue demandée, aucun en-tête : le site renvoie sa version par défaut
    if let Some(lang) = lang {
        request = request.header("Accept-Language", format!("{lang},en;q=0.8"));
    }
    let resp = request
        .send()
        .await
        .map_err(|e| if e.is_timeout() { "timeout".to_string() } else { "network".to_string() })?;
    let status = resp.status();
    if !status.is_success() {
        return Err(format!("http_{}", status.as_u16()));
    }
    let is_html = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.contains("html"))
        .unwrap_or(false);
    let final_url = resp.url().clone();
    if !is_html {
        return Ok((None, final_url));
    }
    let bytes = resp.bytes().await.map_err(|_| "network".to_string())?;
    let head = &bytes[..bytes.len().min(5_000_000)];
    Ok((Some(String::from_utf8_lossy(head).into_owned()), final_url))
}

fn extract_article(html: &str, url: &str) -> Option<Extracted> {
    let mut readability = Readability::new(html, Some(url), None).ok()?;
    let article = readability.parse().ok()?;
    let text = article.text_content.to_string();
    // Trop court : l'extraction a échoué (page en JavaScript, mur de connexion…)
    if text.trim().chars().count() < 200 {
        return None;
    }
    Some(Extracted {
        title: article.title.to_string(),
        byline: article.byline.map(|b| b.to_string()).filter(|b| !b.trim().is_empty()),
        // Nettoyage : scripts, styles et attributs dangereux retirés avant de stocker
        content: ammonia::clean(&article.content.to_string()),
        text,
    })
}

fn parse_meta(html: &str, base: &Url) -> (Option<String>, Option<String>, Option<String>) {
    let doc = Html::parse_document(html);
    let clean = |s: &str| {
        let t = s.split_whitespace().collect::<Vec<_>>().join(" ");
        if t.is_empty() { None } else { Some(t) }
    };
    let og = Selector::parse("meta[property='og:title']").ok().and_then(|sel| {
        doc.select(&sel).next().and_then(|e| e.value().attr("content")).and_then(clean)
    });
    let title = og.or_else(|| {
        Selector::parse("title").ok().and_then(|sel| doc.select(&sel).next().and_then(|e| clean(&e.text().collect::<String>())))
    });
    let icon = Selector::parse("link[rel~='icon'], link[rel='shortcut icon']").ok().and_then(|sel| {
        doc.select(&sel).filter_map(|e| e.value().attr("href")).filter_map(|h| base.join(h).ok()).map(|u| u.to_string()).next()
    });
    let favicon = icon.or_else(|| base.join("/favicon.ico").ok().map(|u| u.to_string()));
    let candidates = [
        ("meta[property='og:image']", "content"),
        ("meta[property='og:image:url']", "content"),
        ("meta[name='twitter:image']", "content"),
        ("link[rel='image_src']", "href"),
        // Repli pour Reddit : première image du post
        ("img[src*='i.redd.it'], img[src*='preview.redd.it']", "src"),
    ];
    let image = candidates.iter().find_map(|(q, attr)| {
        let sel = Selector::parse(q).ok()?;
        let src = doc.select(&sel).next()?.value().attr(attr)?.trim().replace("&amp;", "&");
        let url = base.join(&src).ok()?;
        if url.scheme() == "http" || url.scheme() == "https" { Some(url.to_string()) } else { None }
    });
    // Pas d'image d'aperçu déclarée : première vraie image du contenu de la page
    let image = image.or_else(|| first_content_image(&doc, base));
    (title, favicon, image)
}

/// Première image « de contenu » d'une page : ni logo, ni icône, ni pixel de suivi, ni image minuscule
fn first_content_image(doc: &Html, base: &Url) -> Option<String> {
    const SKIP: &[&str] = &["logo", "icon", "avatar", "sprite", "pixel", "spinner", "badge", "emoji", "placeholder", "blank", "tracking", "1x1", ".svg", ".gif"];
    let sel = Selector::parse("img").ok()?;
    for img in doc.select(&sel).take(60) {
        let v = img.value();
        let Some(src) = ["src", "data-src", "data-lazy-src", "data-original"]
            .iter()
            .find_map(|a| v.attr(a))
            .map(str::trim)
            .filter(|s| !s.is_empty() && !s.starts_with("data:"))
        else {
            continue;
        };
        let lower = src.to_lowercase();
        if SKIP.iter().any(|w| lower.contains(w)) {
            continue;
        }
        if v.attr("alt").map(|a| a.to_lowercase().contains("logo")).unwrap_or(false) {
            continue;
        }
        let small = |a: &str| v.attr(a).and_then(|n| n.trim().trim_end_matches("px").parse::<u32>().ok()).map(|n| n < 150).unwrap_or(false);
        if small("width") || small("height") {
            continue;
        }
        let Ok(url) = base.join(&src.replace("&amp;", "&")) else { continue };
        if url.scheme() == "http" || url.scheme() == "https" {
            return Some(url.to_string());
        }
    }
    None
}
