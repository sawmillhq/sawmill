//! The Trash: what was deleted and can be brought back.
//!
//! Nothing is moved anywhere when something is deleted: its folder goes,
//! and the history keeps it. The Trash is read from the history, as the
//! commits that deleted a page's `meta.json`, a database's `schema.json`,
//! a folder's `folder.json`, a project's `project.json` or (before skills were pages) a skill's
//! `SKILL.md`, newest first, leaving out what's back (restored
//! here, or kept by a merge with an edit from another device). So whatever
//! deleted it (the app, an agent, another program, a device that synced) and
//! however long ago, it's there.
//!
//! The history has a project as it was kept then: before workspace format
//! 7 as `agents/<id>/agent.json`. One deleted then is read and brought
//! back from there, and comes back as a project
//! ([`Workspace::move_agents_to_projects`]); the move itself deleted
//! nothing, so a project that's there under `projects/` isn't listed.
//!
//! What one commit deleted together is one item: a page with the pages
//! inside it, and with the databases they showed and those databases' rows.
//! A row goes with the pages under it, wherever it goes.
//! A folder of pages is an item with the top-level pages that named it and
//! everything that goes with them.
//! A project is an item with its folder (notes, runs, Inbox items), its
//! skills with the pages under them, and its own databases. A database
//! deleted on its own is an item with its rows, a row deleted from its
//! database an item with the pages under it, and so is each skill of a project that's still there,
//! with the pages under it.
//!
//! "Delete forever" can't take anything out of the history, so it only takes
//! the item out of the Trash, on every device: [`layout::TRASH_FILE`] lists
//! what was, by [`Deleted::key`].

use std::collections::{HashMap, HashSet};
use std::path::Path;

use serde_json::{Value, json};

use crate::folders::page_folder;
use crate::git::{GitBackend, Oid};
use crate::layout::{
    self, DATABASE_SCHEMA, DATABASES_DIR, FOLDER_FILE, FOLDERS_DIR, LEGACY_AGENTS_DIR, PAGE_META, PAGES_DIR,
    PROJECTS_DIR,
};
use crate::project::{LEGACY_AGENT_MANIFEST, PROJECT_MANIFEST, PROJECT_SKILLS, Project, SKILL_FILE};
use crate::skills::{page_project, project_of};
use crate::workspace::{legacy_skill, page_icon, page_name, row_database};
use crate::{Error, Result, Workspace};

/// The field of [`layout::TRASH_FILE`] that lists what was deleted forever:
/// `{"<key>": <when, in ms>}`.
const FORGOTTEN: &str = "forgotten";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeletedKind {
    Page,
    /// A page that showed a database.
    DatabasePage,
    /// A database's row, deleted from it.
    Row,
    /// A database deleted on its own, with its rows.
    Database,
    Skill,
    /// A project, with its own databases.
    Project,
    /// A folder of pages, with the pages that were in it.
    Folder,
}

/// One item in the Trash.
#[derive(Debug, Clone, PartialEq)]
pub struct Deleted {
    /// What names it: the commit that deleted it and its folder,
    /// `<commit>:<folder>`.
    pub key: String,
    pub kind: DeletedKind,
    /// A page's, database's, skill's or project's id.
    pub id: String,
    /// What it was in: a page's parent page, a row's database, a skill's
    /// project.
    pub parent: Option<String>,
    pub title: String,
    /// An emoji or a named icon; an image of its own isn't kept.
    pub icon: Option<String>,
    /// When it was deleted, in seconds since the epoch.
    pub time: i64,
    /// Who deleted it: a person, an agent, or a device.
    pub by: String,
    /// The folders it brings back, its own first: the pages inside it, the
    /// databases they (or a project) had, their rows.
    pub folders: Vec<String>,
}

/// What a commit deleted, waiting to be grouped into items.
struct Gone {
    folder: String,
    /// Its `meta.json`, `schema.json`, `project.json` or `SKILL.md` as it was.
    content: Vec<u8>,
}

