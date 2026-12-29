//! Santé des liens : liens morts (vérification avec curl) et doublons.
//!
//! Un lien n'est déclaré mort qu'après deux échecs espacés d'au moins `RETRY_AFTER` :
//! un site lent ou en panne un jour donné n'est pas signalé.

use crate::files::USER_AGENT;
use crate::links::{flag_busy, normalize, reindex, row_to_link, setting, Busy, Db, Link, SELECT};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager, State};

/// Délai minimal entre deux échecs pour déclarer un lien mort
const RETRY_AFTER: i64 = 2 * 86_400;
/// Fréquence de la vérification automatique
const AUTO_EVERY: i64 = 7 * 86_400;
/// Vérifications menées en parallèle
const WORKERS: usize = 8;

static RUNNING: AtomicBool = AtomicBool::new(false);

fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}

enum Outcome {
    /// La page répond (adresse finale après redirections)
    Alive(Option<String>),
    /// Échec qui compte : page introuvable, site inexistant ou injoignable
    Fail(&'static str),
    /// Réponse qui ne permet pas de conclure (accès refusé, erreur du serveur…) : rien ne change
    Unknown,
}

fn probe(url: &str) -> Outcome {
    let output = Command::new("curl")
        .args(["-sS", "-L", "-o", "/dev/null", "--max-time", "25", "--connect-timeout", "10", "--max-filesize", "20000000"])
        .args(["-A", USER_AGENT, "-w", "%{http_code} %{url_effective}", url])
        .output();
    let Ok(output) = output else { return Outcome::Unknown };
    let out = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let mut parts = out.splitn(2, ' ');
    let code: u16 = parts.next().and_then(|c| c.parse().ok()).unwrap_or(0);
    let final_url = parts.next().map(str::to_string).filter(|u| u.starts_with("http"));
    match output.status.code() {
        Some(0) => match code {
            404 => Outcome::Fail("http_404"),
            410 => Outcome::Fail("http_410"),
            200..=399 => Outcome::Alive(final_url),
            _ => Outcome::Unknown,
        },
        // Fichier trop volumineux pour être vérifié jusqu'au bout : il existe bien
        Some(63) => Outcome::Alive(final_url),
        Some(6) => Outcome::Fail("dns"),
        Some(7) => Outcome::Fail("refused"),
        Some(28) => Outcome::Fail("timeout"),
        _ => Outcome::Unknown,
    }
}

/// Enregistre le résultat d'une vérification. Renvoie `true` si le lien vient d'être déclaré mort.
fn record(conn: &Connection, id: i64, outcome: &Outcome, at: i64) -> bool {
    match outcome {
        Outcome::Alive(final_url) => {
            let _ = conn.execute(
                "UPDATE links SET fail_since = NULL, fail_reason = NULL, dead_reason = NULL,
                     final_url = COALESCE(?1, final_url), checked_at = ?2 WHERE id = ?3",
                params![final_url, at, id],
            );
            false
        }
        Outcome::Fail(reason) => {
            let (since, dead): (Option<i64>, Option<String>) = conn
                .query_row("SELECT fail_since, dead_reason FROM links WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap_or((None, None));
            match since {
                None => {
                    let _ = conn.execute(
                        "UPDATE links SET fail_since = ?1, fail_reason = ?2, checked_at = ?1 WHERE id = ?3",
                        params![at, reason, id],
                    );
                    false
                }
                Some(since) if at - since >= RETRY_AFTER => {
                    let _ = conn.execute(
                        "UPDATE links SET fail_reason = ?1, dead_reason = ?1, checked_at = ?2 WHERE id = ?3",
                        params![reason, at, id],
                    );
                    dead.is_none()
                }
                Some(_) => {
                    let _ = conn.execute("UPDATE links SET fail_reason = ?1, checked_at = ?2 WHERE id = ?3", params![reason, at, id]);
                    false
                }
            }
        }
        Outcome::Unknown => {
            let _ = conn.execute("UPDATE links SET checked_at = ?1 WHERE id = ?2", params![at, id]);
            false
        }
    }
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct CheckReport {
    checked: usize,
    dead: i64,
    new_dead: usize,
}

#[derive(Serialize, Clone)]
struct Progress {
    done: usize,
    total: usize,
}

/// Remet l'indicateur « vérification en cours » à zéro, même en cas d'erreur
struct Running;
impl Drop for Running {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

fn run_check(app: &AppHandle) -> Result<CheckReport, String> {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return Err("running".into());
    }
    let _running = Running;
    let items: Vec<(i64, String)> = {
        let db = app.state::<Db>();
        let conn = db.0.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT id, url FROM links WHERE deleted_at IS NULL AND url NOT LIKE 'file:%' ORDER BY id")
            .map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).map_err(|e| e.to_string())?;
        rows.flatten().collect()
    };
    let total = items.len();
    let queue = Mutex::new(VecDeque::from(items));
    let results: Mutex<Vec<(i64, Outcome)>> = Mutex::new(Vec::with_capacity(total));
    let done = AtomicUsize::new(0);
    let _ = app.emit("check-progress", Progress { done: 0, total });
    std::thread::scope(|scope| {
        for _ in 0..WORKERS.min(total.max(1)) {
            scope.spawn(|| loop {
                let next = queue.lock().ok().and_then(|mut q| q.pop_front());
                let Some((id, url)) = next else { break };
                let outcome = probe(&url);
                if let Ok(mut r) = results.lock() {
                    r.push((id, outcome));
                }
                let n = done.fetch_add(1, Ordering::SeqCst) + 1;
                let _ = app.emit("check-progress", Progress { done: n, total });
            });
        }
    });
    let results = results.into_inner().map_err(|e| e.to_string())?;
    // Presque tout échoue : c'est la connexion du Mac qui est coupée, pas les sites
    let fails = results.iter().filter(|(_, o)| matches!(o, Outcome::Fail(_))).count();
    if total >= 5 && fails * 2 > total {
        return Err("offline".into());
    }
    let at = now();
    let db = app.state::<Db>();
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    let new_dead = results.iter().filter(|(id, o)| record(&conn, *id, o, at)).count();
    let _ = conn.execute(
        "INSERT INTO settings (key, value) VALUES ('link_check_last', ?1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![at.to_string()],
    );
    let dead: i64 = conn
        .query_row("SELECT COUNT(*) FROM links WHERE deleted_at IS NULL AND dead_reason IS NOT NULL", [], |r| r.get(0))
        .unwrap_or(0);
    drop(conn);
    eprintln!("[cairn] vérification des liens : {total} vérifiés, {dead} morts ({new_dead} nouveaux)");
    let _ = app.emit("links-changed", ());
    Ok(CheckReport { checked: total, dead, new_dead })
}

#[tauri::command]
pub async fn check_links(app: AppHandle) -> Result<CheckReport, String> {
    tauri::async_runtime::spawn_blocking(move || run_check(&app)).await.map_err(|e| e.to_string())?
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckInfo {
    running: bool,
    /// Date de la dernière vérification complète (secondes), si elle a eu lieu
    last: Option<i64>,
    /// Nombre de liens morts
    dead: i64,
}

#[tauri::command]
pub fn check_info(app: AppHandle, db: State<Db>) -> CheckInfo {
    let dead = db
        .0
        .lock()
        .ok()
        .and_then(|c| c.query_row("SELECT COUNT(*) FROM links WHERE deleted_at IS NULL AND dead_reason IS NOT NULL", [], |r| r.get(0)).ok())
        .unwrap_or(0);
    CheckInfo { running: RUNNING.load(Ordering::SeqCst), last: setting(&app, "link_check_last").and_then(|v| v.parse().ok()), dead }
}

/// Vérification automatique : une fois par semaine si le réglage « link_check_auto » est activé (par défaut)
pub fn start_auto(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(120));
        loop {
            let enabled = setting(&app, "link_check_auto").as_deref() != Some("0");
            let last: i64 = setting(&app, "link_check_last").and_then(|v| v.parse().ok()).unwrap_or(0);
            if enabled && now() - last >= AUTO_EVERY {
                if let Err(e) = run_check(&app) {
                    eprintln!("[cairn] vérification automatique des liens : {e}");
                }
            }
            std::thread::sleep(Duration::from_secs(6 * 3600));
        }
    });
}

