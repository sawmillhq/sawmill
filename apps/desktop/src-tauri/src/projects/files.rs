//! A project's folder as developer mode shows it, on the Files tab of its
//! page (`docs/product-design.md`, "Developer mode"): what's in it, and a
//! file's text, read only. Its runtime folders (`docsync::scripts`) are
//! listed but not looked in, and a symlink is neither listed nor followed.

use std::fs;
use std::path::{Component, Path, PathBuf};

use docsync::Workspace;
use docsync::scripts::{MAX_SCRIPT_FILE, RUNTIME_DIRS};
use serde::Serialize;
use tauri::State;

use crate::commands::{self, AppState, CmdResult};

/// A file or folder in the project's folder.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// From the project's folder, with `/` between the parts.
    pub path: String,
    pub folder: bool,
    /// A folder of installed packages or build output, not looked in.
    pub runtime: bool,
    /// In bytes; 0 for a folder.
    pub size: u64,
}

/// A file's content, as the Files tab shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Content {
    Text {
        text: String,
    },
    /// Not text: an image, an archive.
    Binary,
    /// Larger than code is.
    TooLarge {
        size: u64,
    },
}

const GONE: &str = "This project isn't in the workspace any more.";

/// What's in project `id`'s folder: folders first, then files, each by name,
/// a folder's content right after it.
pub fn list(ws: &Workspace, id: &str) -> CmdResult<Vec<Entry>> {
    super::read(ws, id).ok_or(GONE)?;
    let mut entries = Vec::new();
    walk(&ws.project_dir(id).map_err(|_| GONE)?, "", &mut entries).map_err(|e| e.to_string())?;
    Ok(entries)
}

fn walk(dir: &Path, prefix: &str, entries: &mut Vec<Entry>) -> std::io::Result<()> {
    let mut found: Vec<(String, fs::FileType, u64)> = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_dir() || kind.is_file() {
            let size = if kind.is_file() {
                entry.metadata()?.len()
            } else {
                0
            };
            found.push((entry.file_name().to_string_lossy().into_owned(), kind, size));
        }
    }
    found.sort_by(|a, b| {
        b.1.is_dir()
            .cmp(&a.1.is_dir())
            .then_with(|| a.0.to_lowercase().cmp(&b.0.to_lowercase()))
    });
    for (name, kind, size) in found {
        let path = format!("{prefix}{name}");
        let runtime = kind.is_dir() && RUNTIME_DIRS.contains(&name.as_str());
        entries.push(Entry {
            path: path.clone(),
            folder: kind.is_dir(),
            runtime,
            size,
        });
        if kind.is_dir() && !runtime {
            walk(&dir.join(&name), &format!("{path}/"), entries)?;
        }
    }
    Ok(())
}

/// Where the file at `path` in project `id`'s folder is. The path comes from
/// the window: it must stay inside the folder, through no symlink, and name
/// a file.
fn locate(ws: &Workspace, id: &str, path: &str) -> CmdResult<PathBuf> {
    super::read(ws, id).ok_or(GONE)?;
    let relative = Path::new(path);
    if path.is_empty() || !relative.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err("That file isn't in the project's folder.".into());
    }
    let mut file: PathBuf = ws.project_dir(id).map_err(|_| GONE)?;
    for part in relative.components() {
        file.push(part);
        let kind = fs::symlink_metadata(&file).map_err(|_| "That file isn't there any more.")?;
        if kind.file_type().is_symlink() {
            return Err("That file isn't in the project's folder.".into());
        }
    }
    if !fs::metadata(&file).map_err(|e| e.to_string())?.is_file() {
        return Err("That's a folder, not a file.".into());
    }
    Ok(file)
}

/// The file at `path` in project `id`'s folder.
pub fn read(ws: &Workspace, id: &str, path: &str) -> CmdResult<Content> {
    let file = locate(ws, id, path)?;
    let meta = fs::metadata(&file).map_err(|e| e.to_string())?;
    if meta.len() > MAX_SCRIPT_FILE {
        return Ok(Content::TooLarge { size: meta.len() });
    }
    let bytes = fs::read(&file).map_err(|e| e.to_string())?;
    Ok(match String::from_utf8(bytes) {
        Ok(text) if !text.contains('\0') => Content::Text { text },
        _ => Content::Binary,
    })
}

/// Copy the file at `path` in project `id`'s folder to `dest`, where the
/// person chose to save it (the window's save dialog).
pub fn save(ws: &Workspace, id: &str, path: &str, dest: &Path) -> CmdResult<()> {
    let file = locate(ws, id, path)?;
    fs::copy(&file, dest).map_err(|e| e.to_string())?;
    Ok(())
}

