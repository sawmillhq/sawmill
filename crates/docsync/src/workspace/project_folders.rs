//! Agents' folders become projects' (workspace format 7): what was called
//! an agent is a project, and the files say so.
//!
//! ```text
//! agents/<id>/agent.json               -> projects/<id>/project.json
//! agents/<id>/...                      -> projects/<id>/...
//! .docsync/agents/<id>/...             -> .docsync/projects/<id>/...   (this device's own)
//! pages/<id>/meta.json       "agent"   -> "project"
//! databases/<id>/schema.json "agent"   -> "project"
//! ```
//!
//! What names a project's folder follows: the links to it in the pages and
//! in the projects' notes, and the paths written out in a skill's text or
//! in a project's scripts (`agents/<id>/scripts/report.py`). Only a path
//! with the id of a project that's there is changed, so nothing else that
//! happens to say "agents/" is.
//!
//! A device still on the old format may have changed a file under
//! `agents/` before it saw the new one: the merge then brings that file
//! back. So a file found there is newer than its copy under `projects/`,
//! and takes its place.

use std::fs;
use std::path::Path;

use serde_json::{Map, Value};

use super::{Workspace, list_ids};
use crate::Result;
use crate::error::IoContext;
use crate::layout::{DATABASE_SCHEMA, DEVICE_DIR, LEGACY_AGENTS_DIR, PAGE_META, PROJECTS_DIR, TEMP_SUFFIX};
use crate::project::{LEGACY_AGENT_MANIFEST, PROJECT_MANIFEST, PROJECT_NOTES};
use crate::scripts::{MAX_SCRIPT_FILE, PROJECT_SCRIPTS, RUNTIME_DIRS};
use crate::skills::{LEGACY_PAGE_AGENT, PAGE_PROJECT};

impl Workspace {
    /// Move every agent's folder to `projects/`, and rename what names it
    /// (workspace format 7): see the module's documentation. Returns how
    /// many folders and files changed. Safe to run again, after a crash
    /// halfway, and on two devices at once: both write the same.
    pub fn move_agents_to_projects(&self) -> Result<usize> {
        let root = self.root();
        let mut changed = move_folders(&root.join(LEGACY_AGENTS_DIR), &root.join(PROJECTS_DIR))?;
        // This device's own, which is never committed.
        let device = root.join(DEVICE_DIR);
        move_folders(&device.join(LEGACY_AGENTS_DIR), &device.join(PROJECTS_DIR))?;
        changed += self.rename_agent_fields()?;
        // Only then: the texts are many, and nothing in them is old unless
        // something else was.
        if changed > 0 {
            changed += self.rename_agent_paths()?;
        }
        Ok(changed)
    }

    /// `agent` in a page's meta.json and in a database's schema.json
    /// becomes `project`. Returns how many files changed.
    fn rename_agent_fields(&self) -> Result<usize> {
        let rename = |fields: &mut Map<String, Value>| {
            if let Some(project) = fields.remove(LEGACY_PAGE_AGENT) {
                fields.entry(PAGE_PROJECT).or_insert(project);
            }
        };
        let mut files = Vec::new();
        for id in self.list_pages()? {
            files.push(self.page_dir(&id)?.join(PAGE_META));
        }
        for id in self.list_databases()? {
            files.push(self.database_dir(&id)?.join(DATABASE_SCHEMA));
        }
        let mut changed = 0;
        for file in files {
            if self
                .read_json(&file)
                .is_ok_and(|fields| fields.get(LEGACY_PAGE_AGENT).is_some())
            {
                self.update_json(&file, rename)?;
                changed += 1;
            }
        }
        Ok(changed)
    }