// ---------- Doublons ----------

/// Clé d'adresse : sans version mobile (m.), sans AMP. `normalize` a déjà retiré l'ancre, sauf si elle désigne une page (`#/page`).
fn url_key(norm: &str) -> String {
    let (s, route) = match norm.find('#') {
        Some(i) => norm.split_at(i),
        None => (norm, ""),
    };
    let cut = s.find(['/', '?']).unwrap_or(s.len());
    let (host, rest) = s.split_at(cut);
    let host = ["m.", "mobile.", "amp."].iter().find_map(|p| host.strip_prefix(p)).unwrap_or(host);
    let (path, query) = match rest.find('?') {
        Some(i) => (&rest[..i], &rest[i + 1..]),
        None => (rest, ""),
    };
    let path = path.trim_end_matches('/');
    let path = path.strip_suffix("/amp").unwrap_or(path);
    let query: Vec<&str> = query.split('&').filter(|p| !p.is_empty() && *p != "amp" && !p.starts_with("amp=")).collect();
    if query.is_empty() { format!("{host}{path}{route}") } else { format!("{host}{path}?{}{route}", query.join("&")) }
}

fn find(parent: &mut HashMap<i64, i64>, x: i64) -> i64 {
    let p = *parent.get(&x).unwrap_or(&x);
    if p == x {
        return x;
    }
    let root = find(parent, p);
    parent.insert(x, root);
    root
}

#[derive(Serialize)]
pub struct DupGroup {
    /// Numéros des liens, triés : sert à « ce ne sont pas des doublons »
    key: String,
    links: Vec<Link>,
}

