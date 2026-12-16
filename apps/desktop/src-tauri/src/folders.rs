//! The folders a workspace's pages are grouped in, as the window shows and
//! changes them (`docsync::folders`): making, renaming, their icons, their
//! order, and deleting one with its pages, to the Trash.

use std::path::PathBuf;

use docsync::Workspace;
use docsync::folders::Folder;
use serde::Serialize;
use tauri::State;

use crate::commands::{AppState, CmdResult, blocking, text};
use crate::{devlog, trash, tree};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderInfo {
    pub id: String,
    pub name: String,
    /// An emoji or `fluent:<name>`.
    pub icon: Option<String>,
}

impl From<Folder> for FolderInfo {
    fn from(folder: Folder) -> Self {
        Self {
            id: folder.id,
            name: folder.name,
            icon: folder.icon,
        }
    }
}

/// Refuse a new page's place when it names a folder it can't go in: only a
/// top-level page names one, and the folder must be there.
pub(crate) fn check_new_page(ws: &Workspace, parent: Option<&str>, folder: Option<&str>) -> CmdResult<()> {
    match folder {
        Some(_) if parent.is_some() => Err("A page under another page is in that page's folder.".into()),
        _ if parent.is_some_and(|p| !ws.page_exists(p)) => {
            Err("The page to put it under no longer exists.".into())
        }
        Some(folder) if !ws.folder_exists(folder) => Err("The folder to put it in no longer exists.".into()),
        _ => Ok(()),
    }
}

/// Put a page that was just made in `folder`, when one is given; it's in
/// the first folder otherwise.
pub(crate) fn put_new_page(ws: &Workspace, id: &str, folder: Option<&str>) -> CmdResult<()> {
    match folder {
        Some(folder) => ws.set_page_folder(id, Some(folder)).map_err(text),
        None => Ok(()),
    }
}

/// Delete a folder with every page that shows in it (`tree::list_pages`),
/// and what each takes along (`tree::delete_page_tree`). The last folder
/// stays, as a workspace always has one. Returns what went, for the log.
pub fn delete_with_pages(ws: &Workspace, id: &str) -> CmdResult<String> {
    let folders = ws.list_folders().map_err(text)?;
    if !folders.iter().any(|f| f.id == id) {
        return Err("This folder no longer exists.".into());
    }
    if folders.len() < 2 {
        return Err("A workspace always has a folder: make another before deleting this one.".into());
    }
    let top: Vec<String> = tree::list_pages(ws)
        .map_err(text)?
        .into_iter()
        .filter(|p| p.parent.is_none() && p.folder.as_deref() == Some(id))
        .map(|p| p.id)
        .collect();
    for page in &top {
        tree::delete_page_tree(ws, page).map_err(text)?;
    }
    ws.delete_folder(id).map_err(text)?;
    Ok(format!("folder {id} with {} pages at its top", top.len()))
}

