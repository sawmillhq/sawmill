//! Folders: what a workspace's pages are grouped in. A folder is
//! `folders/<id>/folder.json`, an entity like a page
//! ([`crate::layout::dir_entity`]):
//!
//! ```text
//! {"id": "<folder-id>", "name": "Marketing", "icon"?: "📣", "position": <sort key>}
//! ```
//!
//! A folder holds page trees and nothing else: it has no text, and no
//! folder is inside another. A page at the top level says which folder it's
//! in with its meta.json's `folder` ([`PAGE_FOLDER`]); the pages under it
//! go where it goes, and have no such field. So moving a tree to another
//! folder changes one field, and renaming a folder never touches a page.
//!
//! Projects, their skills and tasks are in no folder. A top-level page that
//! names no folder, or one that's gone, shows in the first one, so every
//! page is always somewhere: whoever lists the pages has to place them so
//! (the app's `tree::list_pages`).
//!
//! A workspace always has a folder: a new one starts with one, and one
//! from before folders (workspace format 4) gets one, named after it, that
//! takes every page ([`Workspace::give_pages_a_folder`]). The last folder
//! can't be deleted, but two devices can each delete one of the last two;
//! the upgrade after every sync then makes the first folder again.

use serde_json::{Value, json};

use crate::error::IoContext;
use crate::layout::{FOLDER_FILE, FOLDERS_DIR, PAGE_META};
use crate::skills::page_project;
use crate::tasks::is_task;
use crate::workspace::{PAGE_ICON, id_path, list_ids, next_ms, page_icon, row_database};
use crate::{Error, Result, Workspace};

/// The field of a top-level page's meta.json that names its folder.
pub const PAGE_FOLDER: &str = "folder";

/// What the first folder of a workspace without a name is called.
const FIRST_FOLDER_NAME: &str = "General";

/// The folder a page's meta.json names. Only a top-level page's counts.
pub fn page_folder(meta: &Value) -> Option<&str> {
    meta[PAGE_FOLDER].as_str().filter(|folder| !folder.is_empty())
}

#[derive(Debug, Clone, PartialEq)]
pub struct Folder {
    pub id: String,
    pub name: String,
    /// An emoji or an icon by name, as a page's ([`page_icon`]).
    pub icon: Option<String>,
    /// Where it sits among the folders: the time it was added, until it's
    /// moved by hand.
    pub position: Option<f64>,
}

impl Workspace {
    /// Every folder, in the order they show: by position, then by name.
    pub fn list_folders(&self) -> Result<Vec<Folder>> {
        let mut folders = Vec::new();
        for id in list_ids(&self.root().join(FOLDERS_DIR), Some(FOLDER_FILE))? {
            // A hand-edited folder.json may not parse: the folder is still
            // there, so its pages stay in it.
            let value = self.read_json(&self.folder_file(&id)?).unwrap_or_default();
            folders.push(Folder {
                name: value["name"].as_str().unwrap_or_default().to_string(),
                icon: page_icon(&value).map(str::to_string),
                position: value["position"].as_f64().filter(|p| p.is_finite()),
                id,
            });
        }
        folders.sort_by(|a, b| {
            let position = |f: &Folder| f.position.unwrap_or(f64::INFINITY);
            position(a)
                .total_cmp(&position(b))
                .then_with(|| (a.name.to_lowercase(), &a.id).cmp(&(b.name.to_lowercase(), &b.id)))
        });
        Ok(folders)
    }

    pub fn folder_exists(&self, id: &str) -> bool {
        self.folder_file(id).is_ok_and(|file| file.is_file())
    }

    /// Make a folder, after the ones there are. Returns its id.
    pub fn create_folder(&self, name: &str) -> Result<String> {
        let id = crate::workspace::new_id();
        self.write_folder(&id, name, next_ms() as f64)?;
        Ok(id)
    }

    /// Rename a folder; its pages don't change.
    pub fn rename_folder(&self, id: &str, name: &str) -> Result<()> {
        let name = self.folder_name(id, name)?;
        self.update_folder(id, |folder| {
            folder.insert("name".into(), name.into());
        })
    }

    /// Set a folder's icon, an emoji or an icon by name; `None` removes it.
    pub fn set_folder_icon(&self, id: &str, icon: Option<&str>) -> Result<()> {
        self.update_folder(id, |folder| match icon {
            Some(icon) => {
                folder.insert(PAGE_ICON.into(), icon.into());
            }
            None => {
                folder.remove(PAGE_ICON);
            }
        })
    }

