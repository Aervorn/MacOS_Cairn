//! Sites connectés : pour archiver une page réservée aux membres (Reddit…), l'utilisateur se connecte une fois au site
//! dans une fenêtre de Cairn. Chaque site a son propre espace de navigation (cookies conservés, séparés du reste de
//! l'app et des autres sites) ; le navigateur caché qui archive ses pages utilise cet espace.
//! Cairn ne voit ni ne stocke le mot de passe : seuls les cookies du site restent dans son espace.

use crate::links::Db;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};
use url::Url;

const KEY: &str = "login_sites";

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    /// Domaine, sans « www. » (par exemple « reddit.com ») ; vaut aussi pour ses sous-domaines
    domain: String,
    /// Identifiant de l'espace de navigation du site (32 caractères hexadécimaux)
    store: String,
    /// Faux après « Se déconnecter » ; vrai à nouveau à la prochaine connexion
    connected: bool,
}

fn load(app: &AppHandle) -> Vec<Site> {
    crate::links::setting(app, KEY).and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default()
}

fn save(app: &AppHandle, sites: &[Site]) -> Result<(), String> {
    let json = serde_json::to_string(sites).map_err(|e| e.to_string())?;
    let db = app.state::<Db>();
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![KEY, json],
    )
    .map_err(|e| e.to_string())?;
    Ok(())
}

/// « https://www.reddit.com/r/x », « reddit.com »… → « reddit.com » ; « invalid_site » si ce n'est pas un domaine
fn clean_domain(raw: &str) -> Result<String, String> {
    let raw = raw.trim();
    let with_scheme = if raw.contains("://") { raw.to_string() } else { format!("https://{raw}") };
    let url = Url::parse(&with_scheme).map_err(|_| "invalid_site".to_string())?;
    let host = url.host_str().ok_or_else(|| "invalid_site".to_string())?.to_lowercase();
    let host = host.strip_prefix("www.").unwrap_or(&host).to_string();
    if !host.contains('.') || host.starts_with('.') || host.ends_with('.') {
        return Err("invalid_site".into());
    }
    Ok(host)
}

fn parse_store(hex: &str) -> Option<[u8; 16]> {
    if hex.len() != 32 {
        return None;
    }
    let mut out = [0u8; 16];
    for (i, byte) in out.iter_mut().enumerate() {
        *byte = u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).ok()?;
    }
    Some(out)
}

/// Nouvel identifiant d'espace : l'instant présent mêlé au domaine (unique en pratique)
fn new_store(domain: &str) -> String {
    let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let mut bytes = nanos.to_le_bytes();
    for (i, b) in domain.bytes().enumerate() {
        bytes[i % 16] ^= b.rotate_left((i / 16) as u32);
    }
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Espace de navigation à utiliser pour archiver cette adresse : celui d'un site connecté qui la couvre
pub(crate) fn store_for(app: &AppHandle, url: &str) -> Option<[u8; 16]> {
    let host = Url::parse(url).ok()?.host_str()?.to_lowercase();
    load(app)
        .into_iter()
        .find(|s| s.connected && (host == s.domain || host.ends_with(&format!(".{}", s.domain))))
        .and_then(|s| parse_store(&s.store))
}

/// Efface les cookies et données d'un espace : une fenêtre cachée l'ouvre le temps de le vider
fn clear_store(app: &AppHandle, store: [u8; 16]) -> Result<(), String> {
    let label = format!("logout-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
    let url = Url::parse("about:blank").map_err(|e| e.to_string())?;
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::External(url))
        .visible(false)
        .focused(false)
        .profile_identifier(store)
        .build()
        .map_err(|e| e.to_string())?;
    let result = window.clear_all_browsing_data().map_err(|e| e.to_string());
    let _ = window.destroy();
    result
}

#[tauri::command]
pub fn list_login_sites(app: AppHandle) -> Vec<Site> {
    load(&app)
}

/// Ouvre la fenêtre de connexion du site (et l'ajoute à la liste s'il n'y est pas encore)
#[tauri::command]
pub async fn site_login(app: AppHandle, domain: String, title: String) -> Result<String, String> {
    let domain = clean_domain(&domain)?;
    let mut sites = load(&app);
    let index = match sites.iter().position(|s| s.domain == domain) {
        Some(i) => i,
        None => {
            sites.push(Site { domain: domain.clone(), store: new_store(&domain), connected: true });
            sites.len() - 1
        }
    };
    sites[index].connected = true;
    let store = parse_store(&sites[index].store).ok_or_else(|| "invalid_site".to_string())?;
    save(&app, &sites)?;
    let label = format!("login-{}", sites[index].store);
    if let Some(existing) = app.get_webview_window(&label) {
        let _ = existing.set_focus();
        return Ok(domain);
    }
    let url = Url::parse(&format!("https://{domain}/")).map_err(|_| "invalid_site".to_string())?;
    let handle = app.clone();
    WebviewWindowBuilder::new(&app, label, WebviewUrl::External(url))
        .title(title)
        .inner_size(1000.0, 800.0)
        .profile_identifier(store)
        .build()
        .map_err(|e| e.to_string())?
        .on_window_event(move |event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                let _ = handle.emit("sites-changed", ());
            }
        });
    Ok(domain)
}

/// Se déconnecter : efface les cookies du site ; il reste dans la liste
#[tauri::command]
pub async fn site_logout(app: AppHandle, domain: String) -> Result<(), String> {
    let mut sites = load(&app);
    let Some(site) = sites.iter_mut().find(|s| s.domain == domain) else { return Ok(()) };
    if let Some(store) = parse_store(&site.store) {
        clear_store(&app, store)?;
    }
    site.connected = false;
    save(&app, &sites)
}

/// Supprimer le site : efface ses cookies et le retire de la liste
#[tauri::command]
pub async fn site_remove(app: AppHandle, domain: String) -> Result<(), String> {
    let mut sites = load(&app);
    if let Some(site) = sites.iter().find(|s| s.domain == domain) {
        if let Some(store) = parse_store(&site.store) {
            clear_store(&app, store)?;
        }
    }
    sites.retain(|s| s.domain != domain);
    save(&app, &sites)
}