/// Every folder, in the order they show.
#[tauri::command]
pub async fn list_folders(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<Vec<FolderInfo>> {
    let (engine, _) = state.engine(&workspace)?;
    blocking("list_folders", move || {
        let folders = Workspace::new(engine.root()).list_folders().map_err(text)?;
        Ok(folders.into_iter().map(FolderInfo::from).collect())
    })
    .await
}

/// A new folder, after the others. Returns its id.
#[tauri::command]
pub async fn create_folder(
    state: State<'_, AppState>,
    workspace: PathBuf,
    name: String,
) -> CmdResult<String> {
    let (engine, edited) = state.engine(&workspace)?;
    blocking("create_folder", move || {
        let id = Workspace::new(engine.root()).create_folder(&name).map_err(text)?;
        devlog::info("app", format!("Created folder {id}"));
        edited();
        Ok(id)
    })
    .await
}

#[tauri::command]
pub async fn rename_folder(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    name: String,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    blocking("rename_folder", move || {
        Workspace::new(engine.root())
            .rename_folder(&id, &name)
            .map_err(text)?;
        edited();
        Ok(())
    })
    .await
}

/// An emoji or `fluent:<name>`; null removes it. A folder has no files of
/// its own, so no uploaded image.
#[tauri::command]
pub async fn set_folder_icon(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    icon: Option<String>,
) -> CmdResult<()> {
    if let Some(icon) = &icon {
        crate::pages::check_icon(icon)?;
        if icon.starts_with("assets/") {
            return Err("A folder's icon is an emoji or an icon, not an image.".into());
        }
    }
    let (engine, edited) = state.engine(&workspace)?;
    blocking("set_folder_icon", move || {
        Workspace::new(engine.root())
            .set_folder_icon(&id, icon.as_deref())
            .map_err(text)?;
        edited();
        Ok(())
    })
    .await
}

/// Put the folders in this order, by id.
#[tauri::command]
pub async fn reorder_folders(
    state: State<'_, AppState>,
    workspace: PathBuf,
    order: Vec<String>,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    blocking("reorder_folders", move || {
        Workspace::new(engine.root())
            .reorder_folders(&order)
            .map_err(text)?;
        edited();
        Ok(())
    })
    .await
}

/// Move a folder to the Trash, with its pages (see [`delete_with_pages`]).
#[tauri::command]
pub async fn delete_folder(state: State<'_, AppState>, workspace: PathBuf, id: String) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    blocking("delete_folder", move || {
        let what = trash::move_to_trash(&engine, "Move a folder to the Trash", |ws| {
            delete_with_pages(ws, &id)
        })?;
        devlog::info("app", format!("Moved {what} to the Trash"));
        edited();
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use docsync::{SyncConfig, SyncEngine, SystemClock};

    use super::*;

    #[test]
    fn a_folder_goes_to_the_trash_with_the_pages_that_show_in_it_and_comes_back() {
        let dir = tempfile::tempdir().unwrap();
        let git = Arc::new(crate::git::git());
        let engine =
            SyncEngine::init(git, dir.path(), SyncConfig::new("laptop"), Arc::new(SystemClock)).unwrap();
        let ws = Workspace::new(dir.path());
        let first = ws.list_folders().unwrap()[0].id.clone();
        let sales = ws.create_folder("Sales").unwrap();
        let deals = ws.create_page("Deals", None).unwrap();
        ws.set_page_folder(&deals, Some(&sales)).unwrap();
        let acme = ws.create_page("Acme", Some(&deals)).unwrap();
        let notes = ws.create_page("Notes", None).unwrap();
        engine.commit_local("Edit pages").unwrap();

        // The last folder can't go; a page can't be made in one that's gone.
        assert!(check_new_page(&ws, None, Some("gone")).is_err());
        assert!(check_new_page(&ws, Some(&notes), Some(&sales)).is_err());

        trash::move_to_trash(&engine, "Move a folder to the Trash", |ws| {
            delete_with_pages(ws, &sales)
        })
        .unwrap();
        assert!(!ws.folder_exists(&sales) && !ws.page_exists(&deals) && !ws.page_exists(&acme));
        assert!(ws.page_exists(&notes));
        assert!(delete_with_pages(&ws, &first).is_err());

        let items: Vec<_> = engine
            .trash()
            .unwrap()
            .into_iter()
            .map(|d| trash::item(&ws, d))
            .collect();
        assert_eq!(items.len(), 1);
        assert_eq!((items[0].kind, items[0].title.as_str()), ("folder", "Sales"));
        engine.restore_deleted(&items[0].key).unwrap();
        let pages = tree::list_pages(&ws).unwrap();
        let folder_of = |id: &str| pages.iter().find(|p| p.id == id).unwrap().folder.clone();
        assert_eq!(folder_of(&deals).as_deref(), Some(sales.as_str()));
        assert_eq!(folder_of(&acme).as_deref(), Some(sales.as_str()));
    }
}
