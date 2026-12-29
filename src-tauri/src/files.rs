//! Fichiers (PDF, images, vidéos, audio) enregistrés depuis une adresse directe.
//! Ils sont copiés dans le dossier `files` des données de l'app (hors de la base, donc hors de la sauvegarde iCloud).

use crate::links::{setting, Db};
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use serde::Serialize;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};
use url::Url;

pub(crate) const USER_AGENT: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

const EXTENSIONS: &[(&str, &str)] = &[
    ("pdf", "pdf"),
    ("jpg", "image"), ("jpeg", "image"), ("png", "image"), ("gif", "image"), ("webp", "image"), ("avif", "image"), ("svg", "image"), ("heic", "image"),
    ("mp4", "video"), ("mov", "video"), ("webm", "video"), ("m4v", "video"),
    ("mp3", "audio"), ("m4a", "audio"), ("flac", "audio"), ("wav", "audio"), ("ogg", "audio"),
];

fn kind_for_ext(ext: &str) -> Option<&'static str> {
    EXTENSIONS.iter().find(|(e, _)| *e == ext).map(|(_, k)| *k)
}

fn kind_for_mime(mime: &str) -> Option<&'static str> {
    if mime == "application/pdf" {
        Some("pdf")
    } else if mime.starts_with("image/") {
        Some("image")
    } else if mime.starts_with("video/") {
        Some("video")
    } else if mime.starts_with("audio/") {
        Some("audio")
    } else {
        None
    }
}

fn ext_for_mime(mime: &str) -> String {
    match mime {
        "application/pdf" => "pdf",
        "image/jpeg" => "jpg",
        "image/svg+xml" => "svg",
        "video/quicktime" => "mov",
        "audio/mpeg" => "mp3",
        "audio/mp4" | "audio/x-m4a" => "m4a",
        other => other.rsplit('/').next().unwrap_or("bin"),
    }
    .chars()
    .filter(|c| c.is_ascii_alphanumeric())
    .take(5)
    .collect()
}

fn ext_of(url: &Url) -> Option<String> {
    let last = url.path_segments()?.last()?;
    let (_, ext) = last.rsplit_once('.')?;
    let ext = ext.to_lowercase();
    if ext.is_empty() || ext.len() > 5 {
        None
    } else {
        Some(ext)
    }
}

/// L'adresse se termine par une extension de fichier connue (PDF, image, vidéo, audio)
pub(crate) fn looks_like_file(url: &str) -> bool {
    Url::parse(url).ok().and_then(|u| ext_of(&u)).and_then(|e| kind_for_ext(&e).map(|_| ())).is_some()
}

fn percent_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("files");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

/// Met en place le fichier reçu (`{id}.{ext}`), puis retire l'ancienne copie et sa miniature.
/// Dans cet ordre : si la mise en place échoue, l'ancienne copie est intacte.
pub(crate) fn replace_file(folder: &Path, id: i64, received: &Path, ext: &str) -> std::io::Result<()> {
    let target = format!("{id}.{ext}");
    std::fs::rename(received, folder.join(&target))?;
    let prefix = format!("{id}.");
    for entry in std::fs::read_dir(folder)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with(&prefix) && name != target {
            let _ = std::fs::remove_file(entry.path());
        }
    }
    Ok(())
}

pub(crate) fn store(app: &AppHandle, id: i64, name: &str, mime: &str, size: i64, kind: &str, ext: &str) {
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return };
    let _ = conn.execute(
        "INSERT INTO files (link_id, name, mime, size, kind, ext, saved_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, strftime('%s','now'))
         ON CONFLICT(link_id) DO UPDATE SET name = excluded.name, mime = excluded.mime, size = excluded.size,
             kind = excluded.kind, ext = excluded.ext, saved_at = excluded.saved_at",
        params![id, name, mime, size, kind, ext],
    );
}