/// What's in project `id`'s folder, for its files in the side pane.
#[tauri::command]
pub async fn project_files(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<Vec<Entry>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_files", move || list(&Workspace::new(&root), &id)).await
}

/// One file of project `id`'s folder, by its path there.
#[tauri::command]
pub async fn project_file(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    path: String,
) -> CmdResult<Content> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_file", move || read(&Workspace::new(&root), &id, &path)).await
}

/// Save a copy of one file of project `id`'s folder at `dest`.
#[tauri::command]
pub async fn project_file_save(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    path: String,
    dest: PathBuf,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_file_save", move || {
        save(&Workspace::new(&root), &id, &path, &dest)
    })
    .await
}

/// Show one file of project `id`'s folder in the system's file manager.
#[tauri::command]
pub async fn project_file_reveal(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    path: String,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_file_reveal", move || {
        let file = locate(&Workspace::new(&root), &id, &path)?;
        tauri_plugin_opener::reveal_item_in_dir(&file).map_err(|e| e.to_string())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project_with_files() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_project("Coach", "").unwrap();
        let home = ws.project_dir(&id).unwrap();
        fs::create_dir_all(home.join("scripts/fetch/node_modules/left-pad")).unwrap();
        fs::write(home.join("scripts/fetch/main.py"), "print('hi')\n").unwrap();
        fs::write(home.join("scripts/fetch/node_modules/left-pad/index.js"), "").unwrap();
        fs::write(home.join("scripts/logo.png"), [0x89, b'P', b'N', b'G', 0, 1]).unwrap();
        fs::write(
            home.join("scripts/big.csv"),
            vec![b'a'; MAX_SCRIPT_FILE as usize + 1],
        )
        .unwrap();
        (dir, ws, id)
    }

    #[test]
    fn lists_the_folder_without_looking_in_runtime_folders() {
        let (_dir, ws, id) = project_with_files();
        let paths: Vec<(String, bool)> = list(&ws, &id)
            .unwrap()
            .into_iter()
            .map(|e| (e.path, e.runtime))
            .collect();
        let expected = [
            ("scripts", false),
            ("scripts/fetch", false),
            ("scripts/fetch/node_modules", true),
            ("scripts/fetch/main.py", false),
            ("scripts/big.csv", false),
            ("scripts/logo.png", false),
            ("project.json", false),
        ];
        let expected: Vec<(String, bool)> = expected.iter().map(|(p, r)| (p.to_string(), *r)).collect();
        assert_eq!(paths, expected);
    }

    #[test]
    fn reads_text_and_says_what_it_cant_show() {
        let (_dir, ws, id) = project_with_files();
        assert_eq!(
            read(&ws, &id, "scripts/fetch/main.py").unwrap(),
            Content::Text {
                text: "print('hi')\n".into()
            }
        );
        assert_eq!(read(&ws, &id, "scripts/logo.png").unwrap(), Content::Binary);
        assert_eq!(
            read(&ws, &id, "scripts/big.csv").unwrap(),
            Content::TooLarge {
                size: MAX_SCRIPT_FILE + 1
            }
        );
        assert!(read(&ws, &id, "scripts").is_err());
        assert!(read(&ws, "nobody", "project.json").is_err());
    }

    #[test]
    fn saves_a_copy_of_a_file_only_from_the_folder() {
        let (dir, ws, id) = project_with_files();
        let dest = dir.path().join("copy.py");
        save(&ws, &id, "scripts/fetch/main.py", &dest).unwrap();
        assert_eq!(fs::read_to_string(&dest).unwrap(), "print('hi')\n");
        assert!(save(&ws, &id, "../../copy.py", &dir.path().join("again.py")).is_err());
        assert!(save(&ws, &id, "scripts", &dir.path().join("folder")).is_err());
    }

    #[test]
    fn reads_nothing_outside_the_projects_folder() {
        let (dir, ws, id) = project_with_files();
        fs::write(dir.path().join("secret.txt"), "no").unwrap();
        for path in [
            "../../secret.txt",
            "/etc/hosts",
            "scripts/../../../secret.txt",
            "",
        ] {
            assert!(read(&ws, &id, path).is_err(), "{path}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(
                dir.path().join("secret.txt"),
                ws.project_dir(&id).unwrap().join("link.txt"),
            )
            .unwrap();
            std::os::unix::fs::symlink(dir.path(), ws.project_dir(&id).unwrap().join("outside")).unwrap();
            assert!(read(&ws, &id, "link.txt").is_err());
            assert!(read(&ws, &id, "outside/secret.txt").is_err());
            assert!(
                !list(&ws, &id)
                    .unwrap()
                    .iter()
                    .any(|e| e.path == "link.txt" || e.path == "outside")
            );
        }
    }
}
