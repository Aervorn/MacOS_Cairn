//! Capture rapide : un raccourci clavier global enregistre l'adresse copiée dans le presse-papiers
//! (boîte de réception), puis une notification confirme.

use crate::links::{self, Busy, Db};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tauri_plugin_notification::NotificationExt;

/// Raccourci par défaut : ⌘⇧L
const DEFAULT: &str = "Command+Shift+KeyL";

pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, _shortcut, event| {
            if event.state() == ShortcutState::Pressed {
                let app = app.clone();
                std::thread::spawn(move || capture(&app));
            }
        })
        .build()
}

/// Raccourci enregistré dans les réglages (`None` : désactivé)
fn current(app: &AppHandle) -> Option<String> {
    match links::setting(app, "capture_shortcut") {
        None => Some(DEFAULT.to_string()),
        Some(v) if v.is_empty() => None,
        Some(v) => Some(v),
    }
}

/// Enregistre le raccourci au démarrage
pub fn init(app: &AppHandle) {
    if let Some(accelerator) = current(app) {
        if let Err(e) = app.global_shortcut().register(accelerator.as_str()) {
            eprintln!("[cairn] raccourci de capture « {accelerator} » indisponible : {e}");
        }
    }
}

/// Change le raccourci (chaîne vide : désactivé). En cas d'échec, l'ancien raccourci reste actif.
#[tauri::command]
pub fn set_capture_shortcut(app: AppHandle, db: State<Db>, accelerator: String) -> Result<(), String> {
    let old = current(&app);
    let shortcuts = app.global_shortcut();
    if let Some(o) = &old {
        let _ = shortcuts.unregister(o.as_str());
    }
    if !accelerator.is_empty() {
        if let Err(e) = shortcuts.register(accelerator.as_str()) {
            if let Some(o) = &old {
                let _ = shortcuts.register(o.as_str());
            }
            return Err(e.to_string());
        }
    }
    links::set_setting(db, "capture_shortcut".to_string(), accelerator)
}

/// Langue de l'interface, transmise par la page (`set_menu_language`) : 0 = pas encore connue, 1 = français, 2 = anglais
static UI_LANGUAGE: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);

pub(crate) fn set_ui_language(language: &str) {
    let code = if language.starts_with("fr") { 1 } else { 2 };
    UI_LANGUAGE.store(code, std::sync::atomic::Ordering::Relaxed);
}

/// Langue des notifications : celle de l'interface, sinon (avant que la page ne l'ait transmise) celle de macOS
pub(crate) fn french() -> bool {
    match UI_LANGUAGE.load(std::sync::atomic::Ordering::Relaxed) {
        1 => true,
        2 => false,
        _ => system_french(),
    }
}

/// La langue principale est-elle le français ? `list` : la réponse de `defaults`, une langue par ligne entre parenthèses,
/// la principale en premier (avec ou sans guillemets : `"fr-FR"`, `fr`).
fn french_first(list: &str) -> bool {
    let first = list.split(['(', ')', ',', '\n']).map(|l| l.trim().trim_matches('"')).find(|l| !l.is_empty());
    first.and_then(|l| l.split('-').next()) == Some("fr")
}

/// Langue de macOS
pub(crate) fn system_french() -> bool {
    std::process::Command::new("defaults")
        .args(["read", "-g", "AppleLanguages"])
        .output()
        .map(|o| french_first(&String::from_utf8_lossy(&o.stdout)))
        .unwrap_or(true)
}

fn notify(app: &AppHandle, body: &str) {
    if let Err(e) = app.notification().builder().title("Cairn").body(body).show() {
        eprintln!("[cairn] notification non affichée : {e}");
    }
}

fn capture(app: &AppHandle) {
    let fr = french();
    let clipboard = std::process::Command::new("pbpaste")
        .output()
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .unwrap_or_default();
    let address = clipboard.lines().next().unwrap_or("").trim().to_string();
    if !(address.starts_with("http://") || address.starts_with("https://")) {
        notify(app, if fr { "Aucune adresse web dans le presse-papiers" } else { "No web address in the clipboard" });
        return;
    }
    save_address(app, address, fr);
}

/// Enregistre une adresse dans la boîte de réception et confirme par une notification
fn save_address(app: &AppHandle, address: String, fr: bool) {
    match links::add_link(app.clone(), app.state::<Db>(), app.state::<Busy>(), address, None) {
        Ok(result) => {
            let site = result.link.domain.clone();
            let body = match (result.duplicate, fr) {
                _ if result.restored && fr => format!("Restauré depuis la corbeille : {site}"),
                _ if result.restored => format!("Restored from the trash: {site}"),
                (true, true) => format!("Déjà enregistré : {site}"),
                (true, false) => format!("Already saved: {site}"),
                (false, true) => format!("Enregistré : {site}"),
                (false, false) => format!("Saved: {site}"),
            };
            notify(app, &body);
            let _ = app.emit("links-changed", ());
        }
        Err(_) => notify(app, if fr { "Adresse non valide" } else { "Invalid address" }),
    }
}

// ---------- Bouton « + Cairn » du navigateur (adresses cairn://add?url=…) ----------

/// Dernière adresse reçue : macOS peut transmettre la même demande deux fois au lancement
static LAST: std::sync::Mutex<Option<(String, std::time::Instant)>> = std::sync::Mutex::new(None);

/// Traite une adresse cairn:// reçue du navigateur
pub fn open_url(app: &AppHandle, raw: &str) {
    let Ok(url) = url::Url::parse(raw) else { return };
    if url.scheme() != "cairn" || url.host_str() != Some("add") {
        eprintln!("[cairn] adresse cairn:// non reconnue : {raw}");
        return;
    }
    let Some(address) = url.query_pairs().find(|(k, _)| k == "url").map(|(_, v)| v.trim().to_string()) else { return };
    if let Ok(mut last) = LAST.lock() {
        if matches!(&*last, Some((a, at)) if *a == address && at.elapsed().as_secs() < 3) {
            return;
        }
        *last = Some((address.clone(), std::time::Instant::now()));
    }
    let fr = french();
    if !(address.starts_with("http://") || address.starts_with("https://")) {
        notify(app, if fr { "Cette page ne peut pas être enregistrée" } else { "This page can't be saved" });
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || save_address(&app, address, fr));
}