/// Télécharge l'adresse si c'est un fichier (PDF, image, vidéo, audio). `Ok(None)` : ce n'est pas un fichier.
/// En cas de succès : le nom du fichier et son genre (« pdf », « image », « video », « audio »).
async fn fetch_reqwest(app: &AppHandle, id: i64, url: &str) -> Result<Option<(String, &'static str)>, String> {
    let max_mb: u64 = setting(app, "max_file_mb").and_then(|v| v.parse().ok()).unwrap_or(200);
    let limit = max_mb * 1_048_576;
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(900))
        .user_agent(USER_AGENT)
        .build()
        .map_err(|_| "network".to_string())?;
    let mut resp = client
        .get(url)
        .send()
        .await
        .map_err(|e| {
            eprintln!("[cairn] #{id} fichier : échec de la requête : {e:?}");
            if e.is_timeout() { "timeout".to_string() } else { "network".to_string() }
        })?;
    if !resp.status().is_success() {
        return Err(format!("http_{}", resp.status().as_u16()));
    }
    let mime = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| v.split(';').next().unwrap_or("").trim().to_lowercase())
        .unwrap_or_default();
    let final_url = resp.url().clone();
    let url_ext = ext_of(&final_url);
    let kind = kind_for_mime(&mime).or_else(|| {
        if mime.is_empty() || mime == "application/octet-stream" {
            url_ext.as_deref().and_then(kind_for_ext)
        } else {
            None
        }
    });
    eprintln!(
        "[cairn] #{id} fichier : statut {}, type {mime:?}, taille annoncée {:?}, adresse finale {final_url}",
        resp.status(),
        resp.content_length()
    );
    let Some(kind) = kind else { return Ok(None) };
    if limit > 0 && resp.content_length().map(|n| n > limit).unwrap_or(false) {
        return Err("too_large".into());
    }
    let ext = url_ext.filter(|e| kind_for_ext(e).is_some()).unwrap_or_else(|| ext_for_mime(&mime));
    let folder = dir(app)?;
    // Nom à part : l'ancienne copie (`{id}.…`) reste en place jusqu'à ce que la nouvelle soit complète
    let partial = folder.join(format!("tmp-{id}.partial"));
    let mut file = std::fs::File::create(&partial).map_err(|e| e.to_string())?;
    let mut total: u64 = 0;
    loop {
        match resp.chunk().await {
            Ok(Some(chunk)) => {
                total += chunk.len() as u64;
                if limit > 0 && total > limit {
                    drop(file);
                    let _ = std::fs::remove_file(&partial);
                    return Err("too_large".into());
                }
                if file.write_all(&chunk).is_err() {
                    drop(file);
                    let _ = std::fs::remove_file(&partial);
                    return Err("disk".into());
                }
            }
            Ok(None) => break,
            Err(e) => {
                eprintln!("[cairn] #{id} fichier : coupure après {total} octets : {e:?}");
                drop(file);
                let _ = std::fs::remove_file(&partial);
                return Err("network".into());
            }
        }
    }
    drop(file);
    eprintln!("[cairn] #{id} fichier : {total} octets reçus");
    if kind == "pdf" && !pdf_complete(&partial) {
        eprintln!("[cairn] #{id} fichier : PDF incomplet (pas de marqueur de fin)");
        let _ = std::fs::remove_file(&partial);
        return Err("incomplete".into());
    }
    replace_file(&folder, id, &partial, &ext).map_err(|e| e.to_string())?;
    let name = final_url
        .path_segments()
        .and_then(|s| s.last().map(percent_decode))
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| format!("{}.{}", final_url.host_str().unwrap_or("fichier"), ext));
    store(app, id, &name, &mime, total as i64, kind, &ext);
    Ok(Some((name, kind)))
}

/// Un PDF complet se termine par le marqueur « %%EOF » (parfois suivi de quelques octets)
fn pdf_complete(path: &std::path::Path) -> bool {
    use std::io::{Read, Seek, SeekFrom};
    let Ok(mut f) = std::fs::File::open(path) else { return false };
    let Ok(len) = f.metadata().map(|m| m.len()) else { return false };
    let start = len.saturating_sub(2048);
    if f.seek(SeekFrom::Start(start)).is_err() {
        return false;
    }
    let mut tail = Vec::new();
    if f.read_to_end(&mut tail).is_err() {
        return false;
    }
    tail.windows(5).any(|w| w == b"%%EOF")
}

