//! Menu de macOS, dans la langue de l'interface (même modèle que Navloom, Flux et Nuvora).
//!
//! Construit de zéro : « À propos de Cairn » ouvre la fenêtre de l'interface au lieu du panneau standard,
//! « Réglages… » (⌘,) ouvre les Réglages. « Tout sélectionner » (⌘A) est un élément à nous : macOS ne
//! laisserait pas passer ⌘A jusqu'à la page, qui décide elle-même quoi sélectionner (événement `select-all`).
//! Les autres éléments propres à Cairn envoient leur identifiant à la page (événement `menu`).
//! La page appelle `set_menu_language` au lancement et à chaque changement de langue.

use tauri::menu::{Menu, MenuBuilder, MenuItem, SubmenuBuilder};
use tauri::{AppHandle, Emitter, Runtime};

/// Identifiant, raccourci, libellés français et anglais
const ITEMS: &[(&str, Option<&str>, &str, &str)] = &[
    ("about", None, "À propos de Cairn", "About Cairn"),
    ("check-updates", None, "Rechercher les mises à jour…", "Check for Updates…"),
    ("settings", Some("CmdOrCtrl+,"), "Réglages…", "Settings…"),
    ("select-all", Some("CmdOrCtrl+A"), "Tout sélectionner", "Select All"),
];

struct Labels {
    services: &'static str,
    hide: &'static str,
    hide_others: &'static str,
    show_all: &'static str,
    quit: &'static str,
    edit: &'static str,
    undo: &'static str,
    redo: &'static str,
    cut: &'static str,
    copy: &'static str,
    paste: &'static str,
    view: &'static str,
    fullscreen: &'static str,
    window: &'static str,
    minimize: &'static str,
    zoom: &'static str,
    close: &'static str,
}

fn labels(french: bool) -> Labels {
    if french {
        Labels {
            services: "Services",
            hide: "Masquer Cairn",
            hide_others: "Masquer les autres",
            show_all: "Tout afficher",
            quit: "Quitter Cairn",
            edit: "Édition",
            undo: "Annuler",
            redo: "Rétablir",
            cut: "Couper",
            copy: "Copier",
            paste: "Coller",
            view: "Présentation",
            fullscreen: "Passer en mode plein écran",
            window: "Fenêtre",
            minimize: "Placer dans le Dock",
            zoom: "Zoom",
            close: "Fermer la fenêtre",
        }
    } else {
        Labels {
            services: "Services",
            hide: "Hide Cairn",
            hide_others: "Hide Others",
            show_all: "Show All",
            quit: "Quit Cairn",
            edit: "Edit",
            undo: "Undo",
            redo: "Redo",
            cut: "Cut",
            copy: "Copy",
            paste: "Paste",
            view: "View",
            fullscreen: "Enter Full Screen",
            window: "Window",
            minimize: "Minimize",
            zoom: "Zoom",
            close: "Close Window",
        }
    }
}

fn build<R: Runtime>(app: &AppHandle<R>, french: bool) -> tauri::Result<Menu<R>> {
    let l = labels(french);
    let item = |id: &str| -> tauri::Result<MenuItem<R>> {
        let (_, accelerator, fr, en) = ITEMS.iter().find(|(i, ..)| *i == id).expect("élément de menu inconnu");
        MenuItem::with_id(app, id, if french { fr } else { en }, true, *accelerator)
    };

    let app_menu = SubmenuBuilder::new(app, "Cairn")
        .item(&item("about")?)
        .item(&item("check-updates")?)
        .separator()
        .item(&item("settings")?)
        .separator()
        .services_with_text(l.services)
        .separator()
        .hide_with_text(l.hide)
        .hide_others_with_text(l.hide_others)
        .show_all_with_text(l.show_all)
        .separator()
        .quit_with_text(l.quit)
        .build()?;
    let edit = SubmenuBuilder::new(app, l.edit)
        .undo_with_text(l.undo)
        .redo_with_text(l.redo)
        .separator()
        .cut_with_text(l.cut)
        .copy_with_text(l.copy)
        .paste_with_text(l.paste)
        .item(&item("select-all")?)
        .build()?;
    let view = SubmenuBuilder::new(app, l.view).fullscreen_with_text(l.fullscreen).build()?;
    let window = SubmenuBuilder::new(app, l.window)
        .minimize_with_text(l.minimize)
        .maximize_with_text(l.zoom)
        .separator()
        .close_window_with_text(l.close)
        .build()?;
    MenuBuilder::new(app).items(&[&app_menu, &edit, &view, &window]).build()
}

/// Pose le menu (au lancement, puis à chaque changement de langue). Un échec laisse le menu précédent.
pub fn install<R: Runtime>(app: &AppHandle<R>, language: &str) {
    match build(app, language.starts_with("fr")) {
        Ok(menu) => {
            if let Err(e) = app.set_menu(menu) {
                eprintln!("[cairn] menu : {e}");
            }
        }
        Err(e) => eprintln!("[cairn] menu : {e}"),
    }
}

/// Un élément propre à Cairn : son identifiant part à la page
pub fn on_event<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if id == "select-all" {
        let _ = app.emit("select-all", ());
    } else if ITEMS.iter().any(|(i, ..)| *i == id) {
        let _ = app.emit("menu", id);
    }
}

/// Langue de l'interface (« fr » ou « en ») : le menu et les notifications suivent
#[tauri::command]
pub fn set_menu_language(app: AppHandle, language: String) {
    crate::capture::set_ui_language(&language);
    install(&app, &language);
}
