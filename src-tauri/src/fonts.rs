//! Polices installées sur le Mac, pour les réglages (même méthode que Nuvora).
//!
//! La page web ne peut pas lister les polices du système : on lit le nom de famille dans les fichiers des
//! dossiers de polices de macOS. Seule la table `name` est lue (quelques kilo-octets), pas le fichier entier :
//! certaines polices pèsent plus de 100 Mo.

use std::collections::BTreeSet;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

/// Dossiers de polices de macOS : système, tous les utilisateurs, l'utilisateur
pub fn font_dirs(home: &Path) -> Vec<PathBuf> {
    vec![
        PathBuf::from("/System/Library/Fonts"),
        PathBuf::from("/System/Library/Fonts/Supplemental"),
        PathBuf::from("/Library/Fonts"),
        home.join("Library/Fonts"),
    ]
}

/// Familles des polices trouvées dans ces dossiers (et leurs sous-dossiers), sans doublon, triées sans tenir compte de la casse. Les familles cachées de macOS (nom commençant par « . ») sont écartées.
pub fn families(dirs: &[PathBuf]) -> Vec<String> {
    let mut found = BTreeSet::new();
    let mut pending: Vec<PathBuf> = dirs.to_vec();
    let mut seen = BTreeSet::new();
    while let Some(dir) = pending.pop() {
        if !seen.insert(dir.clone()) {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            if path.is_dir() {
                pending.push(path);
                continue;
            }
            let ext = path.extension().and_then(|e| e.to_str()).map(str::to_lowercase).unwrap_or_default();
            if matches!(ext.as_str(), "ttf" | "otf" | "ttc" | "otc") {
                if let Ok(names) = file_families(&path) {
                    found.extend(names.into_iter().filter(|n| !n.is_empty() && !n.starts_with('.')));
                }
            }
        }
    }
    let mut list: Vec<String> = found.into_iter().collect();
    list.sort_by_key(|f| f.to_lowercase());
    list
}

/// Familles d'un fichier de police (plusieurs pour une collection `.ttc`)
fn file_families(path: &Path) -> std::io::Result<Vec<String>> {
    let mut file = File::open(path)?;
    let tag = read_bytes(&mut file, 0, 4)?;
    let offsets = if tag == b"ttcf" {
        let header = read_bytes(&mut file, 8, 4)?;
        let count = u32::from_be_bytes([header[0], header[1], header[2], header[3]]).min(256);
        let table = read_bytes(&mut file, 12, count as usize * 4)?;
        table.chunks(4).map(|c| u32::from_be_bytes([c[0], c[1], c[2], c[3]]) as u64).collect()
    } else {
        vec![0]
    };
    let mut names = Vec::new();
    for offset in offsets {
        if let Some(name) = font_family(&mut file, offset)? {
            if !names.contains(&name) {
                names.push(name);
            }
        }
    }
    Ok(names)
}

fn read_bytes(file: &mut File, at: u64, len: usize) -> std::io::Result<Vec<u8>> {
    file.seek(SeekFrom::Start(at))?;
    let mut buffer = vec![0; len];
    file.read_exact(&mut buffer)?;
    Ok(buffer)
}

fn be16(b: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(at)?, *b.get(at + 1)?]))
}

fn be32(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_be_bytes([*b.get(at)?, *b.get(at + 1)?, *b.get(at + 2)?, *b.get(at + 3)?]))
}

/// Famille d'une police : nom typographique (n° 16), sinon nom de famille (n° 1), en anglais de préférence
fn font_family(file: &mut File, offset: u64) -> std::io::Result<Option<String>> {
    let header = read_bytes(file, offset, 12)?;
    let tables = be16(&header, 4).unwrap_or(0) as usize;
    let directory = read_bytes(file, offset + 12, tables * 16)?;
    let Some(record) = directory.chunks(16).find(|r| &r[..4] == b"name") else { return Ok(None) };
    let (Some(start), Some(length)) = (be32(record, 8), be32(record, 12)) else { return Ok(None) };
    // Une table `name` dépasse rarement quelques dizaines de kilo-octets
    let table = read_bytes(file, start as u64, (length as usize).min(1 << 20))?;
    Ok(parse_name_table(&table))
}

/// Lit le nom de famille dans une table `name` (formats 0 et 1)
fn parse_name_table(table: &[u8]) -> Option<String> {
    let count = be16(table, 2)? as usize;
    let strings = be16(table, 4)? as usize;
    // (rang de préférence, nom) : n° 16 avant n° 1, Windows anglais avant Mac
    let mut best: Option<(u8, String)> = None;
    for i in 0..count {
        let r = 6 + i * 12;
        let (platform, encoding, language, name_id) = (be16(table, r)?, be16(table, r + 2)?, be16(table, r + 4)?, be16(table, r + 6)?);
        let (length, offset) = (be16(table, r + 8)? as usize, be16(table, r + 10)? as usize);
        if name_id != 1 && name_id != 16 {
            continue;
        }
        let Some(bytes) = table.get(strings + offset..strings + offset + length) else { continue };
        let (text, platform_rank) = match (platform, encoding) {
            // Unicode, ou Windows Unicode : UTF-16 gros-boutiste
            (0, _) | (3, 1) | (3, 10) => {
                let units: Vec<u16> = bytes.chunks(2).filter(|c| c.len() == 2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
                let english = platform == 0 || language == 0x0409;
                (String::from_utf16_lossy(&units), if english { 0 } else { 2 })
            }
            // Macintosh Roman, en anglais : les caractères ASCII suffisent pour les noms de familles
            (1, 0) if language == 0 => (bytes.iter().map(|&b| if b.is_ascii() { b as char } else { '?' }).collect(), 1),
            _ => continue,
        };
        let rank = if name_id == 16 { 0 } else { 4 } + platform_rank;
        let text = text.trim().to_string();
        if !text.is_empty() && !matches!(&best, Some((r, _)) if *r <= rank) {
            best = Some((rank, text));
        }
    }
    best.map(|(_, name)| name)
}