/// Plan B : le `curl` de macOS (autre empreinte TLS, nouvelles tentatives automatiques)
async fn fetch_curl(app: &AppHandle, id: i64, url: &str) -> Result<Option<(String, &'static str)>, String> {
    let max_mb: u64 = setting(app, "max_file_mb").and_then(|v| v.parse().ok()).unwrap_or(200);
    let limit = max_mb * 1_048_576;
    let folder = dir(app)?;
    let partial = folder.join(format!("tmp-{id}.partial"));
    let target_url = url.to_string();
    let partial_arg = partial.to_string_lossy().into_owned();
    let output = tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = std::process::Command::new("curl");
        cmd.args(["-sSL", "--fail", "--retry", "3", "--retry-all-errors", "--retry-delay", "2", "--connect-timeout", "15", "--max-time", "900"])
            .args(["-A", USER_AGENT, "-o", &partial_arg, "-w", "%{content_type}\n%{url_effective}"]);
        if limit > 0 {
            cmd.args(["--max-filesize", &limit.to_string()]);
        }
        cmd.arg(&target_url).output()
    })
    .await
    .map_err(|_| "network".to_string())?
    .map_err(|_| "network".to_string())?;
    if !output.status.success() {
        let _ = std::fs::remove_file(&partial);
        eprintln!("[cairn] #{id} fichier (curl) : code {:?} {}", output.status.code(), String::from_utf8_lossy(&output.stderr).trim());
        return Err(match output.status.code() {
            Some(22) => "refused".to_string(),
            Some(63) => "too_large".to_string(),
            Some(28) => "timeout".to_string(),
            _ => "network".to_string(),
        });
    }
    let out = String::from_utf8_lossy(&output.stdout).into_owned();
    let mut lines = out.lines();
    let mime = lines.next().unwrap_or("").split(';').next().unwrap_or("").trim().to_lowercase();
    let final_url = Url::parse(lines.next().unwrap_or("")).map_err(|_| "network".to_string())?;
    let Some((kind, ext)) = classify(&mime, &final_url) else {
        let _ = std::fs::remove_file(&partial);
        return Ok(None);
    };
    let total = std::fs::metadata(&partial).map(|m| m.len()).unwrap_or(0);
    eprintln!("[cairn] #{id} fichier (curl) : {total} octets reçus, type {mime:?}");
    if kind == "pdf" && !pdf_complete(&partial) {
        let _ = std::fs::remove_file(&partial);
        return Err("incomplete".into());
    }
    replace_file(&folder, id, &partial, &ext).map_err(|e| e.to_string())?;
    let name = display_name(&final_url, &ext);
    store(app, id, &name, &mime, total as i64, kind, &ext);
    Ok(Some((name, kind)))
}

fn classify(mime: &str, final_url: &Url) -> Option<(&'static str, String)> {
    let url_ext = ext_of(final_url);
    let kind = kind_for_mime(mime).or_else(|| {
        if mime.is_empty() || mime == "application/octet-stream" {
            url_ext.as_deref().and_then(kind_for_ext)
        } else {
            None
        }
    })?;
    let ext = url_ext.filter(|e| kind_for_ext(e).is_some()).unwrap_or_else(|| ext_for_mime(mime));
    Some((kind, ext))
}

fn display_name(final_url: &Url, ext: &str) -> String {
    final_url
        .path_segments()
        .and_then(|s| s.last().map(percent_decode))
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| format!("{}.{}", final_url.host_str().unwrap_or("fichier"), ext))
}

