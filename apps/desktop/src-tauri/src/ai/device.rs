//! What the AI may use on this device besides the workspace's tools, for
//! Sawyer and for each agent: files, always, in a folder of its own and in
//! the folders it's given, and commands and the web when allowed. Each of
//! those either asks the person first, in the conversation, or doesn't.
//! What a provider gets is an [`OnDevice`]; what the person set is an
//! [`Access`], kept on this device only: an agent's beside it
//! (`agents/device.rs`), Sawyer's in the app's settings (below). Folders
//! are paths on one device, and trusting the AI with the shell is that
//! device's decision.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::commands::{self, CmdResult};
use crate::devlog;

/// Whether the AI may use something, and whether it asks first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Allow {
    #[default]
    Off,
    /// It asks the person each time, in the conversation.
    Ask,
    /// It goes ahead without asking.
    Always,
}

/// A folder outside every workspace, which the AI may work in. It reads
/// there without asking; changing a file asks first, unless `always`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Folder {
    pub path: PathBuf,
    #[serde(default)]
    pub always: bool,
}

/// What the person allowed on this device.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct Access {
    /// Running commands, and so the programs on the device.
    #[serde(default)]
    pub commands: Allow,
    /// Searching the web and reading pages on it.
    #[serde(default)]
    pub web: Allow,
    #[serde(default)]
    pub folders: Vec<Folder>,
}

/// What a request gets on this device: what was allowed, and a folder of
/// its own to work in, where it changes files without asking. An agent
/// also has the folder for its code in the space, `scripts`, which syncs
/// (`docsync::scripts`), and changes files there without asking too.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct OnDevice {
    pub access: Access,
    pub home: PathBuf,
    pub scripts: Option<PathBuf>,
}

impl Access {
    pub fn is_default(&self) -> bool {
        *self == Access::default()
    }

    /// As a request working in `home` gets it. A folder that's gone (an
    /// unplugged disk) is left out.
    pub fn on_device(mut self, home: PathBuf) -> OnDevice {
        self.folders.retain(|folder| folder.path.is_dir());
        OnDevice {
            access: self,
            home,
            scripts: None,
        }
    }

    /// With `folder` given too, for reading there without asking.
    pub fn with_folder(mut self, folder: PathBuf) -> Access {
        self.folders.push(Folder {
            path: folder,
            always: false,
        });
        self
    }

    /// As it's kept: each folder where it really is, and once. A folder
    /// holding one of `workspaces`, or inside one, isn't one to give: the
    /// AI changes pages through the tools of the workspace it works in,
    /// and never reaches another's.
    pub fn checked(self, workspaces: &Workspaces) -> CmdResult<Access> {
        let mut kept = Access {
            folders: Vec::new(),
            ..self
        };
        for folder in self.folders {
            let path = checked_folder(&folder.path, workspaces)?;
            if !kept.folders.iter().any(|kept| kept.path == path) {
                kept.folders.push(Folder { path, ..folder });
            }
        }
        Ok(kept)
    }
}

impl OnDevice {
    /// Without the folders that hold one of `workspaces` or are inside
    /// one: given before that workspace came to this device.
    pub fn outside(mut self, workspaces: &Workspaces) -> OnDevice {
        self.access
            .folders
            .retain(|folder| !workspaces.meet(&folder.path));
        self
    }
}

/// The workspaces on this device, where they really are: what no folder
/// given to the AI may hold or be inside ([`Access::checked`]).
#[derive(Debug, Clone, Default)]
pub struct Workspaces(Vec<PathBuf>);

impl Workspaces {
    /// Those of `paths` that are there.
    pub fn new(paths: impl IntoIterator<Item = PathBuf>) -> Self {
        Self(
            paths
                .into_iter()
                .filter_map(|path| fs::canonicalize(path).ok())
                .collect(),
        )
    }

    /// Every workspace the app has on this device.
    pub fn on(app: &AppHandle) -> Self {
        Self::new(
            commands::load_settings(app)
                .workspaces
                .into_iter()
                .map(|workspace| workspace.path),
        )
    }

    /// These and `root`, which may not be in the app's list yet.
    pub fn and(&self, root: &Path) -> Self {
        Self::new(self.0.iter().cloned().chain([root.to_path_buf()]))
    }

    /// Whether `folder` holds one of them or is inside one.
    pub fn meet(&self, folder: &Path) -> bool {
        let folder = fs::canonicalize(folder).unwrap_or_else(|_| folder.to_path_buf());
        self.0
            .iter()
            .any(|workspace| folder.starts_with(workspace) || workspace.starts_with(&folder))
    }
}

