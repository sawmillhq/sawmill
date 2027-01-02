//! The Trash as the window shows it: what was deleted in a workspace, read from
//! its history (`docsync::trash`), and the chats deleted on this device
//! (`chat::trash`), to restore or delete forever.

use std::path::PathBuf;

use docsync::trash::{Deleted, DeletedKind};
use docsync::{SyncEngine, Workspace};
use serde::Serialize;
use tauri::State;

use crate::chat::trash::{self as chats, chat_key};
use crate::commands::{self, AppState, CmdResult, text};
use crate::{devlog, util};

/// An item in the Trash.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    /// What names it, to restore or forget it.
    pub key: String,
    /// "page", "database" (a page that showed one), "row", "table" (a
    /// database deleted on its own), "skill", "project", "folder" or "chat".
    pub kind: &'static str,
    pub id: String,
    pub title: String,
    /// An emoji or `fluent:<name>`.
    pub icon: Option<String>,
    /// What it was in, when that's still there: a page's parent page, a
    /// row's database, a skill's project, a chat's agent.
    pub parent: Option<String>,
    /// That place's name.
    pub parent_title: Option<String>,
    /// When it was deleted, in seconds since the epoch.
    pub time: i64,
    /// Who deleted it: a person, an agent, or a device; empty for a chat,
    /// which only the person on this device deletes.
    pub by: String,
}

/// Delete something with `delete`, to the Trash, from the window. What
/// was waiting to be committed goes first, as the person's, so the Trash
/// keeps the last version; then the deletion on its own, so the Trash has it
/// right away.
pub fn move_to_trash<T>(
    engine: &SyncEngine,
    message: &str,
    delete: impl FnOnce(&Workspace) -> CmdResult<T>,
) -> CmdResult<T> {
    engine.commit_local("Edit pages").map_err(text)?;
    engine
        .edit(message, |edit| Ok(delete(edit.workspace())))
        .map_err(text)?
}

fn kind(kind: DeletedKind) -> &'static str {
    match kind {
        DeletedKind::Page => "page",
        DeletedKind::DatabasePage => "database",
        DeletedKind::Row => "row",
        DeletedKind::Database => "table",
        DeletedKind::Skill => "skill",
        DeletedKind::Project => "project",
        DeletedKind::Folder => "folder",
    }
}

/// An item as the window and the agents' tools show it.
pub fn item(ws: &Workspace, deleted: Deleted) -> TrashItem {
    let parent_title = deleted.parent.as_deref().and_then(|parent| match deleted.kind {
        DeletedKind::Page | DeletedKind::DatabasePage => ws
            .read_page_meta(parent)
            .ok()
            .map(|meta| docsync::workspace::page_name(&meta).to_string()),
        DeletedKind::Row => ws.read_schema(parent).ok().map(|schema| schema.name),
        DeletedKind::Skill => ws.read_project(parent).ok().map(|project| project.name),
        DeletedKind::Database | DeletedKind::Project | DeletedKind::Folder => None,
    });
    TrashItem {
        key: deleted.key,
        kind: kind(deleted.kind),
        id: deleted.id,
        title: deleted.title,
        icon: deleted.icon,
        parent: deleted.parent.filter(|_| parent_title.is_some()),
        parent_title,
        time: deleted.time,
        by: deleted.by,
    }
}