/// Télécharge l'adresse si c'est un fichier. `Ok(None)` : ce n'est pas un fichier.
/// En cas d'échec réseau ou de fichier incomplet, une seconde méthode (curl) est tentée.
pub(crate) async fn try_save(app: &AppHandle, id: i64, url: &str) -> Result<Option<(String, &'static str)>, String> {
    match fetch_reqwest(app, id, url).await {
        Err(code) if code == "network" || code == "incomplete" || code == "timeout" => {
            eprintln!("[cairn] #{id} fichier : « {code} », nouvel essai avec curl");
            fetch_curl(app, id, url).await
        }
        other => other,
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    path: String,
    name: String,
    mime: String,
    size: i64,
    kind: String,
}

fn find(app: &AppHandle, db: &State<Db>, id: i64) -> Result<Option<FileInfo>, String> {
    let row: Option<(String, String, i64, String, String)> = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT name, mime, size, kind, ext FROM files WHERE link_id = ?1", params![id], |r| {
            Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
        })
        .optional()
        .map_err(|e| e.to_string())?
    };
    let Some((name, mime, size, kind, ext)) = row else { return Ok(None) };
    let path = dir(app)?.join(format!("{id}.{ext}"));
    if !path.exists() {
        return Ok(None);
    }
    Ok(Some(FileInfo { path: path.to_string_lossy().into_owned(), name, mime, size, kind }))
}

/// Le fichier enregistré pour ce lien, s'il y en a un
#[tauri::command]
pub fn get_file(app: AppHandle, db: State<Db>, id: i64) -> Result<Option<FileInfo>, String> {
    find(&app, &db, id)
}

