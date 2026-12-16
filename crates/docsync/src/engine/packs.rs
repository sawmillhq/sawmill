//! Combining a folder remote's packs, so they don't grow by one with every
//! publish (sync-design.md, "Combining packs").

use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Value, json};

use super::SyncEngine;
use crate::{Error, Result};

/// Where the notes of combined packs are, in a folder remote.
const NOTES: &str = "docsync/combined";

/// A combined pack whose replaced packs haven't been deleted yet.
#[derive(Debug)]
struct Note {
    path: PathBuf,
    pack: String,
    replaces: Vec<String>,
    device: String,
    at: i64,
}

impl SyncEngine {
    /// Delete the packs a combined pack replaced once that's safe, and
    /// combine the smallest packs once there are more than
    /// [`SyncConfig::pack_limit`](super::SyncConfig::pack_limit). Fails
    /// with [`Error::Network`] when the folder can't be read or written,
    /// which a later sync tries again.
    pub(super) fn tidy_folder_packs(&self, folder: &Path, device_id: &str, others: bool) -> Result<()> {
        let notes = read_notes(folder);
        let now = self.clock.now();
        let grace = i64::try_from(self.config.pack_grace.as_secs()).unwrap_or(i64::MAX);
        let mut waiting = Vec::new();
        for note in notes {
            let due = now.saturating_sub(note.at) >= grace;
            let written_here = note.device == device_id;
            let held = if due && (!written_here || !others) {
                self.git
                    .folder_packs_held(&self.root, folder, &note.pack, &note.replaces)?
            } else {
                None
            };
            match held {
                // One it doesn't hold, or that hasn't arrived here, stays:
                // a pack like any other.
                Some(held) => delete_replaced(folder, &held, &note.path)?,
                None => waiting.push(note),
            }
        }
        if waiting.iter().any(|note| note.device == device_id) {
            return Ok(());
        }
        let noted: BTreeSet<&str> = waiting
            .iter()
            .flat_map(|note| note.replaces.iter().chain([&note.pack]))
            .map(String::as_str)
            .collect();
        let packs: Vec<(String, u64)> = list_packs(folder)?
            .into_iter()
            .filter(|(name, _)| !noted.contains(name.as_str()))
            .collect();
        let chosen = to_combine(packs, self.config.pack_limit);
        if chosen.is_empty() {
            return Ok(());
        }
        if let Some(combined) = self.git.combine_folder_packs(&self.root, folder, &chosen)? {
            write_note(folder, device_id, &combined.name, &combined.replaces, now)?;
        }
        Ok(())
    }
}

/// Which packs to combine, by name, out of `packs` (name, size): none
/// while there are at most `limit`, then the smallest, as git's
/// `repack --geometric=2` picks them: until each pack left is at least
/// twice the size of all the smaller ones together.
fn to_combine(mut packs: Vec<(String, u64)>, limit: usize) -> Vec<String> {
    if packs.len() <= limit {
        return Vec::new();
    }
    packs.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    // The packs from `split` on already grow by at least twice each step.
    let split = (1..packs.len())
        .rev()
        .find(|&i| packs[i].1 < 2 * packs[i - 1].1)
        .map_or(0, |i| i + 1);
    let mut split = split;
    let mut total: u64 = packs[..split].iter().map(|(_, size)| size).sum();
    while split < packs.len() && packs[split].1 < 2 * total {
        total += packs[split].1;
        split += 1;
    }
    if split < 2 {
        return Vec::new();
    }
    packs.truncate(split);
    packs.into_iter().map(|(name, _)| name).collect()
}

/// The folder remote's packs that have both their `.pack` and `.idx`, by
/// name (`pack-<hash>`), with the `.pack`'s size.
fn list_packs(folder: &Path) -> Result<Vec<(String, u64)>> {
    let dir = folder.join("objects").join("pack");
    let entries = fs::read_dir(&dir).map_err(|e| unreadable(&dir, e))?;
    let mut packs = Vec::new();
    for entry in entries.flatten() {
        let file = entry.file_name();
        let Some(name) = file.to_str().and_then(|f| f.strip_suffix(".pack")) else {
            continue;
        };
        if !name.starts_with("pack-") || !dir.join(format!("{name}.idx")).is_file() {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            packs.push((name.to_string(), meta.len()));
        }
    }
    packs.sort();
    Ok(packs)
}

