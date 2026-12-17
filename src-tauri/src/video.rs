//! Téléchargement de vidéos (YouTube, Vimeo…) avec yt-dlp, s'il est installé sur le Mac.
//! La vidéo est enregistrée comme les autres fichiers (dossier `files`) et lue dans Cairn.

use crate::files;
use crate::links::{reindex, setting, Busy, Db};
use rusqlite::params;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use tauri::{AppHandle, Emitter, Manager, State};

/// Une app macOS ne voit pas le PATH du terminal : on cherche aux endroits habituels (Homebrew, MacPorts…)
fn find_tool(name: &str) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin"].iter().map(PathBuf::from).collect();
    if let Some(home) = std::env::var_os("HOME") {
        dirs.push(PathBuf::from(home).join(".local/bin"));
    }
    dirs.into_iter().map(|d| d.join(name)).find(|p| p.is_file())
}

#[derive(Serialize)]
pub struct ToolInfo {
    version: String,
    path: String,
}

#[derive(Serialize)]
pub struct VideoTool {
    ytdlp: Option<ToolInfo>,
    ffmpeg: Option<ToolInfo>,
}

/// Version et emplacement d'un outil (« ffmpeg version 7.1-https://… » → « 7.1 »)
fn info_of(name: &str, arg: &str) -> Option<ToolInfo> {
    let path = find_tool(name)?;
    let out = Command::new(&path).arg(arg).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    let line = text.lines().next()?.trim();
    let raw = if name == "ffmpeg" { line.split_whitespace().nth(2).unwrap_or(line) } else { line };
    let version = raw.split('-').next().unwrap_or(raw).trim();
    Some(ToolInfo { version: if version.is_empty() { "?".to_string() } else { version.to_string() }, path: path.to_string_lossy().into_owned() })
}

/// yt-dlp et ffmpeg sont-ils installés ? (avec leur version et leur emplacement)
#[tauri::command]
pub async fn video_tool() -> VideoTool {
    tauri::async_runtime::spawn_blocking(|| VideoTool { ytdlp: info_of("yt-dlp", "--version"), ffmpeg: info_of("ffmpeg", "-version") })
        .await
        .unwrap_or(VideoTool { ytdlp: None, ffmpeg: None })
}