    /// Put the folders in this order: each that isn't where it should be
    /// gets a new position. Folders left out keep theirs.
    pub fn reorder_folders(&self, order: &[String]) -> Result<()> {
        for (index, id) in order.iter().enumerate() {
            let position = index as f64;
            let now = self.read_json(&self.folder_file(id)?)?;
            if now["position"].as_f64() != Some(position) {
                self.update_folder(id, |folder| {
                    folder.insert("position".into(), position.into());
                })?;
            }
        }
        Ok(())
    }

    /// Delete a folder's own file. Its pages are the caller's: what shows
    /// in it ([`crate::folders`]) goes with it, or moves elsewhere first.
    /// The last folder stays, as a workspace always has one.
    pub fn delete_folder(&self, id: &str) -> Result<()> {
        let dir = self.folder_dir(id)?;
        if !self.folder_exists(id) {
            return Err(Error::InvalidState("the folder no longer exists".into()));
        }
        if self.list_folders()?.len() < 2 {
            return Err(Error::InvalidState("a workspace always has a folder".into()));
        }
        std::fs::remove_dir_all(&dir).at(&dir)
    }

    fn update_folder(&self, id: &str, edit: impl FnOnce(&mut serde_json::Map<String, Value>)) -> Result<()> {
        if !self.folder_exists(id) {
            return Err(Error::InvalidState("the folder no longer exists".into()));
        }
        self.update_json(&self.folder_file(id)?, edit)
    }

    /// `name` trimmed, refused when it's empty.
    fn folder_name(&self, id: &str, name: &str) -> Result<String> {
        let name = name.trim();
        if name.is_empty() {
            return Err(Error::InvalidData {
                path: self.folder_file(id)?.display().to_string(),
                message: "a folder's name can't be empty".into(),
            });
        }
        Ok(name.to_string())
    }

    fn write_folder(&self, id: &str, name: &str, position: f64) -> Result<()> {
        let name = self.folder_name(id, name)?;
        self.write_json(
            &self.folder_file(id)?,
            &json!({ "id": id, "name": name, "position": position }),
        )
    }

    fn folder_dir(&self, id: &str) -> Result<std::path::PathBuf> {
        id_path(self.root().join(FOLDERS_DIR), id)
    }

    fn folder_file(&self, id: &str) -> Result<std::path::PathBuf> {
        Ok(self.folder_dir(id)?.join(FOLDER_FILE))
    }