/// Montre le fichier dans le Finder
#[tauri::command]
pub fn reveal_file(app: AppHandle, db: State<Db>, id: i64) -> Result<(), String> {
    let info = find(&app, &db, id)?.ok_or_else(|| "missing".to_string())?;
    std::process::Command::new("open").args(["-R", &info.path]).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

/// Ouvre le fichier avec l'app macOS par défaut
#[tauri::command]
pub fn open_file(app: AppHandle, db: State<Db>, id: i64) -> Result<(), String> {
    let info = find(&app, &db, id)?.ok_or_else(|| "missing".to_string())?;
    std::process::Command::new("open").arg(&info.path).spawn().map_err(|e| e.to_string())?;
    Ok(())
}

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ImportReport {
    added: u32,
    duplicates: u32,
    unsupported: u32,
    too_large: u32,
    failed: u32,
}

fn mime_for_ext(ext: &str, kind: &str) -> String {
    match ext {
        "pdf" => "application/pdf".to_string(),
        "jpg" | "jpeg" => "image/jpeg".to_string(),
        "svg" => "image/svg+xml".to_string(),
        "mov" => "video/quicktime".to_string(),
        "mp3" => "audio/mpeg".to_string(),
        "m4a" => "audio/mp4".to_string(),
        _ => format!("{kind}/{ext}"),
    }
}

/// Adresse de lecture d'un fichier du dossier `files` (même forme que `convertFileSrc` côté interface)
fn asset_url(path: &std::path::Path) -> String {
    let mut out = String::from("asset://localhost/");
    for b in path.to_string_lossy().bytes() {
        if b.is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b) {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn import_blocking(app: &AppHandle, paths: Vec<String>, folder_id: Option<i64>) -> Result<ImportReport, String> {
    let max_mb: u64 = setting(app, "max_file_mb").and_then(|v| v.parse().ok()).unwrap_or(200);
    let limit = max_mb * 1_048_576;
    let folder = dir(app)?;
    let mut report = ImportReport::default();
    for raw in paths {
        let path = PathBuf::from(&raw);
        let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
        let kind = match kind_for_ext(&ext) {
            Some(k) if path.is_file() => k,
            _ => {
                report.unsupported += 1;
                continue;
            }
        };
        let size = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if limit > 0 && size > limit {
            report.too_large += 1;
            continue;
        }
        let Ok(url) = Url::from_file_path(&path) else {
            report.unsupported += 1;
            continue;
        };
        let url = url.to_string();
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| format!("fichier.{ext}"));
        // Insertion du lien (le verrou est relâché avant la copie du fichier)
        let id = {
            let db = app.state::<Db>();
            let Ok(conn) = db.0.lock() else { return Err("db".into()) };
            let _ = conn.execute("UPDATE links SET deleted_at = NULL WHERE norm_url = ?1", params![url]);
            if conn.query_row("SELECT 1 FROM links WHERE norm_url = ?1", params![url], |_| Ok(())).is_ok() {
                report.duplicates += 1;
                continue;
            }
            let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
            if conn
                .execute(
                    "INSERT INTO links (url, norm_url, domain, added_at, inbox, folder_id) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                    params![url, url, "Fichier local", now, folder_id.is_none(), folder_id],
                )
                .is_err()
            {
                report.failed += 1;
                continue;
            }
            conn.last_insert_rowid()
        };
        let target = folder.join(format!("{id}.{ext}"));
        if std::fs::copy(&path, &target).is_err() {
            let _ = std::fs::remove_file(&target);
            if let Ok(conn) = app.state::<Db>().0.lock() {
                let _ = conn.execute("DELETE FROM links WHERE id = ?1", params![id]);
            }
            report.failed += 1;
            continue;
        }
        store(app, id, &name, &mime_for_ext(&ext, kind), size as i64, kind, &ext);
        let image = if kind == "image" { Some(asset_url(&target)) } else { thumbnail(app, id) };
        let db = app.state::<Db>();
        if let Ok(conn) = db.0.lock() {
            let _ = conn.execute(
                "UPDATE links SET page_title = ?1, image = ?2, fetched = 1, archive_error = NULL WHERE id = ?3",
                params![name, image, id],
            );
            crate::links::reindex(&conn, id);
        }
        report.added += 1;
    }
    Ok(report)
}

/// Ajoute des fichiers du Mac (déposés sur la fenêtre) : une copie est enregistrée dans Cairn
#[tauri::command]
pub async fn import_files(app: AppHandle, paths: Vec<String>, folder_id: Option<i64>) -> Result<ImportReport, String> {
    let worker = app.clone();
    let report = tauri::async_runtime::spawn_blocking(move || import_blocking(&worker, paths, folder_id))
        .await
        .map_err(|e| e.to_string())??;
    let _ = app.emit("links-changed", ());
    Ok(report)
}

/// Miniature d'un fichier enregistré (première page d'un PDF, image d'une vidéo…), produite par l'Aperçu rapide de macOS.
/// Renvoie l'adresse de lecture de la miniature.
/// Script JXA : le texte d'un PDF, lu par PDFKit (le moteur PDF de macOS)
const PDF_TEXT_SCRIPT: &str = "ObjC.import('PDFKit');
function run(argv) {
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!doc || doc.isNil()) return '';
  const text = doc.string;
  return (!text || text.isNil()) ? '' : text.js;
}";

/// Texte indexé au plus (au-delà, la fin du document n'est pas cherchable)
const MAX_TEXT_BYTES: usize = 2_000_000;

/// Extrait le texte d'un PDF enregistré et l'ajoute à la recherche. Sans effet pour les autres fichiers.
/// Un PDF scanné (images sans calque texte) ne donne rien : il n'y a pas de reconnaissance de caractères.
pub(crate) fn extract_text(app: &AppHandle, id: i64) {
    let ext = {
        let db = app.state::<Db>();
        let Ok(conn) = db.0.lock() else { return };
        conn.query_row("SELECT ext FROM files WHERE link_id = ?1 AND kind = 'pdf'", params![id], |r| r.get::<_, String>(0)).ok()
    };
    let Some(ext) = ext else { return };
    let Ok(folder) = dir(app) else { return };
    let source = folder.join(format!("{id}.{ext}"));
    if !source.exists() {
        return;
    }
    let output = std::process::Command::new("osascript").args(["-l", "JavaScript", "-e", PDF_TEXT_SCRIPT]).arg(&source).output();
    let mut text = match output {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).split_whitespace().collect::<Vec<_>>().join(" "),
        Ok(o) => {
            eprintln!("[cairn] #{id} texte du PDF : échec ({})", String::from_utf8_lossy(&o.stderr).trim());
            return;
        }
        Err(e) => {
            eprintln!("[cairn] #{id} texte du PDF : échec ({e})");
            return;
        }
    };
    if text.len() > MAX_TEXT_BYTES {
        let mut cut = MAX_TEXT_BYTES;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
    }
    eprintln!("[cairn] #{id} texte du PDF : {} caractères", text.chars().count());
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return };
    let _ = conn.execute("UPDATE files SET text = ?1 WHERE link_id = ?2", params![text, id]);
    crate::links::reindex(&conn, id);
}