fn clean_tmp(folder: &Path, id: i64) {
    let prefix = format!("tmp-{id}.");
    if let Ok(entries) = std::fs::read_dir(folder) {
        for entry in entries.flatten() {
            if entry.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
}

/// Télécharge la vidéo (bloquant). Succès : rien à renvoyer, le fichier est enregistré. Échec : un code d'erreur.
fn download(app: &AppHandle, id: i64, url: &str, ytdlp: &Path) -> Result<(), String> {
    let folder = files::dir(app)?;
    clean_tmp(&folder, id);
    let height: u32 = setting(app, "video_quality").and_then(|v| v.parse().ok()).unwrap_or(1080);
    let max_mb: u64 = setting(app, "max_file_mb").and_then(|v| v.parse().ok()).unwrap_or(200);
    let ffmpeg = find_tool("ffmpeg");
    let h = if height == 0 { String::new() } else { format!("[height<={height}]") };
    // Avec ffmpeg : image et son séparés, assemblés en MP4. Sans : un fichier MP4 déjà complet (qualité plus basse)
    let format = if ffmpeg.is_some() {
        format!("bv*{h}[ext=mp4]+ba[ext=m4a]/b{h}[ext=mp4]/bv*{h}+ba/b{h}")
    } else {
        format!("b{h}[ext=mp4]/b{h}")
    };
    let template = folder.join(format!("tmp-{id}.%(ext)s")).to_string_lossy().into_owned();
    let mut cmd = Command::new(ytdlp);
    cmd.env("PATH", "/opt/homebrew/bin:/usr/local/bin:/opt/local/bin:/usr/bin:/bin")
        .args(["--no-playlist", "--no-simulate", "--print", "%(title)s", "--no-part", "--retries", "5", "--socket-timeout", "30"])
        .args(["-f", &format, "--merge-output-format", "mp4", "-o", &template]);
    if let Some(ff) = &ffmpeg {
        cmd.arg("--ffmpeg-location").arg(ff);
    }
    if max_mb > 0 {
        cmd.arg("--max-filesize").arg(format!("{max_mb}M"));
    }
    let output = cmd.arg("--").arg(url).output().map_err(|e| {
        eprintln!("[cairn] #{id} vidéo : yt-dlp n'a pas pu démarrer : {e}");
        "video_failed".to_string()
    })?;
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    let title = String::from_utf8_lossy(&output.stdout).lines().last().unwrap_or("").trim().to_string();
    // Le fichier produit (hors fichiers temporaires de yt-dlp)
    let prefix = format!("tmp-{id}.");
    let produced = std::fs::read_dir(&folder).ok().and_then(|rd| {
        rd.flatten().map(|e| e.path()).find(|p| {
            let n = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            n.starts_with(&prefix) && !n.ends_with(".part") && !n.ends_with(".ytdl") && !n.ends_with(".temp") && !n.contains(".f")
        })
    });
    let Some(produced) = produced else {
        eprintln!("[cairn] #{id} vidéo : aucun fichier produit (code {:?}) {}", output.status.code(), stderr.trim());
        clean_tmp(&folder, id);
        // Avec une taille maximale, yt-dlp ignore sans erreur une vidéo trop lourde
        return Err(if output.status.success() && max_mb > 0 { "too_large" } else { "video_failed" }.to_string());
    };
    let ext = produced.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_else(|| "mp4".to_string());
    let size = std::fs::metadata(&produced).map(|m| m.len() as i64).unwrap_or(0);
    files::remove_files_of(app, id);
    std::fs::rename(&produced, folder.join(format!("{id}.{ext}"))).map_err(|e| e.to_string())?;
    clean_tmp(&folder, id);
    let safe = title.replace(['/', ':'], "-");
    let name = if safe.is_empty() { format!("video.{ext}") } else { format!("{safe}.{ext}") };
    files::store(app, id, &name, &format!("video/{ext}"), size, "video", &ext);
    if let Some(th) = files::thumbnail(app, id) {
        files::set_image_if_empty(app, id, &th);
    }
    eprintln!("[cairn] #{id} vidéo : {size} octets enregistrés");
    Ok(())
}

fn record(app: &AppHandle, id: i64, result: &Result<(), String>) {
    let db = app.state::<Db>();
    let Ok(conn) = db.0.lock() else { return };
    let error: Option<&str> = result.as_ref().err().map(|s| s.as_str());
    let _ = conn.execute("UPDATE links SET archive_error = ?2 WHERE id = ?1", params![id, error]);
    reindex(&conn, id);
}

fn unbusy(app: &AppHandle, id: i64) {
    let busy = app.state::<Busy>();
    let Ok(mut set) = busy.0.lock() else { return };
    set.remove(&id);
}

/// Télécharge la vidéo d'un lien avec yt-dlp (en arrière-plan : la barre de progression s'affiche pendant ce temps)
#[tauri::command]
pub fn download_video(app: AppHandle, db: State<Db>, busy: State<Busy>, id: i64) -> Result<(), String> {
    let url: String = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT url FROM links WHERE id = ?1", params![id], |r| r.get(0)).map_err(|e| e.to_string())?
    };
    let ytdlp = find_tool("yt-dlp").ok_or_else(|| "no_ytdlp".to_string())?;
    if !busy.0.lock().map_err(|e| e.to_string())?.insert(id) {
        return Ok(()); // déjà en cours
    }
    let _ = app.emit("links-changed", ());
    tauri::async_runtime::spawn(async move {
        let worker = app.clone();
        let result = tauri::async_runtime::spawn_blocking(move || download(&worker, id, &url, &ytdlp))
            .await
            .unwrap_or_else(|_| Err("video_failed".to_string()));
        record(&app, id, &result);
        unbusy(&app, id);
        let _ = app.emit("links-changed", ());
    });
    Ok(())
}