/// What's in the Trash at `head`, the last deleted first.
pub(crate) fn list(git: &dyn GitBackend, root: &Path, head: &Oid) -> Result<Vec<Deleted>> {
    let pathspecs = [
        format!(":(glob){PAGES_DIR}/*/{PAGE_META}"),
        format!(":(glob){DATABASES_DIR}/*/{DATABASE_SCHEMA}"),
        format!(":(glob){PROJECTS_DIR}/*/{PROJECT_MANIFEST}"),
        format!(":(glob){FOLDERS_DIR}/*/{FOLDER_FILE}"),
        // As the history has them from before workspace format 7, when
        // skills weren't pages yet either.
        format!(":(glob){LEGACY_AGENTS_DIR}/*/{LEGACY_AGENT_MANIFEST}"),
        format!(":(glob){LEGACY_AGENTS_DIR}/*/{PROJECT_SKILLS}/*/{SKILL_FILE}"),
    ];
    let pathspecs: Vec<&str> = pathspecs.iter().map(String::as_str).collect();
    let deletions = git.deletions(root, head, &pathspecs)?;

    // Each folder once, at its last deletion, if it's still gone.
    let mut seen = HashSet::new();
    let mut commits = Vec::new();
    let mut blobs = Vec::new();
    for deletion in deletions {
        // What was cleared as finished is gone from the app (crate::keep).
        if deletion.commit.summary == crate::keep::CLEARED {
            continue;
        }
        let mut files = Vec::new();
        for (path, blob) in deletion.files {
            let Some((folder, _)) = path.rsplit_once('/') else {
                continue;
            };
            // Where it is now, which for a project isn't where it was.
            let now = current(&path);
            let now_folder = now.rsplit_once('/').map_or("", |(folder, _)| folder);
            if seen.insert(now_folder.to_string()) && !root.join(&now).exists() {
                files.push(folder.to_string());
                blobs.push(blob);
            }
        }
        if !files.is_empty() {
            commits.push((deletion.commit, files));
        }
    }
    let mut contents = git.read_blobs(root, &blobs)?.into_iter();

    let forgotten = forgotten(root);
    let ws = Workspace::new(root);
    let mut items = Vec::new();
    for (commit, folders) in commits {
        let gone: Vec<Gone> = folders
            .into_iter()
            .map(|folder| Gone {
                folder,
                content: contents.next().unwrap_or_default(),
            })
            .collect();
        for mut item in group(&ws, gone) {
            item.key = format!("{}:{}", commit.oid, item.folders[0]);
            item.time = commit.time;
            item.by = commit.author.clone();
            if !forgotten.contains(&item.key) {
                items.push(item);
            }
        }
    }
    Ok(items)
}

/// Where a file the history has is now: a project's from before workspace
/// format 7 (`agents/<id>/agent.json`) under `projects/`, anything else
/// where it was.
fn current(path: &str) -> String {
    let Some(rest) = path
        .strip_prefix(LEGACY_AGENTS_DIR)
        .filter(|rest| rest.starts_with('/'))
    else {
        return path.to_string();
    };
    let rest = match rest.strip_suffix(LEGACY_AGENT_MANIFEST) {
        // Only the project's own, not a file of that name deeper in it.
        Some(dir) if dir.matches('/').count() == 2 => format!("{dir}{PROJECT_MANIFEST}"),
        _ => rest.to_string(),
    };
    format!("{PROJECTS_DIR}{rest}")
}