/// The notes in the folder remote. One that can't be read (still arriving,
/// or not one of ours) is skipped, and so is one naming anything but packs:
/// the names become paths to delete.
fn read_notes(folder: &Path) -> Vec<Note> {
    let dir = folder.join(NOTES);
    let Ok(entries) = fs::read_dir(&dir) else {
        return Vec::new();
    };
    let mut notes: Vec<Note> = entries
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "json"))
        .filter_map(|path| {
            let value: Value = serde_json::from_slice(&fs::read(&path).ok()?).ok()?;
            let text = |key: &str| value.get(key)?.as_str().map(str::to_string);
            let replaces = value
                .get("replaces")?
                .as_array()?
                .iter()
                .map(|pack| pack.as_str().map(str::to_string))
                .collect::<Option<Vec<_>>>()?;
            let pack = text("pack")?;
            if !is_pack_name(&pack) || !replaces.iter().all(|name| is_pack_name(name)) {
                return None;
            }
            Some(Note {
                pack,
                device: text("device")?,
                at: value.get("at")?.as_i64()?,
                replaces,
                path,
            })
        })
        .collect();
    notes.sort_by(|a, b| a.path.cmp(&b.path));
    notes
}

/// Write the note for `pack`, which replaces `replaces`: its own file,
/// named by the device and the pack, so no other device writes it.
fn write_note(folder: &Path, device_id: &str, pack: &str, replaces: &[String], at: i64) -> Result<()> {
    let dir = folder.join(NOTES);
    fs::create_dir_all(&dir).map_err(|e| unwritable(&dir, e))?;
    let note = json!({ "pack": pack, "replaces": replaces, "device": device_id, "at": at });
    let path = dir.join(format!("{device_id}-{pack}.json"));
    let temp = dir.join(format!("{device_id}-{pack}.tmp"));
    fs::write(&temp, format!("{note:#}\n")).map_err(|e| unwritable(&temp, e))?;
    fs::rename(&temp, &path).map_err(|e| unwritable(&path, e))?;
    Ok(())
}

/// `pack-` and a SHA-1 or SHA-256 in hex: what git names a pack.
fn is_pack_name(name: &str) -> bool {
    name.strip_prefix("pack-")
        .is_some_and(|hash| matches!(hash.len(), 40 | 64) && hash.bytes().all(|b| b.is_ascii_hexdigit()))
}

/// Delete `packs`, each `.idx` before its `.pack`, then the note at `note`.
/// One already gone is fine: another device may have deleted it.
fn delete_replaced(folder: &Path, packs: &[String], note: &Path) -> Result<()> {
    let dir = folder.join("objects").join("pack");
    for pack in packs {
        for ext in ["idx", "pack"] {
            remove(&dir.join(format!("{pack}.{ext}")))?;
        }
    }
    remove(note)
}

fn remove(path: &Path) -> Result<()> {
    match fs::remove_file(path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(unwritable(path, e)),
        _ => Ok(()),
    }
}

fn unreadable(path: &Path, e: std::io::Error) -> Error {
    Error::Network(format!("couldn't read {}: {e}", path.display()))
}

fn unwritable(path: &Path, e: std::io::Error) -> Error {
    Error::Network(format!("couldn't write {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn packs(sizes: &[u64]) -> Vec<(String, u64)> {
        sizes
            .iter()
            .enumerate()
            .map(|(i, &size)| (format!("pack-{i:02}"), size))
            .collect()
    }

    #[test]
    fn only_a_pack_name_is_a_pack_name() {
        let hash = "0123456789abcdef0123456789abcdef01234567";
        assert!(is_pack_name(&format!("pack-{hash}")));
        assert!(!is_pack_name(&format!("pack-{hash}/../../x")));
        assert!(!is_pack_name("../../workspace.json"));
        assert!(!is_pack_name("pack-"));
    }

    #[test]
    fn nothing_is_combined_up_to_the_limit() {
        assert!(to_combine(packs(&[1, 1, 1]), 3).is_empty());
    }

    #[test]
    fn many_small_packs_are_combined_into_one() {
        let chosen = to_combine(packs(&[10, 10, 10, 10, 10]), 3);
        assert_eq!(chosen.len(), 5);
    }

    #[test]
    fn a_big_pack_is_left_alone() {
        // 1000 is more than twice the rest together.
        let chosen = to_combine(packs(&[1000, 3, 2, 2, 1]), 3);
        assert_eq!(chosen, ["pack-04", "pack-02", "pack-03", "pack-01"]);
    }

    #[test]
    fn a_pack_close_to_the_small_ones_is_taken_along() {
        // 10 is less than twice 1 + 2 + 3 + 4 = 10, so it joins them.
        let chosen = to_combine(packs(&[1000, 10, 4, 3, 2, 1]), 3);
        assert_eq!(chosen.len(), 5);
        assert!(!chosen.contains(&"pack-00".to_string()));
    }
}
