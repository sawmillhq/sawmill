//! Deleted chats, in the Trash. A chat is a file on this device, never in
//! the history the rest of the Trash is read from (`crate::trash`), so a
//! deleted one is moved aside, to `.docsync/chats-trash/<id>.json`, and its
//! file's modification time says when. Restoring moves it back; deleting it
//! forever removes the file.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use docsync::Workspace;
use docsync::layout::DEVICE_DIR;

use super::{Chat, check_id};
use crate::commands::CmdResult;
use crate::trash::TrashItem;

const TRASH_DIR: &str = "chats-trash";
/// What starts a deleted chat's key; the history's keys start with a
/// commit id, which has no `:` of its own.
const KEY_PREFIX: &str = "chat:";

fn path(root: &Path, id: &str) -> PathBuf {
    root.join(DEVICE_DIR).join(TRASH_DIR).join(format!("{id}.json"))
}

/// The chat a Trash key names, if it names one.
pub fn chat_key(key: &str) -> Option<&str> {
    key.strip_prefix(KEY_PREFIX)
}

/// Move a chat to the Trash. One that isn't there is already gone.
pub(super) fn move_to_trash(root: &Path, id: &str) -> io::Result<()> {
    let from = Chat::path(root, id);
    if !from.exists() {
        return Ok(());
    }
    let to = path(root, id);
    fs::create_dir_all(to.parent().expect("in a folder"))?;
    fs::rename(&from, &to)?;
    // When it was deleted.
    fs::File::options()
        .write(true)
        .open(&to)?
        .set_modified(SystemTime::now())
}

/// The deleted chats, as the Trash lists them.
pub fn list(root: &Path) -> Vec<TrashItem> {
    let ws = Workspace::new(root);
    fs::read_dir(root.join(DEVICE_DIR).join(TRASH_DIR))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let id = name.strip_suffix(".json")?;
            check_id(id).ok()?;
            let time = entry.metadata().ok()?.modified().ok()?;
            let chat = load(root, id)?;
            Some(item(&ws, id, &chat, time))
        })
        .collect()
}

fn load(root: &Path, id: &str) -> Option<Chat> {
    serde_json::from_slice(&fs::read(path(root, id)).ok()?).ok()
}

fn item(ws: &Workspace, id: &str, chat: &Chat, time: SystemTime) -> TrashItem {
    // Who it was with: an agent that's still there, or Sawyer.
    let (parent, parent_title) = match &chat.agent {
        Some(agent) => match ws.read_project(agent) {
            Ok(found) => (Some(agent.clone()), Some(found.name)),
            Err(_) => (None, None),
        },
        None => (None, Some("Sawyer".to_string())),
    };
    TrashItem {
        key: format!("{KEY_PREFIX}{id}"),
        kind: "chat",
        id: id.to_string(),
        title: chat.name().unwrap_or_default(),
        icon: None,
        parent,
        parent_title,
        time: time.duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs() as i64),
        // Only the person on this device deletes it.
        by: String::new(),
    }
}

/// Bring a chat back from the Trash, and return it as it was listed.
pub fn restore(root: &Path, id: &str) -> CmdResult<TrashItem> {
    check_id(id)?;
    let from = path(root, id);
    let time = fs::metadata(&from)
        .and_then(|meta| meta.modified())
        .map_err(|_| "That chat isn't in the Trash.".to_string())?;
    let chat = load(root, id).unwrap_or_default();
    let to = Chat::path(root, id);
    fs::create_dir_all(to.parent().expect("in a folder")).map_err(|e| e.to_string())?;
    fs::rename(&from, &to).map_err(|e| e.to_string())?;
    Ok(item(&Workspace::new(root), id, &chat, time))
}

/// Delete a chat in the Trash for good.
pub fn forget(root: &Path, id: &str) -> CmdResult<()> {
    check_id(id)?;
    match fs::remove_file(path(root, id)) {
        Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chat::{Turn, list as chats};

    fn saved(root: &Path, id: &str, question: &str) {
        Chat {
            turns: vec![Turn {
                question: question.into(),
                asked: 1,
                ..Turn::default()
            }],
            ..Chat::default()
        }
        .save(root, id)
        .unwrap();
    }

    #[test]
    fn a_deleted_chat_waits_in_the_trash_until_restored_or_deleted_forever() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        saved(root, "100", "About the roadmap");
        saved(root, "200", "Plan the trip");

        move_to_trash(root, "100").unwrap();
        move_to_trash(root, "200").unwrap();
        // Already gone: nothing to do.
        move_to_trash(root, "300").unwrap();
        assert!(chats(root).is_empty());
        let mut items = list(root);
        items.sort_by(|a, b| a.id.cmp(&b.id));
        let listed = &items[0];
        assert_eq!(
            (listed.kind, listed.title.as_str(), listed.parent_title.as_deref()),
            ("chat", "About the roadmap", Some("Sawyer"))
        );
        assert_eq!(chat_key(&listed.key), Some("100"));
        let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_secs() as i64;
        assert!((now - listed.time).abs() < 60);

        assert_eq!(restore(root, "100").unwrap().title, "About the roadmap");
        assert_eq!(chats(root)[0].id, "100");
        forget(root, "200").unwrap();
        assert!(list(root).is_empty());
        assert!(restore(root, "200").is_err());
    }
}