    /// Put a top-level page in `folder`; `None` takes it out of every
    /// folder, as a page under another one, a skill or a task is.
    pub fn set_page_folder(&self, id: &str, folder: Option<&str>) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            match folder {
                Some(folder) => meta.insert(PAGE_FOLDER.into(), folder.into()),
                None => meta.remove(PAGE_FOLDER),
            };
        })
    }

    /// Make the new page with `meta` name the first folder when it's at the
    /// top level, where a page is until it's put in another folder.
    pub(crate) fn put_new_page_in_a_folder(&self, meta: &mut Value) -> Result<()> {
        if meta["parent"].is_null()
            && let Some(first) = self.list_folders()?.first()
        {
            meta[PAGE_FOLDER] = first.id.as_str().into();
        }
        Ok(())
    }

    /// Give a workspace without folders its first one, with every top-level
    /// page in it (workspace format 5). The folder takes the workspace's id
    /// and name, so every device that does this makes the same one. Returns
    /// how many files changed. Safe to run again, and on two devices at
    /// once.
    pub fn give_pages_a_folder(&self) -> Result<usize> {
        let Some(id) = self.id() else {
            return Ok(0);
        };
        if !self.list_folders()?.is_empty() {
            return Ok(0);
        }
        let name = self.name().unwrap_or_else(|| FIRST_FOLDER_NAME.into());
        self.write_folder(&id, &name, 0.0)?;
        // The workspace's icon goes along when it's no file of its own.
        if let Some(icon) = self.icon().filter(|icon| !icon.contains('/')) {
            self.update_json(&self.folder_file(&id)?, |folder| {
                folder.insert(PAGE_ICON.into(), icon.into());
            })?;
        }
        let mut changed = 1;
        for page in self.list_pages()? {
            let Ok(meta) = self.read_page_meta(&page) else {
                continue;
            };
            let in_a_folder = meta["parent"].is_null()
                && row_database(&meta).is_none()
                && page_project(&meta).is_none()
                && !is_task(&meta);
            if in_a_folder && page_folder(&meta).is_none() {
                self.set_page_folder(&page, Some(&id))?;
                changed += 1;
            }
        }
        Ok(changed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        ws.set_name("Acme").unwrap();
        ws.set_id("acme00000000").unwrap();
        (dir, ws)
    }

    #[test]
    fn the_first_folder_takes_the_top_level_pages_and_no_others() {
        let (_dir, ws) = workspace();
        ws.set_icon(Some("🏭")).unwrap();
        let plans = ws.create_page("Plans", None).unwrap();
        let trip = ws.create_page("Trip", Some(&plans)).unwrap();
        let db = ws.create_database("Tasks", &[]).unwrap();
        let row = ws.add_row(&db, Default::default()).unwrap();
        let project = ws.create_project("Mail", "").unwrap();
        let skill = ws.create_skill(&project, "Reply", "").unwrap();
        let task = ws.create_task("Send it", None, None, &[], 0).unwrap().id;

        assert_eq!(ws.give_pages_a_folder().unwrap(), 2);
        let folders = ws.list_folders().unwrap();
        assert_eq!(folders.len(), 1);
        assert_eq!(
            folders[0],
            Folder {
                id: "acme00000000".into(),
                name: "Acme".into(),
                icon: Some("🏭".into()),
                position: Some(0.0),
            }
        );
        let folder = |page: &str| page_folder(&ws.read_page_meta(page).unwrap()).map(str::to_string);
        assert_eq!(folder(&plans).as_deref(), Some("acme00000000"));
        for outside in [&trip, &row, &skill, &task] {
            assert_eq!(folder(outside), None);
        }
        // Running it again changes nothing.
        assert_eq!(ws.give_pages_a_folder().unwrap(), 0);
    }

    #[test]
    fn two_devices_make_the_same_first_folder() {
        let (a_dir, a) = workspace();
        let (b_dir, b) = workspace();
        for ws in [&a, &b] {
            ws.create_page_with_id("plans", "Plans", None).unwrap();
            ws.give_pages_a_folder().unwrap();
        }
        for file in ["folders/acme00000000/folder.json", "pages/plans/meta.json"] {
            assert_eq!(
                std::fs::read(a_dir.path().join(file)).unwrap(),
                std::fs::read(b_dir.path().join(file)).unwrap()
            );
        }
    }

    #[test]
    fn a_workspace_that_lost_every_folder_gets_one_again() {
        let (dir, ws) = workspace();
        ws.give_pages_a_folder().unwrap();
        let sales = ws.create_folder("Sales").unwrap();
        // Two devices each deleted one, and the merge took both.
        std::fs::remove_dir_all(dir.path().join(FOLDERS_DIR)).unwrap();
        assert!(ws.list_folders().unwrap().is_empty());
        assert_eq!(ws.give_pages_a_folder().unwrap(), 1);
        let folders = ws.list_folders().unwrap();
        assert_eq!(folders.len(), 1);
        assert_ne!(folders[0].id, sales);
    }

    #[test]
    fn a_workspace_without_a_name_gets_a_folder_called_general() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        ws.set_id("acme00000000").unwrap();
        ws.give_pages_a_folder().unwrap();
        assert_eq!(ws.list_folders().unwrap()[0].name, "General");
    }

    #[test]
    fn folders_show_in_the_order_they_were_made() {
        let (_dir, ws) = workspace();
        ws.give_pages_a_folder().unwrap();
        let sales = ws.create_folder(" Sales ").unwrap();
        let finance = ws.create_folder("Finance").unwrap();
        let names: Vec<String> = ws.list_folders().unwrap().into_iter().map(|f| f.name).collect();
        assert_eq!(names, ["Acme", "Sales", "Finance"]);
        assert!(ws.folder_exists(&sales) && ws.folder_exists(&finance));
        assert!(ws.create_folder("  ").is_err());
    }

    #[test]
    fn a_folder_is_renamed_given_an_icon_reordered_and_deleted() {
        let (_dir, ws) = workspace();
        ws.give_pages_a_folder().unwrap();
        let sales = ws.create_folder("Sales").unwrap();
        ws.rename_folder(&sales, " Deals ").unwrap();
        ws.set_folder_icon(&sales, Some("💰")).unwrap();
        ws.reorder_folders(&[sales.clone(), "acme00000000".into()])
            .unwrap();
        let folders = ws.list_folders().unwrap();
        assert_eq!(
            (folders[0].name.as_str(), folders[0].icon.as_deref()),
            ("Deals", Some("💰"))
        );
        ws.set_folder_icon(&sales, None).unwrap();
        assert_eq!(ws.list_folders().unwrap()[0].icon, None);
        assert!(ws.rename_folder(&sales, " ").is_err());

        ws.delete_folder(&sales).unwrap();
        assert!(!ws.folder_exists(&sales));
        assert!(ws.rename_folder(&sales, "Back").is_err());
        // The last one stays.
        assert!(ws.delete_folder("acme00000000").is_err());
    }
}