    /// `agents/<id>/` becomes `projects/<id>/` in every page's text, every
    /// project's notes and the text files of its scripts, for the projects
    /// that are there. Returns how many files changed.
    fn rename_agent_paths(&self) -> Result<usize> {
        let projects = self.list_projects()?;
        let renamed = |text: &str| -> Option<String> {
            if !text.contains(LEGACY_AGENTS_DIR) {
                return None;
            }
            let mut out = text.to_string();
            for id in &projects {
                out = out.replace(
                    &format!("{LEGACY_AGENTS_DIR}/{id}/"),
                    &format!("{PROJECTS_DIR}/{id}/"),
                );
            }
            (out != text).then_some(out)
        };
        let mut changed = 0;
        for page in self.list_pages()? {
            if let Some(body) = self.read_body(&page).ok().as_deref().and_then(renamed) {
                self.write_body(&page, &body)?;
                changed += 1;
            }
        }
        for project in &projects {
            let dir = self.project_dir(project)?;
            let mut files = vec![dir.join(PROJECT_NOTES)];
            script_files(&dir.join(PROJECT_SCRIPTS), &mut files)?;
            for file in files {
                // What isn't text is left as it is.
                if let Some(text) = fs::read_to_string(&file).ok().as_deref().and_then(renamed) {
                    self.write_file(&file, text.as_bytes())?;
                    changed += 1;
                }
            }
        }
        Ok(changed)
    }
}

/// Move each folder in `from` (`agents/`) to `to` (`projects/`), and name
/// its manifest as a project's. Returns how many folders changed.
fn move_folders(from: &Path, to: &Path) -> Result<usize> {
    let mut changed = 0;
    for id in folders_in(from)? {
        move_into(&from.join(&id), &to.join(&id))?;
        changed += 1;
    }
    // Gone when nothing else was in it.
    let _ = fs::remove_dir(from);
    // Apart from the move, which a crash may have come after.
    for id in list_ids(to, Some(LEGACY_AGENT_MANIFEST))? {
        let old = to.join(&id).join(LEGACY_AGENT_MANIFEST);
        fs::rename(&old, to.join(&id).join(PROJECT_MANIFEST)).at(&old)?;
        changed += 1;
    }
    Ok(changed)
}

/// The folders in `dir`, by name; none when it isn't there.
fn folders_in(dir: &Path) -> Result<Vec<String>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e).at(dir),
    };
    let mut names = Vec::new();
    for entry in entries {
        let entry = entry.at(dir)?;
        if entry.file_type().at(entry.path())?.is_dir() {
            names.push(entry.file_name().to_string_lossy().into_owned());
        }
    }
    names.sort();
    Ok(names)
}

/// Move folder `from` to `to`: as a whole when `to` isn't there, and
/// otherwise file by file, over what's there.
fn move_into(from: &Path, to: &Path) -> Result<()> {
    if !to.exists() {
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent).at(parent)?;
        }
        return fs::rename(from, to).at(from);
    }
    for entry in fs::read_dir(from).at(from)? {
        let entry = entry.at(from)?;
        let (path, dest) = (entry.path(), to.join(entry.file_name()));
        if entry.file_type().at(&path)?.is_dir() {
            move_into(&path, &dest)?;
        } else {
            fs::rename(&path, &dest).at(&path)?;
        }
    }
    fs::remove_dir(from).at(from)
}

/// The files of a project's scripts that can be its code: not its runtime
/// ([`RUNTIME_DIRS`]), not hidden, and no larger than what syncs.
fn script_files(dir: &Path, files: &mut Vec<std::path::PathBuf>) -> Result<()> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e).at(dir),
    };
    for entry in entries {
        let entry = entry.at(dir)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name.ends_with(TEMP_SUFFIX) {
            continue;
        }
        let path = entry.path();
        let kind = entry.file_type().at(&path)?;
        if kind.is_dir() {
            if !RUNTIME_DIRS.contains(&name.as_str()) {
                script_files(&path, files)?;
            }
        } else if kind.is_file() && entry.metadata().is_ok_and(|m| m.len() <= MAX_SCRIPT_FILE) {
            files.push(path);
        }
    }
    Ok(())
}