/// Au démarrage : extrait le texte des PDF qui n'ont pas encore été lus
pub fn backfill_text(app: &AppHandle) {
    let ids: Vec<i64> = {
        let db = app.state::<Db>();
        let Ok(conn) = db.0.lock() else { return };
        let Ok(mut stmt) = conn.prepare("SELECT link_id FROM files WHERE kind = 'pdf' AND text IS NULL") else { return };
        let Ok(rows) = stmt.query_map([], |r| r.get::<_, i64>(0)) else { return };
        rows.flatten().collect()
    };
    for id in ids {
        extract_text(app, id);
    }
}

pub(crate) fn thumbnail(app: &AppHandle, id: i64) -> Option<String> {
    // Chaque fichier enregistré passe par ici (sauf les images) : on en profite pour indexer le texte des PDF
    extract_text(app, id);
    let folder = dir(app).ok()?;
    let prefix = format!("{id}.");
    let source = std::fs::read_dir(&folder).ok()?.flatten().map(|e| e.path()).find(|p| {
        let n = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        n.starts_with(&prefix) && !n.contains(".thumb.") && !n.ends_with(".partial")
    })?;
    let tmp = folder.join(format!("thumb-{id}.tmp"));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).ok()?;
    let _ = std::process::Command::new("qlmanage").args(["-t", "-s", "640", "-o"]).arg(&tmp).arg(&source).output();
    let png = std::fs::read_dir(&tmp).ok().and_then(|rd| rd.flatten().map(|e| e.path()).find(|p| p.extension().map(|x| x == "png").unwrap_or(false)));
    let target = folder.join(format!("{id}.thumb.png"));
    let result = png.and_then(|p| std::fs::rename(p, &target).ok()).map(|_| asset_url(&target));
    let _ = std::fs::remove_dir_all(&tmp);
    if result.is_none() {
        eprintln!("[cairn] #{id} miniature : aucune image produite");
    }
    result
}

pub(crate) async fn thumbnail_async(app: &AppHandle, id: i64) -> Option<String> {
    let worker = app.clone();
    tauri::async_runtime::spawn_blocking(move || thumbnail(&worker, id)).await.ok().flatten()
}

/// Enregistre l'adresse de la miniature si le lien n'a pas déjà d'image
pub(crate) fn set_image_if_empty(app: &AppHandle, id: i64, image: &str) {
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return };
    let _ = conn.execute("UPDATE links SET image = ?1 WHERE id = ?2 AND (image IS NULL OR image = '')", params![image, id]);
}

/// Au démarrage : crée la miniature des fichiers (PDF, vidéos, audio) qui n'en ont pas encore
pub fn backfill_thumbnails(app: &AppHandle) {
    let ids: Vec<i64> = {
        let db = app.state::<Db>();
        let Ok(conn) = db.0.lock() else { return };
        let Ok(mut stmt) = conn.prepare(
            "SELECT files.link_id FROM files JOIN links ON links.id = files.link_id WHERE files.kind != 'image' AND (links.image IS NULL OR links.image = '')",
        ) else {
            return;
        };
        let Ok(rows) = stmt.query_map([], |r| r.get::<_, i64>(0)) else { return };
        rows.flatten().collect()
    };
    let mut changed = false;
    for id in ids {
        if let Some(th) = thumbnail(app, id) {
            set_image_if_empty(app, id, &th);
            changed = true;
        }
    }
    if changed {
        let _ = app.emit("links-changed", ());
    }
}

// ---------- Restauration d'une sauvegarde ----------
//
// Les fichiers ne sont pas dans les sauvegardes. Ceux que la base restaurée ne connaît pas sont mis de côté dans
// `files-aside`, un dossier par fichier : `{id}-{saved_at}`. Ils reviennent si l'on restaure une sauvegarde qui les connaît.

/// Copie de la base d'avant la restauration : sa présence indique qu'il reste des fichiers à ranger
pub(crate) const REPLACED_DB: &str = "cairn.db.replaced";
const ASIDE: &str = "files-aside";