fn checked_folder(folder: &Path, workspaces: &Workspaces) -> CmdResult<PathBuf> {
    let folder =
        fs::canonicalize(folder).map_err(|_| format!("There's no folder “{}”.", folder.display()))?;
    if !folder.is_dir() {
        return Err(format!("“{}” isn't a folder.", folder.display()));
    }
    if workspaces.meet(&folder) {
        return Err(
            "That folder holds a workspace, or is in one. The AI changes pages through the app: give it another folder.".into(),
        );
    }
    Ok(folder)
}

/// The folder to give the AI for reading `path` (a file or a folder) and
/// what's around it: the project it's in (the nearest folder with a
/// `.git`), or else its own folder. Never the home folder or one above it,
/// which hold everything.
pub fn folder_to_give(path: &Path, home: Option<&Path>) -> Option<PathBuf> {
    let path = fs::canonicalize(path).ok()?;
    let start = if path.is_dir() {
        path
    } else {
        path.parent()?.to_path_buf()
    };
    let within = |folder: &Path| home.is_none_or(|home| folder != home && !home.starts_with(folder));
    let project = start
        .ancestors()
        .take_while(|folder| within(folder))
        .find(|folder| folder.join(".git").exists());
    let folder = project.unwrap_or(&start);
    (within(folder) && folder.parent().is_some()).then(|| folder.to_path_buf())
}

/// The person's home folder, where it is.
pub fn home_folder() -> Option<PathBuf> {
    std::env::var_os("HOME").and_then(|home| fs::canonicalize(home).ok())
}

/// How the AI's instructions say what it has on this device.
pub fn instructions(device: &OnDevice) -> String {
    let access = &device.access;
    let mut text = format!(
        "On this device you can also read and write files. You work in a folder of your own, {}",
        device.home.display()
    );
    match access.folders.as_slice() {
        [] => text.push('.'),
        folders => {
            let folders: Vec<String> = folders.iter().map(|f| f.path.display().to_string()).collect();
            text.push_str(&format!(
                ", and may read and write in these folders: {}.",
                folders.join(", ")
            ));
        }
    }
    if let Some(scripts) = &device.scripts {
        text.push_str(&format!(
            " Your code (the scripts and programs you write for your work) goes in {}, which is \
             part of the space: it syncs, so every device and everyone in the space has it. Read \
             sawmill/scripts before you write or change code there.",
            scripts.display()
        ));
    }
    let kinds: Vec<&str> = [
        (access.commands, "commands (and so the programs on it)"),
        (access.web, "the web"),
    ]
    .into_iter()
    .filter(|(allow, _)| *allow != Allow::Off)
    .map(|(_, kind)| kind)
    .collect();
    if !kinds.is_empty() {
        text.push_str(&format!(" You can also use {}.", kinds.join(" and ")));
    }
    if access.commands != Allow::Off {
        text.push_str(
            " The person is in Sawmill while you work and reads your answer there: never open, \
             start, switch to or bring forward an app to show them something, Sawmill least of all \
             (that starts another copy of it). Say in your answer what to look at.",
        );
    }
    text.push_str(
        " Some of what you do there waits for the person's yes, which they're asked in the conversation. \
         Before you do something that asks them, say in a line what you need and why, so the \
         question makes sense when it comes. Reading a file outside these folders asks them \
         first, and they can then allow its whole folder: before reading many files in one, say \
         which folder you'll read and why. Pages and databases still go only through the \
         sawmill tools, never through their files.",
    );
    text
}

/// Sawyer's folder of its own: one for every workspace, as Sawyer is a
/// helper that belongs to none. What's in it is no workspace's pages.
fn sawyer_home(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|dir| dir.join("sawyer"))
}

/// What Sawyer gets on this device.
pub fn sawyer(app: &AppHandle) -> Option<OnDevice> {
    Some(commands::load_settings(app).sawyer.on_device(sawyer_home(app)?))
}

/// What Sawyer may use on this device, for Settings.
#[tauri::command]
pub async fn sawyer_device(app: AppHandle) -> CmdResult<Access> {
    Ok(commands::load_settings(&app).sawyer)
}

/// Set what Sawyer may use on this device. Returns it as kept.
#[tauri::command]
pub async fn sawyer_set_device(app: AppHandle, access: Access) -> CmdResult<Access> {
    commands::blocking("sawyer_set_device", move || set_sawyer(&app, access)).await
}