fn duplicate_groups(conn: &Connection, busy: &Busy) -> Result<Vec<DupGroup>, String> {
    let mut stmt = conn
        .prepare("SELECT id, norm_url, final_url, page_title FROM links WHERE deleted_at IS NULL AND url NOT LIKE 'file:%'")
        .map_err(|e| e.to_string())?;
    let rows: Vec<(i64, String, Option<String>, Option<String>)> = stmt
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)))
        .map_err(|e| e.to_string())?
        .flatten()
        .collect();
    // Chaque lien donne plusieurs clés ; deux liens qui partagent une clé sont dans le même groupe
    let mut owner: HashMap<String, i64> = HashMap::new();
    let mut parent: HashMap<i64, i64> = HashMap::new();
    for (id, norm, final_url, title) in &rows {
        let site_key = url_key(norm);
        let host = site_key.split(['/', '?']).next().unwrap_or("").to_string();
        let mut keys = vec![format!("u:{site_key}")];
        // Page désignée par ce qui suit `#` : le serveur ne la voit pas, l'adresse finale et le titre sont ceux de tout le site
        if !norm.contains('#') {
            if let Some(Ok((_, fnorm, _))) = final_url.as_deref().map(normalize) {
                keys.push(format!("u:{}", url_key(&fnorm)));
            }
            if let Some(t) = title.as_deref().map(|t| t.trim().to_lowercase()).filter(|t| t.chars().count() >= 12) {
                keys.push(format!("t:{host}|{t}"));
            }
        }
        for k in keys {
            match owner.get(&k) {
                Some(&other) => {
                    let (a, b) = (find(&mut parent, *id), find(&mut parent, other));
                    if a != b {
                        parent.insert(a, b);
                    }
                }
                None => {
                    owner.insert(k, *id);
                }
            }
        }
    }
    let mut groups: HashMap<i64, Vec<i64>> = HashMap::new();
    for (id, ..) in &rows {
        let root = find(&mut parent, *id);
        groups.entry(root).or_default().push(*id);
    }
    let mut out = Vec::new();
    for mut ids in groups.into_values().filter(|g| g.len() > 1) {
        ids.sort();
        let key = ids.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
        let ignored = conn.query_row("SELECT 1 FROM dup_ignores WHERE group_key = ?1", params![key], |_| Ok(())).optional().ok().flatten().is_some();
        if ignored {
            continue;
        }
        let mut links: Vec<Link> = ids
            .iter()
            .filter_map(|id| conn.query_row(&format!("{SELECT} WHERE id = ?1"), params![id], row_to_link).ok())
            .collect();
        flag_busy(&mut links, busy);
        out.push(DupGroup { key, links });
    }
    out.sort_by(|a, b| a.key.cmp(&b.key));
    Ok(out)
}

#[tauri::command]
pub fn find_duplicates(db: State<Db>, busy: State<Busy>) -> Result<Vec<DupGroup>, String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    duplicate_groups(&conn, &busy)
}

/// Garde un lien et met les autres à la corbeille. Les tags des autres sont ajoutés au lien gardé ;
/// leur note et leur dossier ne sont repris que si le lien gardé n'en a pas.
#[tauri::command]
pub fn keep_duplicate(app: AppHandle, db: State<Db>, keep: i64, others: Vec<i64>) -> Result<(), String> {
    let mut conn = db.0.lock().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let at = now();
    for other in others.iter().filter(|o| **o != keep) {
        tx.execute("INSERT OR IGNORE INTO link_tags (link_id, tag_id) SELECT ?1, tag_id FROM link_tags WHERE link_id = ?2", params![keep, other])
            .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE links SET note = (SELECT note FROM links WHERE id = ?2) WHERE id = ?1 AND (note IS NULL OR note = '')",
            params![keep, other],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "UPDATE links SET folder_id = (SELECT folder_id FROM links WHERE id = ?2), inbox = 0
             WHERE id = ?1 AND folder_id IS NULL AND (SELECT folder_id FROM links WHERE id = ?2) IS NOT NULL",
            params![keep, other],
        )
        .map_err(|e| e.to_string())?;
        tx.execute("UPDATE links SET deleted_at = ?1 WHERE id = ?2", params![at, other]).map_err(|e| e.to_string())?;
    }
    reindex(&tx, keep);
    tx.commit().map_err(|e| e.to_string())?;
    drop(conn);
    let _ = app.emit("links-changed", ());
    Ok(())
}

/// « Ce ne sont pas des doublons » : le groupe n'est plus proposé (tant qu'il ne change pas)
#[tauri::command]
pub fn ignore_duplicates(app: AppHandle, db: State<Db>, key: String) -> Result<(), String> {
    let conn = db.0.lock().map_err(|e| e.to_string())?;
    conn.execute("INSERT OR IGNORE INTO dup_ignores (group_key) VALUES (?1)", params![key]).map_err(|e| e.to_string())?;
    drop(conn);
    let _ = app.emit("links-changed", ());
    Ok(())
}
