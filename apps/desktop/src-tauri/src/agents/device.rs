//! What an agent may use on this device besides the space's tools
//! (`ai::device`), kept beside it on this device only:
//! `.docsync/agents/<id>/device.json`, which never syncs. The agent works
//! in a folder of its own there (`work/`), and writes its code in the
//! space, in its `scripts/` (`docsync::scripts`): pages and databases it
//! still changes only through the space's tools, which commit as they go.

use std::fs;
use std::path::{Path, PathBuf};

use docsync::Workspace;
use tauri::{AppHandle, State};

use crate::ai::device::{Access, OnDevice, Workspaces};
use crate::commands::{self, AppState, CmdResult};
use crate::devlog;

const FILE: &str = "device.json";
/// The agent's own folder to work in, beside its settings, so it can't
/// change those without asking.
const HOME: &str = "work";

/// What agent `id` may use here. Nothing set, or a file that can't be
/// read, is nothing allowed.
pub fn read(ws: &Workspace, id: &str) -> Access {
    fs::read(ws.agent_device_dir(id).join(FILE))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

fn write(ws: &Workspace, id: &str, access: &Access) -> std::io::Result<()> {
    let dir = ws.agent_device_dir(id);
    fs::create_dir_all(&dir)?;
    fs::write(
        dir.join(FILE),
        serde_json::to_vec_pretty(access).expect("serializable"),
    )
}

/// What a request for agent `id` gets on this device.
pub fn on_device(ws: &Workspace, id: &str) -> OnDevice {
    OnDevice {
        scripts: Some(ws.agent_scripts_dir(id)),
        ..read(ws, id).on_device(ws.agent_device_dir(id).join(HOME))
    }
}

/// What agent `id` may use on this device, for its page.
#[tauri::command]
pub async fn agent_device(state: State<'_, AppState>, workspace: PathBuf, id: String) -> CmdResult<Access> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("agent_device", move || Ok(read(&Workspace::new(&root), &id))).await
}

/// Set what agent `id` may use on this device. Returns it as kept.
#[tauri::command]
pub async fn agent_set_device(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    access: Access,
) -> CmdResult<Access> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    let workspaces = Workspaces::on(&app);
    commands::blocking("agent_set_device", move || set(&root, &id, access, &workspaces)).await
}

/// Keep what agent `id` of the workspace at `root` may use, as checked: no
/// folder that holds one of `workspaces` (or `root`) or is inside one.
pub(crate) fn set(root: &Path, id: &str, access: Access, workspaces: &Workspaces) -> CmdResult<Access> {
    let ws = Workspace::new(root);
    if !ws.agent_exists(id) {
        return Err("This agent isn't in the space any more.".into());
    }
    let kept = access.checked(&workspaces.and(root))?;
    write(&ws, id, &kept).map_err(|e| format!("Couldn't keep what the agent may use: {e}"))?;
    devlog::info(
        "agents",
        format!("Agent {id} may use {} folders here", kept.folders.len()),
    );
    Ok(kept)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ai::device::{Allow, Folder};
    use std::sync::Arc;

    fn space() -> (tempfile::TempDir, String) {
        let dir = tempfile::tempdir().unwrap();
        let git = Arc::new(crate::git::git());
        docsync::SyncEngine::init(
            git,
            dir.path(),
            docsync::SyncConfig::new("laptop"),
            Arc::new(docsync::SystemClock),
        )
        .unwrap();
        let id = Workspace::new(dir.path()).create_agent("Editor", "").unwrap();
        (dir, id)
    }

    #[test]
    fn before_anything_is_set_it_has_only_its_own_folder() {
        let (dir, id) = space();
        let ws = Workspace::new(dir.path());
        assert_eq!(read(&ws, &id), Access::default());
        let device = on_device(&ws, &id);
        assert!(device.access.is_default());
        assert_eq!(device.home, ws.agent_device_dir(&id).join(HOME));
    }

    #[test]
    fn what_is_set_is_kept_on_this_device() {
        let (dir, id) = space();
        let videos = tempfile::Builder::new().prefix("videos").tempdir().unwrap();
        let access = Access {
            commands: Allow::Ask,
            web: Allow::Always,
            folders: vec![Folder {
                path: videos.path().to_path_buf(),
                always: true,
            }],
        };
        let kept = set(dir.path(), &id, access, &Workspaces::default()).unwrap();
        let ws = Workspace::new(dir.path());
        assert_eq!(read(&ws, &id), kept);
        // Never synced: it's in the device's own folder.
        assert!(ws.agent_device_dir(&id).join(FILE).is_file());
        assert_eq!(on_device(&ws, &id).access, kept);
    }

    #[test]
    fn no_workspace_is_a_folder_to_give() {
        let (dir, id) = space();
        let (other, _) = space();
        let give = |path: &Path, workspaces: &Workspaces| {
            let access = Access {
                folders: vec![Folder {
                    path: path.to_path_buf(),
                    always: false,
                }],
                ..Access::default()
            };
            set(dir.path(), &id, access, workspaces)
        };
        // Its own, even when the app doesn't list it.
        std::fs::create_dir_all(dir.path().join(".docsync")).unwrap();
        let problem = give(&dir.path().join(".docsync"), &Workspaces::default()).unwrap_err();
        assert!(problem.contains("holds a workspace"), "{problem}");
        // Another on this device: neither it, nor what's in it, nor what holds it.
        let on_device = Workspaces::new([dir.path().to_path_buf(), other.path().to_path_buf()]);
        std::fs::create_dir_all(other.path().join("agents")).unwrap();
        for path in [
            other.path(),
            &other.path().join("agents"),
            other.path().parent().unwrap(),
        ] {
            let problem = give(path, &on_device).unwrap_err();
            assert!(problem.contains("holds a workspace"), "{problem}");
        }
        assert!(read(&Workspace::new(dir.path()), &id).folders.is_empty());
        assert!(set(dir.path(), "gone", Access::default(), &on_device).is_err());
    }
}