/// What one commit deleted, as items: see the module's documentation.
fn group(ws: &Workspace, gone: Vec<Gone>) -> Vec<Deleted> {
    let mut pages: Vec<(String, Value)> = Vec::new();
    let mut rows: Vec<(String, Value)> = Vec::new();
    let mut databases: Vec<(String, Value)> = Vec::new();
    let mut skills: Vec<(String, String, String)> = Vec::new();
    // Each with its folder as the history has it.
    let mut projects: Vec<(String, String, Value)> = Vec::new();
    let mut folders_gone: Vec<(String, Value)> = Vec::new();
    for Gone { folder, content } in gone {
        let mut parts = folder.split('/');
        match (parts.next(), parts.next(), parts.next(), parts.next()) {
            (Some(PAGES_DIR), Some(id), None, None) => {
                let meta: Value = serde_json::from_slice(&content).unwrap_or_default();
                if row_database(&meta).is_some() {
                    rows.push((id.to_string(), meta));
                } else {
                    pages.push((id.to_string(), meta));
                }
            }
            (Some(DATABASES_DIR), Some(id), None, None) => {
                databases.push((
                    id.to_string(),
                    serde_json::from_slice(&content).unwrap_or_default(),
                ));
            }
            (Some(FOLDERS_DIR), Some(id), None, None) => {
                folders_gone.push((
                    id.to_string(),
                    serde_json::from_slice(&content).unwrap_or_default(),
                ));
            }
            (Some(PROJECTS_DIR | LEGACY_AGENTS_DIR), Some(id), None, None) => {
                projects.push((
                    folder.clone(),
                    id.to_string(),
                    serde_json::from_slice(&content).unwrap_or_default(),
                ));
            }
            (Some(LEGACY_AGENTS_DIR), Some(project), Some(PROJECT_SKILLS), Some(id)) => {
                skills.push((
                    project.to_string(),
                    id.to_string(),
                    String::from_utf8_lossy(&content).into(),
                ));
            }
            _ => {}
        }
    }

    let parent_of = |meta: &Value| meta["parent"].as_str().map(str::to_string);
    let index: HashMap<&str, usize> = pages
        .iter()
        .enumerate()
        .map(|(i, (id, _))| (id.as_str(), i))
        .collect();
    let mut children: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, (_, meta)) in pages.iter().enumerate() {
        if let Some(parent) = parent_of(meta) {
            children.entry(parent).or_default().push(i);
        }
    }
    let mut claimed_databases = HashSet::new();
    let mut claimed_rows = HashSet::new();
    let mut placed = HashSet::new();
    // A page with the pages inside it that went too, each once.
    let with_pages = |head: usize, folders: &mut Vec<String>, placed: &mut HashSet<usize>| {
        let mut stack = vec![head];
        let mut heads = Vec::new();
        while let Some(i) = stack.pop() {
            if !placed.insert(i) {
                continue;
            }
            heads.push(i);
            folders.push(format!("{PAGES_DIR}/{}", pages[i].0));
            stack.extend(children.get(&pages[i].0).into_iter().flatten().rev());
        }
        heads
    };
    // A row with the pages under it that went too.
    let with_row = |row: &str, folders: &mut Vec<String>, placed: &mut HashSet<usize>| {
        folders.push(format!("{PAGES_DIR}/{row}"));
        for &i in children.get(row).into_iter().flatten() {
            with_pages(i, folders, placed);
        }
    };
    // A database with the rows of it that went too.
    let with_rows = |db: &str,
                     folders: &mut Vec<String>,
                     claimed_rows: &mut HashSet<String>,
                     placed: &mut HashSet<usize>| {
        folders.push(format!("{DATABASES_DIR}/{db}"));
        for (row, meta) in &rows {
            if row_database(meta) == Some(db) && claimed_rows.insert(row.clone()) {
                with_row(row, folders, placed);
            }
        }
    };
    // The pages under a row that went too, at any depth: they go with that row.
    let mut under_rows = HashSet::new();
    let mut stack: Vec<usize> = rows
        .iter()
        .flat_map(|(row, _)| children.get(row).into_iter().flatten().copied())
        .collect();
    while let Some(i) = stack.pop() {
        if under_rows.insert(i) {
            stack.extend(children.get(&pages[i].0).into_iter().flatten());
        }
    }
    let under_deleted_row = |i: &usize| under_rows.contains(i);

    let mut items = Vec::new();
    for (folder, id, manifest) in &projects {
        let mut folders = vec![folder.clone()];
        for (i, (_, meta)) in pages.iter().enumerate() {
            if page_project(meta) == Some(id.as_str()) {
                with_pages(i, &mut folders, &mut placed);
            }
        }
        for (db, schema) in &databases {
            if project_of(schema) == Some(id.as_str()) && claimed_databases.insert(db.clone()) {
                with_rows(db, &mut folders, &mut claimed_rows, &mut placed);
            }
        }
        let project = Project::from_json(id, manifest);
        items.push(Deleted {
            icon: project.icon.filter(|icon| !icon.starts_with(layout::PAGE_ASSETS)),
            ..item(
                DeletedKind::Project,
                id,
                None,
                &project.name,
                &Value::Null,
                folders,
            )
        });
    }
    // A folder with the top-level pages that named it, and what goes with
    // each: the pages inside, the databases they showed.
    for (id, folder) in &folders_gone {
        let mut folders = vec![format!("{FOLDERS_DIR}/{id}")];
        for (i, (_, meta)) in pages.iter().enumerate() {
            if parent_of(meta).is_none() && page_folder(meta) == Some(id.as_str()) {
                for i in with_pages(i, &mut folders, &mut placed) {
                    if let Some(db) = pages[i].1["database"]["id"].as_str()
                        && databases.iter().any(|(id, _)| id == db)
                        && claimed_databases.insert(db.to_string())
                    {
                        with_rows(db, &mut folders, &mut claimed_rows, &mut placed);
                    }
                }
            }
        }
        let name = folder["name"].as_str().unwrap_or_default();
        items.push(item(DeletedKind::Folder, id, None, name, folder, folders));
    }
    // The pages whose parent stayed head an item each, with those inside
    // them; then any left, which can only be in a loop of parents (a hand
    // edit).
    let outside = (0..pages.len()).filter(|i| {
        !under_deleted_row(i) && parent_of(&pages[*i].1).is_none_or(|p| !index.contains_key(p.as_str()))
    });
    for head in outside.chain((0..pages.len()).filter(|i| !under_deleted_row(i))) {
        let mut folders = Vec::new();
        for i in with_pages(head, &mut folders, &mut placed) {
            if let Some(db) = pages[i].1["database"]["id"].as_str()
                && databases.iter().any(|(id, _)| id == db)
                && claimed_databases.insert(db.to_string())
            {
                with_rows(db, &mut folders, &mut claimed_rows, &mut placed);
            }
        }
        if folders.is_empty() {
            continue;
        }
        let (id, meta) = &pages[head];
        let is_database = meta.get("database").is_some_and(Value::is_object);
        let (kind, parent) = match page_project(meta) {
            // Its project is gone, so it comes back with its project, if at all.
            Some(project) if !ws.project_exists(project) => continue,
            Some(project) => (DeletedKind::Skill, Some(project.to_string())),
            None if is_database => (DeletedKind::DatabasePage, parent_of(meta)),
            None => (DeletedKind::Page, parent_of(meta)),
        };
        items.push(item(kind, id, parent, page_name(meta), meta, folders));
    }
    for (id, schema) in &databases {
        if claimed_databases.contains(id) {
            continue;
        }
        let mut folders = Vec::new();
        with_rows(id, &mut folders, &mut claimed_rows, &mut placed);
        let name = schema["name"].as_str().unwrap_or_default();
        items.push(item(DeletedKind::Database, id, None, name, &Value::Null, folders));
    }
    for (id, meta) in &rows {
        if claimed_rows.contains(id) {
            continue;
        }
        let db = row_database(meta).map(str::to_string);
        let mut folders = Vec::new();
        with_row(id, &mut folders, &mut placed);
        items.push(item(DeletedKind::Row, id, db, page_name(meta), meta, folders));
    }
    for (project, id, markdown) in &skills {
        // Its project is gone, so it comes back with its project, if at all.
        if !ws.project_exists(project) {
            continue;
        }
        let (title, _) = legacy_skill(id, markdown);
        let folder = format!("{LEGACY_AGENTS_DIR}/{project}/{PROJECT_SKILLS}/{id}");
        items.push(item(
            DeletedKind::Skill,
            id,
            Some(project.clone()),
            &title,
            &Value::Null,
            vec![folder],
        ));
    }
    items
}