/// Fichiers connus d'une base : numéro du lien → (date d'enregistrement, extension, adresse du lien)
fn known_files(conn: &Connection) -> rusqlite::Result<HashMap<i64, (i64, String, String)>> {
    let mut stmt = conn.prepare("SELECT f.link_id, f.saved_at, f.ext, l.norm_url FROM files f JOIN links l ON l.id = f.link_id")?;
    let rows = stmt.query_map([], |r| Ok((r.get(0)?, (r.get(1)?, r.get(2)?, r.get(3)?))))?;
    rows.collect()
}

/// Déplace tous les fichiers d'un lien (le fichier et sa miniature) d'un dossier à un autre
fn move_files(id: i64, from: &Path, to: &Path) -> std::io::Result<()> {
    let prefix = format!("{id}.");
    for entry in std::fs::read_dir(from)?.flatten() {
        let name = entry.file_name();
        if name.to_string_lossy().starts_with(&prefix) {
            std::fs::create_dir_all(to)?;
            std::fs::rename(entry.path(), to.join(name))?;
        }
    }
    Ok(())
}

/// Après une restauration : met de côté les fichiers que la base restaurée ne connaît pas, et ramène ceux qu'elle connaît.
/// Sans effet s'il n'y a rien à ranger. Interrompu, le rangement reprend au lancement suivant.
pub(crate) fn settle_restore(data: &Path, conn: &Connection) -> Result<(), String> {
    let marker = data.join(REPLACED_DB);
    if !marker.exists() {
        return Ok(());
    }
    let folder = data.join("files");
    let aside = data.join(ASIDE);
    std::fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let before = {
        let old = Connection::open_with_flags(&marker, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|e| e.to_string())?;
        known_files(&old).map_err(|e| e.to_string())?
    };
    let now = known_files(conn).map_err(|e| e.to_string())?;
    for (id, (saved_at, ext, url)) in &before {
        // Reste en place : le même fichier, ou une copie plus récente du même lien. Le numéro seul ne suffit pas :
        // la base restaurée peut l'avoir donné à un autre lien.
        let stays = now.get(id).is_some_and(|(s, e, u)| {
            u == url && e == ext && (s == saved_at || !aside.join(format!("{id}-{s}")).exists())
        });
        let place = aside.join(format!("{id}-{saved_at}"));
        // Déjà mis de côté lors d'un rangement interrompu : ce qui est dans `files` est alors le fichier ramené
        if !stays && !place.join(format!("{id}.{ext}")).exists() {
            move_files(*id, &folder, &place).map_err(|e| e.to_string())?;
        }
    }
    for (id, (saved_at, ..)) in &now {
        let place = aside.join(format!("{id}-{saved_at}"));
        if place.is_dir() {
            move_files(*id, &place, &folder).map_err(|e| e.to_string())?;
            let _ = std::fs::remove_dir(&place);
        }
    }
    let _ = std::fs::remove_dir(&aside); // seulement s'il est vide
    std::fs::remove_file(&marker).map_err(|e| e.to_string())
}

/// Efface les fichiers mis de côté (« Supprimer définitivement » dans la zone de danger)
pub(crate) fn clear_aside(app: &AppHandle) {
    if let Ok(data) = app.path().app_data_dir() {
        let _ = std::fs::remove_dir_all(data.join(ASIDE));
    }
}

/// Supprime du disque les fichiers dont le lien n'existe plus (lien supprimé définitivement, corbeille vidée…)
pub fn sweep(app: &AppHandle) {
    let Ok(folder) = dir(app) else { return };
    // Restauration dont les fichiers ne sont pas encore rangés : ne rien effacer
    if folder.with_file_name(REPLACED_DB).exists() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(folder) else { return };
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let keep = !name.ends_with(".partial")
            && name
                .split('.')
                .next()
                .and_then(|s| s.parse::<i64>().ok())
                .map(|id| conn.query_row("SELECT 1 FROM files WHERE link_id = ?1", params![id], |_| Ok(())).is_ok())
                .unwrap_or(false);
        if !keep {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}
