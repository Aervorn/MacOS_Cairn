//! Pont avec l'extension de navigateur : un petit serveur HTTP sur 127.0.0.1 (jamais accessible depuis le réseau).
//!
//! `POST /add` avec `{"url": "…"}` enregistre le lien dans la boîte de réception.
//! Seules les requêtes d'une extension (origine `chrome-extension://` ou `moz-extension://`) portant l'en-tête
//! `X-Cairn` sont acceptées : une page web ordinaire ne peut pas ajouter de liens en douce.

use crate::links::{self, Busy, Db};
use serde::Deserialize;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const PORT: u16 = 47821;
static LISTENING: AtomicBool = AtomicBool::new(false);

#[derive(Deserialize)]
struct AddBody {
    url: String,
}

fn reply(stream: &mut TcpStream, status: &str, body: &str) {
    let _ = write!(
        stream,
        "HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
}

fn handle(app: &AppHandle, mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut reader = BufReader::new(match stream.try_clone() {
        Ok(s) => s,
        Err(_) => return,
    });
    let mut line = String::new();
    if reader.read_line(&mut line).is_err() {
        return;
    }
    let mut parts = line.split_whitespace();
    let (method, path) = (parts.next().unwrap_or("").to_string(), parts.next().unwrap_or("").to_string());
    let (mut length, mut origin, mut marked) = (0usize, String::new(), false);
    loop {
        let mut header = String::new();
        if reader.read_line(&mut header).is_err() || header.trim().is_empty() {
            break;
        }
        let Some((name, value)) = header.split_once(':') else { continue };
        match name.trim().to_ascii_lowercase().as_str() {
            "content-length" => length = value.trim().parse().unwrap_or(0),
            "origin" => origin = value.trim().to_string(),
            "x-cairn" => marked = true,
            _ => {}
        }
    }
    let from_extension = origin.starts_with("chrome-extension://") || origin.starts_with("moz-extension://");
    if !from_extension || !marked {
        return reply(&mut stream, "403 Forbidden", r#"{"status":"forbidden"}"#);
    }
    match (method.as_str(), path.as_str()) {
        ("GET", "/ping") => reply(&mut stream, "200 OK", r#"{"app":"cairn"}"#),
        ("POST", "/add") if length > 0 && length < 64 * 1024 => {
            let mut body = vec![0u8; length];
            if reader.read_exact(&mut body).is_err() {
                return reply(&mut stream, "400 Bad Request", r#"{"status":"invalid"}"#);
            }
            let Ok(AddBody { url }) = serde_json::from_slice::<AddBody>(&body) else {
                return reply(&mut stream, "400 Bad Request", r#"{"status":"invalid"}"#);
            };
            let url = url.trim().to_string();
            if !(url.starts_with("http://") || url.starts_with("https://")) {
                return reply(&mut stream, "200 OK", r#"{"status":"invalid"}"#);
            }
            match links::add_link(app.clone(), app.state::<Db>(), app.state::<Busy>(), url, None) {
                Ok(r) => {
                    let _ = app.emit("links-changed", ());
                    let status = if r.restored { "restored" } else if r.duplicate { "duplicate" } else { "added" };
                    reply(&mut stream, "200 OK", &format!(r#"{{"status":"{status}"}}"#));
                }
                Err(_) => reply(&mut stream, "200 OK", r#"{"status":"invalid"}"#),
            }
        }
        _ => reply(&mut stream, "404 Not Found", r#"{"status":"unknown"}"#),
    }
}

/// Lance le serveur. Si le port est pris (autre exemplaire de Cairn ouvert), l'extension parle à celui-là.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        let listener = match TcpListener::bind(("127.0.0.1", PORT)) {
            Ok(l) => l,
            Err(e) => {
                eprintln!("[cairn] pont avec l'extension indisponible (port {PORT}) : {e}");
                return;
            }
        };
        LISTENING.store(true, Ordering::SeqCst);
        for stream in listener.incoming().flatten() {
            let app = app.clone();
            std::thread::spawn(move || handle(&app, stream));
        }
    });
}

// ---------- Fichiers de l'extension ----------

const FILES: &[(&str, &[u8])] = &[
    ("manifest.json", include_bytes!("../../extension/manifest.json")),
    ("background.js", include_bytes!("../../extension/background.js")),
    ("_locales/fr/messages.json", include_bytes!("../../extension/_locales/fr/messages.json")),
    ("_locales/en/messages.json", include_bytes!("../../extension/_locales/en/messages.json")),
    ("icons/icon-16.png", include_bytes!("../../extension/icons/icon-16.png")),
    ("icons/icon-32.png", include_bytes!("../../extension/icons/icon-32.png")),
    ("icons/icon-48.png", include_bytes!("../../extension/icons/icon-48.png")),
    ("icons/icon-128.png", include_bytes!("../../extension/icons/icon-128.png")),
];

/// Copie l'extension dans les données de l'app (à jour à chaque version) et renvoie son dossier
fn write_extension(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("extension");
    for (name, content) in FILES {
        let path = dir.join(name);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        if std::fs::read(&path).ok().as_deref() != Some(*content) {
            std::fs::write(&path, content).map_err(|e| e.to_string())?;
        }
    }
    Ok(dir)
}

#[derive(serde::Serialize)]
pub struct BridgeInfo {
    listening: bool,
    port: u16,
    folder: String,
}

#[tauri::command]
pub fn bridge_info(app: AppHandle) -> Result<BridgeInfo, String> {
    let folder = write_extension(&app)?;
    Ok(BridgeInfo { listening: LISTENING.load(Ordering::SeqCst), port: PORT, folder: folder.to_string_lossy().into_owned() })
}

/// Montre le dossier de l'extension dans le Finder, pour « Charger l'extension non empaquetée »
#[tauri::command]
pub fn reveal_extension(app: AppHandle) -> Result<(), String> {
    let dir = write_extension(&app)?;
    std::process::Command::new("open").arg("-R").arg(&dir).spawn().map_err(|e| e.to_string())?;
    Ok(())
}