/// What's in the workspace's Trash, the last deleted first.
#[tauri::command]
pub async fn trash_list(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<Vec<TrashItem>> {
    let (engine, _) = state.engine(&workspace)?;
    commands::blocking("trash_list", move || {
        let ws = Workspace::new(engine.root());
        let items = engine.trash().map_err(text)?;
        let mut items: Vec<TrashItem> = items.into_iter().map(|deleted| item(&ws, deleted)).collect();
        items.extend(chats::list(engine.root()));
        items.sort_by_key(|item| std::cmp::Reverse(item.time));
        Ok(items)
    })
    .await
}

/// Bring back an item from the Trash, and return it as it was listed.
#[tauri::command]
pub async fn trash_restore(
    state: State<'_, AppState>,
    workspace: PathBuf,
    key: String,
) -> CmdResult<TrashItem> {
    // Not `state.change`: a chat isn't in the files, so its worker isn't told.
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("trash_restore", move || {
        if let Some(chat) = chat_key(&key) {
            return chats::restore(engine.root(), chat);
        }
        let restored = engine.restore_deleted(&key).map_err(text)?;
        devlog::info(
            "app",
            format!("Restored {:?} {} from the Trash", restored.kind, restored.id),
        );
        edited();
        Ok(item(&Workspace::new(engine.root()), restored))
    })
    .await
}

/// Take items out of the Trash for good, on every device.
#[tauri::command]
pub async fn trash_forget(
    state: State<'_, AppState>,
    workspace: PathBuf,
    keys: Vec<String>,
) -> CmdResult<()> {
    // Not `state.change`: its worker is told only when files changed.
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("trash_forget", move || {
        let (chat_keys, keys): (Vec<String>, Vec<String>) =
            keys.into_iter().partition(|key| chat_key(key).is_some());
        for key in &chat_keys {
            chats::forget(engine.root(), chat_key(key).expect("a chat's key"))?;
        }
        // Deleted chats were never in the files: nothing to sync for them.
        if !keys.is_empty() {
            Workspace::new(engine.root())
                .forget_deleted(&keys, util::now_ms() as i64)
                .map_err(text)?;
            edited();
        }
        devlog::info(
            "app",
            format!(
                "Deleted {} item(s) in the Trash forever",
                keys.len() + chat_keys.len()
            ),
        );
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use docsync::{SyncConfig, SystemClock};

    use super::*;
    use crate::tree;

    #[test]
    fn the_trash_keeps_what_was_typed_last_and_says_where_it_was() {
        let dir = tempfile::tempdir().unwrap();
        let git = Arc::new(crate::git::git());
        let engine =
            SyncEngine::init(git, dir.path(), SyncConfig::new("laptop"), Arc::new(SystemClock)).unwrap();
        let ws = Workspace::new(dir.path());
        let plans = ws.create_page("Plans", None).unwrap();
        let trip = ws.create_page("Trip", Some(&plans)).unwrap();
        engine.commit_local("Edit pages").unwrap();
        // Typed a moment ago: on disk, not yet committed.
        ws.write_body(&trip, "Pack light").unwrap();

        move_to_trash(&engine, "Move a page to the Trash", |ws| tree::delete(ws, &trip)).unwrap();
        assert!(!ws.page_exists(&trip));
        let items: Vec<TrashItem> = engine
            .trash()
            .unwrap()
            .into_iter()
            .map(|d| item(&ws, d))
            .collect();
        assert_eq!(items.len(), 1);
        let listed = &items[0];
        assert_eq!((listed.kind, listed.title.as_str()), ("page", "Trip"));
        assert_eq!(listed.parent_title.as_deref(), Some("Plans"));
        assert_eq!(listed.by, "laptop");

        engine.restore_deleted(&listed.key).unwrap();
        assert_eq!(ws.read_body(&trip).unwrap(), "Pack light");
    }

    #[test]
    fn a_page_naming_a_database_outside_the_workspace_leaves_it_alone() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("workspace");
        let elsewhere = dir.path().join("elsewhere");
        std::fs::create_dir_all(&elsewhere).unwrap();
        std::fs::write(elsewhere.join("schema.json"), "{}").unwrap();
        let git = Arc::new(crate::git::git());
        let engine = SyncEngine::init(git, &root, SyncConfig::new("laptop"), Arc::new(SystemClock)).unwrap();
        let ws = Workspace::new(&root);
        ws.create_database("Tasks", &["Name"]).unwrap();
        let page = ws.create_page("Odd", None).unwrap();
        // As a merge or another person could write it.
        let meta = root.join("pages").join(&page).join("meta.json");
        let mut json: serde_json::Value = serde_json::from_slice(&std::fs::read(&meta).unwrap()).unwrap();
        json["database"] = serde_json::json!({ "id": "../../elsewhere" });
        std::fs::write(&meta, serde_json::to_vec(&json).unwrap()).unwrap();

        move_to_trash(&engine, "Move a page to the Trash", |ws| tree::delete(ws, &page)).unwrap();
        assert!(!ws.page_exists(&page));
        assert!(elsewhere.join("schema.json").is_file());
    }
}
