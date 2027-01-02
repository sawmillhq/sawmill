//! What an agent may use on this device besides the workspace's tools
//! (`ai::device`), kept beside it on this device only:
//! `.docsync/projects/<id>/device.json`, which never syncs. The agent works
//! in a folder of its own there (`work/`), and writes its code in the
//! workspace, in its `scripts/` (`docsync::scripts`): pages and databases it
//! still changes only through the workspace's tools, which commit as they go.

use std::fs;
use std::path::{Path, PathBuf};

use docsync::Workspace;
use tauri::State;

use crate::ai::device::{Access, OnDevice};
use crate::commands::{self, AppState, CmdResult};
use crate::devlog;

const FILE: &str = "device.json";
/// The agent's own folder to work in, beside its settings, so it can't
/// change those without asking.
const HOME: &str = "work";

/// What the agent of project `id` may use here. Nothing set, or a file that can't be
/// read, is nothing allowed.
pub fn read(ws: &Workspace, id: &str) -> Access {
    ws.project_device_dir(id)
        .ok()
        .and_then(|dir| fs::read(dir.join(FILE)).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write(ws: &Workspace, id: &str, access: &Access) -> std::io::Result<()> {
    let dir = ws.project_device_dir(id).map_err(std::io::Error::other)?;
    fs::create_dir_all(&dir)?;
    fs::write(
        dir.join(FILE),
        serde_json::to_vec_pretty(access).expect("serializable"),
    )
}

/// What a request for the agent of project `id` gets on this device.
pub fn on_device(ws: &Workspace, id: &str) -> docsync::Result<OnDevice> {
    Ok(OnDevice {
        scripts: Some(ws.project_scripts_dir(id)?),
        secrets: super::secrets::secrets(ws, id),
        ..read(ws, id).on_device(ws.project_device_dir(id)?.join(HOME))
    })
}

/// What the agent of project `id` may use on this device, for its page.
#[tauri::command]
pub async fn project_device(state: State<'_, AppState>, workspace: PathBuf, id: String) -> CmdResult<Access> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_device", move || Ok(read(&Workspace::new(&root), &id))).await
}

/// Set what the agent of project `id` may use on this device. Returns it as kept.
#[tauri::command]
pub async fn project_set_device(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    access: Access,
) -> CmdResult<Access> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_set_device", move || set(&root, &id, access)).await
}

pub(crate) fn set(root: &Path, id: &str, access: Access) -> CmdResult<Access> {
    let ws = Workspace::new(root);
    if !ws.project_exists(id) {
        return Err("This project isn't in the workspace any more.".into());
    }
    let kept = access.checked(&[root.to_path_buf()])?;
    write(&ws, id, &kept).map_err(|e| format!("Couldn't keep what the agent may use: {e}"))?;
    devlog::info(
        "agents",
        format!(
            "The agent of project {id} may use {} folders here",
            kept.folders.len()
        ),
    );
    Ok(kept)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::device::{Allow, Folder};
    use std::sync::Arc;

    fn workspace() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let git = Arc::new(crate::git::git());
        docsync::SyncEngine::init(
            git,
            dir.path(),
            docsync::SyncConfig::new("laptop"),
            Arc::new(docsync::SystemClock),
        )
        .unwrap();
        let id = Workspace::new(dir.path()).create_project("Editor", "").unwrap();
        (dir, id)
    }

    #[test]
    fn before_anything_is_set_it_has_only_its_own_folder() {
        let (dir, id) = workspace();
        let ws = Workspace::new(dir.path());
        assert_eq!(read(&ws, &id), Access::default());
        let device = on_device(&ws, &id).unwrap();
        assert!(device.access.is_default());
        assert_eq!(device.home, ws.project_device_dir(&id).unwrap().join(HOME));
    }

    #[test]
    fn what_is_set_is_kept_on_this_device() {
        let (dir, id) = workspace();
        let videos = tempfile::Builder::new().prefix("videos").tempdir().unwrap();
        let access = Access {
            commands: Allow::Ask,
            web: Allow::Always,
            folders: vec![Folder {
                path: videos.path().to_path_buf(),
                always: true,
            }],
        };
        let kept = set(dir.path(), &id, access).unwrap();
        let ws = Workspace::new(dir.path());
        assert_eq!(read(&ws, &id), kept);
        // Never synced: it's in the device's own folder.
        assert!(ws.project_device_dir(&id).unwrap().join(FILE).is_file());
        assert_eq!(on_device(&ws, &id).unwrap().access, kept);
    }

    #[test]
    fn its_own_workspace_is_no_folder_to_give() {
        let (dir, id) = workspace();
        let access = Access {
            folders: vec![Folder {
                path: dir.path().join(".docsync"),
                always: false,
            }],
            ..Access::default()
        };
        std::fs::create_dir_all(dir.path().join(".docsync")).unwrap();
        assert!(
            set(dir.path(), &id, access)
                .unwrap_err()
                .contains("holds a workspace")
        );
        assert!(set(dir.path(), "gone", Access::default()).is_err());
    }
}