fn item(
    kind: DeletedKind,
    id: &str,
    parent: Option<String>,
    title: &str,
    meta: &Value,
    folders: Vec<String>,
) -> Deleted {
    Deleted {
        key: String::new(),
        kind,
        id: id.to_string(),
        parent,
        title: title.to_string(),
        icon: page_icon(meta)
            .filter(|icon| !icon.starts_with(layout::PAGE_ASSETS))
            .map(str::to_string),
        time: 0,
        by: String::new(),
        folders,
    }
}

/// Bring back `item`'s folders as they were before `commit` deleted them,
/// all but those that are back already. A page whose parent is gone comes
/// back at the top level.
pub(crate) fn restore(git: &dyn GitBackend, root: &Path, item: &Deleted) -> Result<()> {
    let commit = item
        .key
        .split_once(':')
        .map(|(commit, _)| commit)
        .unwrap_or_default();
    let before = git
        .resolve(root, &format!("{commit}^"))?
        .ok_or_else(|| Error::InvalidState(format!("commit {commit} has no parent")))?;
    let mut files = Vec::new();
    for folder in &item.folders {
        if !root.join(folder).exists() {
            files.extend(git.list_tree(root, &before, Some(folder))?);
        }
    }
    // Symlinks stay out: what they point at isn't the workspace's.
    files.retain(|file| file.mode != "120000");
    let oids: Vec<Oid> = files.iter().map(|file| file.oid.clone()).collect();
    let ws = Workspace::new(root);
    for (file, bytes) in files.iter().zip(git.read_blobs(root, &oids)?) {
        let path = root.join(&file.path);
        ws.write_file(&path, &bytes)?;
        #[cfg(unix)]
        if file.mode == "100755" {
            use crate::error::IoContext;
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).at(&path)?;
        }
    }
    if matches!(item.kind, DeletedKind::Page | DeletedKind::DatabasePage)
        && item
            .parent
            .as_deref()
            .is_some_and(|parent| !ws.page_exists(parent))
    {
        let meta = ws.page_dir(&item.id)?.join(PAGE_META);
        ws.update_json(&meta, |meta| {
            meta.insert("parent".into(), Value::Null);
            meta.remove("position");
        })?;
    }
    Ok(())
}

/// The keys of what was deleted forever.
fn forgotten(root: &Path) -> HashSet<String> {
    Workspace::new(root)
        .read_json(&root.join(layout::TRASH_FILE))
        .ok()
        .and_then(|trash| {
            trash
                .get(FORGOTTEN)?
                .as_object()
                .map(|keys| keys.keys().cloned().collect())
        })
        .unwrap_or_default()
}

impl Workspace {
    /// Take items out of the Trash for good, on every device, by their
    /// [`Deleted::key`]. `now` is in milliseconds.
    pub fn forget_deleted(&self, keys: &[String], now: i64) -> Result<()> {
        let path = self.root().join(layout::TRASH_FILE);
        if !path.exists() {
            self.write_json(&path, &json!({ FORGOTTEN: {} }))?;
        }
        self.update_json(&path, |trash| {
            let forgotten = trash.entry(FORGOTTEN).or_insert_with(|| json!({}));
            if !forgotten.is_object() {
                *forgotten = json!({});
            }
            let forgotten = forgotten.as_object_mut().expect("object");
            for key in keys {
                forgotten.insert(key.clone(), now.into());
            }
        })
    }
}
