//! Page réelle d'un lien non archivé, affichée dans la fenêtre de Cairn : une vue web enfant, placée
//! exactement sur la zone de lecture. Cette vue n'a aucune permission (aucun accès à l'API de Cairn).

use std::sync::atomic::{AtomicUsize, Ordering};
use tauri::webview::WebviewBuilder;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, WebviewUrl};
use url::Url;

#[cfg(target_os = "macos")]
use {
    block2::RcBlock,
    objc2::rc::Retained,
    objc2_foundation::{MainThreadMarker, NSError, NSString, NSURLRequest, NSURL},
    objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKWebView},
};

static COUNTER: AtomicUsize = AtomicUsize::new(0);
const PREFIX: &str = "live-";

fn close_all(app: &AppHandle) {
    for (label, webview) in app.webviews() {
        if label.starts_with(PREFIX) {
            let _ = webview.close();
        }
    }
}

/// Ouvre la page à l'emplacement donné (en pixels de la fenêtre) ; une éventuelle vue précédente est fermée.
#[tauri::command]
pub async fn live_open(app: AppHandle, url: String, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    let parsed = Url::parse(&url).map_err(|_| "invalid".to_string())?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return Err("invalid".into());
    }
    close_all(&app);
    let window = app.get_window("main").ok_or_else(|| "no window".to_string())?;
    let label = format!("{PREFIX}{}", COUNTER.fetch_add(1, Ordering::SeqCst));
    let blocker = crate::links::setting(&app, "adblock").as_deref() != Some("0");
    // Avec le bloqueur, la vue démarre vide : les règles sont installées avant le chargement de la page
    let start = if blocker { Url::parse("about:blank").map_err(|e| e.to_string())? } else { parsed.clone() };
    let builder = WebviewBuilder::new(label, WebviewUrl::External(start));
    // Site connecté : la page s'ouvre avec la session du site (son espace de cookies, voir `sites.rs`)
    let builder = match crate::sites::store_for(&app, parsed.as_str()) {
        Some(store) => builder.profile_identifier(store),
        None => builder,
    };
    let webview = window
        .add_child(
            builder,
            LogicalPosition::new(x, y),
            LogicalSize::new(w.max(1.0), h.max(1.0)),
        )
        .map_err(|e| e.to_string())?;
    if blocker {
        load_with_blocker(&webview, parsed)?;
    }
    Ok(())
}

#[cfg(target_os = "macos")]
fn load_with_blocker(webview: &tauri::Webview, url: Url) -> Result<(), String> {
    let json = crate::adblock::rules_json();
    let address = url.to_string();
    webview
        .with_webview(move |platform| unsafe {
            let Some(mtm) = MainThreadMarker::new() else { return };
            let Some(view) = Retained::retain(platform.inner() as *mut WKWebView) else { return };
            let Some(store) = WKContentRuleListStore::defaultStore(mtm) else { return };
            let handler = RcBlock::new(move |list: *mut WKContentRuleList, _error: *mut NSError| {
                if !list.is_null() {
                    view.configuration().userContentController().addContentRuleList(&*list);
                }
                // Que les règles aient pu être installées ou non, la page se charge
                if let Some(target) = NSURL::URLWithString(&NSString::from_str(&address)) {
                    view.loadRequest(&NSURLRequest::requestWithURL(&target));
                }
            });
            store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
                Some(&NSString::from_str("cairn-adblock")),
                Some(&NSString::from_str(&json)),
                Some(&handler),
            );
        })
        .map_err(|e| e.to_string())
}

#[cfg(not(target_os = "macos"))]
fn load_with_blocker(webview: &tauri::Webview, url: Url) -> Result<(), String> {
    webview.navigate(url).map_err(|e| e.to_string())
}

/// Replace la vue quand la zone de lecture change de taille ou de position.
#[tauri::command]
pub async fn live_bounds(app: AppHandle, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    for (label, webview) in app.webviews() {
        if label.starts_with(PREFIX) {
            webview.set_position(LogicalPosition::new(x, y)).map_err(|e| e.to_string())?;
            webview.set_size(LogicalSize::new(w.max(1.0), h.max(1.0))).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Masque ou réaffiche la vue : une vue web native passe toujours devant l'interface, elle est donc masquée
/// tant qu'une fenêtre de dialogue est ouverte.
#[tauri::command]
pub async fn live_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    for (label, webview) in app.webviews() {
        if label.starts_with(PREFIX) {
            let result = if visible { webview.show() } else { webview.hide() };
            result.map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// Ferme la vue (on quitte la lecture).
#[tauri::command]
pub async fn live_close(app: AppHandle) -> Result<(), String> {
    close_all(&app);
    Ok(())
}