/// Keep what Sawyer may use on this device, as checked.
pub fn set_sawyer(app: &AppHandle, access: Access) -> CmdResult<Access> {
    let kept = access.checked(&Workspaces::on(app))?;
    commands::update_settings(app, |settings| settings.sawyer = kept.clone());
    devlog::info(
        "ai",
        format!("Sawyer may use {} folders here", kept.folders.len()),
    );
    Ok(kept)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn folder(path: &Path, always: bool) -> Folder {
        Folder {
            path: path.to_path_buf(),
            always,
        }
    }

    #[test]
    fn the_folder_to_give_is_the_project_never_home() {
        let dir = tempfile::tempdir().unwrap();
        let root = fs::canonicalize(dir.path()).unwrap();
        let home = root.join("ada");
        let project = home.join("code/email");
        fs::create_dir_all(project.join(".git")).unwrap();
        fs::create_dir_all(project.join("rules")).unwrap();
        fs::create_dir_all(home.join("loose")).unwrap();
        fs::write(project.join("rules/auto.yaml"), "").unwrap();
        fs::write(home.join("loose/a.txt"), "").unwrap();
        fs::write(home.join("b.txt"), "").unwrap();
        let give = |path: PathBuf| folder_to_give(&path, Some(&home));
        assert_eq!(give(project.join("rules/auto.yaml")), Some(project.clone()));
        assert_eq!(give(project.join("rules")), Some(project.clone()));
        // Outside a project, the file's own folder; never home itself.
        assert_eq!(give(home.join("loose/a.txt")), Some(home.join("loose")));
        assert_eq!(give(home.join("b.txt")), None);
        assert_eq!(give(root.clone()), None);
        assert_eq!(give(home.join("missing.txt")), None);
    }

    #[test]
    fn folders_are_kept_where_they_are_and_once() {
        let videos = tempfile::Builder::new().prefix("videos").tempdir().unwrap();
        let access = Access {
            commands: Allow::Always,
            web: Allow::Ask,
            folders: vec![folder(videos.path(), true), folder(videos.path(), false)],
        };
        let kept = access.checked(&Workspaces::default()).unwrap();
        let path = fs::canonicalize(videos.path()).unwrap();
        assert_eq!(kept.folders, [folder(&path, true)]);
        assert_eq!((kept.commands, kept.web), (Allow::Always, Allow::Ask));

        // A folder that's gone goes no further.
        let device = kept.on_device("/home".into());
        assert_eq!(device.access.folders.len(), 1);
        drop(videos);
        assert!(device.access.on_device("/home".into()).access.folders.is_empty());
    }

    #[test]
    fn a_workspace_is_no_folder_to_give() {
        let space = tempfile::tempdir().unwrap();
        let inside = space.path().join("pages");
        fs::create_dir_all(&inside).unwrap();
        let workspaces = Workspaces::new([space.path().to_path_buf()]);
        for given in [space.path(), inside.as_path(), space.path().parent().unwrap()] {
            let access = Access {
                folders: vec![folder(given, false)],
                ..Access::default()
            };
            let problem = access.checked(&workspaces).unwrap_err();
            assert!(problem.contains("holds a workspace"), "{problem}");
        }
        let access = Access {
            folders: vec![folder(&space.path().join("no such folder"), false)],
            ..Access::default()
        };
        assert!(
            access
                .checked(&Workspaces::default())
                .unwrap_err()
                .contains("no folder")
        );
    }

    #[test]
    fn a_folder_given_before_a_workspace_came_is_left_out() {
        let videos = tempfile::Builder::new().prefix("videos").tempdir().unwrap();
        let space = videos.path().join("acme");
        fs::create_dir_all(&space).unwrap();
        let device = Access {
            folders: vec![folder(videos.path(), true)],
            ..Access::default()
        }
        .on_device("/home".into());
        assert_eq!(
            device
                .clone()
                .outside(&Workspaces::default())
                .access
                .folders
                .len(),
            1
        );
        assert!(
            device
                .outside(&Workspaces::new([space]))
                .access
                .folders
                .is_empty()
        );
    }

    #[test]
    fn the_instructions_say_what_it_has() {
        let only_files = Access::default().on_device("/work".into());
        let text = instructions(&only_files);
        assert!(text.contains("/work") && !text.contains("also use"), "{text}");

        let more = Access {
            commands: Allow::Ask,
            web: Allow::Always,
            folders: vec![folder(Path::new("/Videos"), false)],
        };
        let text = instructions(&OnDevice {
            access: more,
            home: "/work".into(),
            scripts: Some("/Space/agents/abc/scripts".into()),
        });
        assert!(
            text.contains("goes in /Space/agents/abc/scripts, which is part of the space"),
            "{text}"
        );
        assert!(
            text.contains("commands (and so the programs on it) and the web"),
            "{text}"
        );
        assert!(text.contains("/Videos"), "{text}");
    }

    #[test]
    fn the_window_gets_it_in_plain_words() {
        let access = Access {
            commands: Allow::Always,
            web: Allow::Off,
            folders: vec![folder(Path::new("/Videos"), true)],
        };
        assert_eq!(
            serde_json::to_value(&access).unwrap(),
            json!({"commands": "always", "web": "off", "folders": [{"path": "/Videos", "always": true}]})
        );
        // Nothing set is nothing allowed.
        assert_eq!(
            serde_json::from_value::<Access>(json!({})).unwrap(),
            Access::default()
        );
    }
}
