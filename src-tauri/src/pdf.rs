//! Export d'un article archivé en PDF, sans fenêtre d'impression : une fenêtre cachée affiche l'article,
//! puis le moteur d'impression de WebKit l'enregistre directement dans le fichier choisi (A4, avec marges).

use crate::links::{evaluate, pause, recv_string, Db};
use objc2::rc::Retained;
use objc2_app_kit::{NSPrintInfo, NSPrintJobSavingURL, NSPrintSaveJob};
use objc2_foundation::{NSCopying, NSPoint, NSRect, NSSize, NSString, NSURL};
use objc2_web_kit::WKWebView;
use rusqlite::params;
use std::time::{Duration, Instant};
use tauri::{AppHandle, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Format A4 en points, marges d'environ 2 cm
const PAGE_W: f64 = 595.0;
const PAGE_H: f64 = 842.0;
const MARGIN: f64 = 57.0;

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// Page à imprimer : titre, source, auteur, puis l'article (HTML déjà nettoyé à l'archivage)
fn page_html(title: &str, url: &str, byline: Option<&str>, content: &str) -> String {
    let meta = match byline {
        Some(b) if !b.trim().is_empty() => format!("{} · {}", escape(url), escape(b)),
        _ => escape(url),
    };
    format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><style>\
         body {{ margin: 0; font: 11pt/1.55 -apple-system, 'Helvetica Neue', Helvetica, Arial, sans-serif; color: #111; background: #fff; }}\
         h1 {{ margin: 0 0 6pt; font-size: 20pt; line-height: 1.2; }}\
         h2, h3, h4 {{ line-height: 1.25; page-break-after: avoid; }}\
         .meta {{ margin: 0 0 18pt; padding-bottom: 10pt; font-size: 9pt; color: #666; border-bottom: 1px solid #ddd; word-break: break-all; }}\
         img {{ max-width: 100%; height: auto; page-break-inside: avoid; }}\
         pre {{ padding: 8pt; font-size: 9pt; white-space: pre-wrap; background: #f4f4f4; border-radius: 4pt; }}\
         blockquote {{ margin: 0; padding-left: 12pt; color: #444; border-left: 3pt solid #ccc; }}\
         a {{ color: #0a58ca; text-decoration: none; }}\
         table {{ border-collapse: collapse; }} td, th {{ padding: 3pt 6pt; border: 1px solid #ccc; }}\
         mark {{ padding: 0 1pt; color: inherit; background: #fde68a; border-radius: 2pt; }}\
         mark.hl-3 {{ background: #bbf7d0; }} mark.hl-5 {{ background: #bfdbfe; }} mark.hl-8 {{ background: #fbcfe8; }}\
         .hl-section {{ margin-top: 24pt; padding-top: 10pt; border-top: 1px solid #ddd; page-break-before: auto; }}\
         .hl-section blockquote {{ margin: 0 0 4pt; }} .hl-section p {{ margin: 0 0 12pt; }}\
         </style></head><body><h1>{}</h1><p class=\"meta\">{}</p><div>{}</div></body></html>",
        escape(title),
        meta,
        content
    )
}

/// Lance l'impression « enregistrer dans un fichier » de la page affichée par la fenêtre
fn print_to_file(window: &WebviewWindow, path: &str) -> Result<(), String> {
    let path = path.to_string();
    window
        .with_webview(move |platform| unsafe {
            let view: &WKWebView = &*(platform.inner() as *const WKWebView);
            let info: Retained<NSPrintInfo> = NSPrintInfo::sharedPrintInfo().copy();
            info.setJobDisposition(NSPrintSaveJob);
            info.setPaperSize(NSSize::new(PAGE_W, PAGE_H));
            info.setTopMargin(MARGIN);
            info.setBottomMargin(MARGIN);
            info.setLeftMargin(MARGIN);
            info.setRightMargin(MARGIN);
            let file = NSURL::fileURLWithPath(&NSString::from_str(&path));
            info.dictionary().setObject_forKey(&*file, objc2::runtime::ProtocolObject::from_ref(NSPrintJobSavingURL));
            let op = view.printOperationWithPrintInfo(&info);
            op.setShowsPrintPanel(false);
            op.setShowsProgressPanel(false);
            if let Some(content) = op.view() {
                content.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(PAGE_W - 2.0 * MARGIN, PAGE_H - 2.0 * MARGIN)));
            }
            if let Some(ns_window) = view.window() {
                op.runOperationModalForWindow_delegate_didRunSelector_contextInfo(&ns_window, None, None, std::ptr::null_mut());
            }
        })
        .map_err(|e| e.to_string())
}

/// Attend que le fichier existe et que sa taille ne bouge plus
async fn wait_for_file(path: &str) -> Result<(), String> {
    let start = Instant::now();
    let mut last = 0u64;
    while start.elapsed() < Duration::from_secs(45) {
        pause(600).await;
        let size = std::fs::metadata(path).map(|m| m.len()).unwrap_or(0);
        if size > 0 && size == last {
            return Ok(());
        }
        last = size;
    }
    Err("pdf".to_string())
}

async fn render(window: &WebviewWindow, html: &str, path: &str) -> Result<(), String> {
    pause(500).await;
    let page = serde_json::to_string(html).map_err(|e| e.to_string())?;
    recv_string(evaluate(window, &format!("document.open(); document.write({page}); document.close(); 'ok'"))?).await?;
    // On attend les images de l'article (20 s au plus)
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(20) {
        let rx = evaluate(window, "String(document.readyState === 'complete' && Array.from(document.images).every(i => i.complete))")?;
        if recv_string(rx).await.as_deref() == Ok("true") {
            break;
        }
        pause(300).await;
    }
    pause(300).await;
    print_to_file(window, path)?;
    wait_for_file(path).await
}

#[tauri::command]
pub async fn export_pdf(
    app: AppHandle,
    db: State<'_, Db>,
    id: i64,
    title: String,
    url: String,
    path: String,
    // Article déjà mis en forme par l'interface (passages surlignés), sinon celui de l'archive
    content: Option<String>,
) -> Result<(), String> {
    if !path.to_lowercase().ends_with(".pdf") {
        return Err("invalid".into());
    }
    let (byline, stored): (Option<String>, String) = {
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        conn.query_row("SELECT byline, content FROM archives WHERE link_id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?)))
            .map_err(|_| "none".to_string())?
    };
    let content = content.unwrap_or(stored);
    let html = page_html(&title, &url, byline.as_deref(), &content);
    let _ = std::fs::remove_file(&path);
    let blank = Url::parse("about:blank").map_err(|e| e.to_string())?;
    // Fenêtre sans bordure placée hors de l'écran : WebKit n'imprime que ce qui est dans une fenêtre affichée
    let window = WebviewWindowBuilder::new(&app, format!("pdf-{id}"), WebviewUrl::External(blank))
        .visible(true)
        .decorations(false)
        .focused(false)
        .skip_taskbar(true)
        .incognito(true)
        .position(-30000.0, -30000.0)
        .inner_size(PAGE_W - 2.0 * MARGIN, PAGE_H - 2.0 * MARGIN)
        .build()
        .map_err(|e| e.to_string())?;
    let result = render(&window, &html, &path).await;
    let _ = window.destroy();
    if result.is_err() {
        let _ = std::fs::remove_file(&path);
    }
    result
}
