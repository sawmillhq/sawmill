use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use serde_json::json;

use crate::error::IoContext;
use crate::git::{GitBackend, Oid, Signature, TreeEdit};
use crate::text_merge::{VersionLabel, Writer};
use crate::trash::{self, Deleted};
use crate::{Clock, Error, Result, Workspace, conflicts, json_merge, layout, scripts, text_merge};

mod packs;
mod remote;
mod sync;

pub use remote::{DEVICE_REFS, RemoteCheck, RemoteLayout, prepare_folder_remote};
pub use sync::SyncReport;

/// Label for the on-disk side when [`SyncEngine::write_page_body`] merges.
pub const OTHER_CHANGES_LABEL: &str = "Changed elsewhere";

/// The newest workspace format this version reads and writes: the
/// `"format"` field of `workspace.json` (a workspace without one is format
/// 1). A change to the files that older versions would misread raises it,
/// with a migration. A version that finds a newer format refuses to open,
/// clone or merge it ([`Error::NewerFormat`]) rather than damage it.
///
/// - 1: the first format.
/// - 2: database rows are pages (`pages/<row>/`), no longer files in their
///   database's folder. Workspaces are moved when opened, joined or synced
///   ([`crate::Workspace::move_rows_into_pages`]).
/// - 3: a page's name is its meta.json's `name`, no longer `title`
///   ([`crate::Workspace::rename_title_fields`]), and every database has a
///   title column, whose cell is the row page's `name` rather than a
///   property ([`crate::Workspace::give_databases_titles`]).
/// - 4: an agent's skills are pages that name it in their meta.json's
///   `agent` (see [`crate::skills`]), no longer `skills/<id>/SKILL.md` in
///   its folder ([`crate::Workspace::move_skills_into_pages`]).
/// - 5: pages are in folders (see [`crate::folders`]): `folders/<id>/`, and
///   a top-level page's meta.json names its folder. A workspace gets a
///   first folder holding every page
///   ([`crate::Workspace::give_pages_a_folder`]).
/// - 6: a task has a checklist and names its project (see
///   [`crate::tasks`]), where it had steps, each a person's or an agent's
///   ([`crate::Workspace::turn_steps_into_checklists`]).
/// - 7: what was an agent is a project: `projects/<id>/project.json`,
///   and a skill's page and a project's table name it in `project`, where
///   they were `agents/<id>/agent.json` and `agent`
///   ([`crate::Workspace::move_agents_to_projects`]).
/// - 8: a task's checklist is the to-do items in its page's text (see
///   [`crate::todos`]), no longer a field of its meta.json
///   ([`crate::Workspace::move_checklists_into_pages`]).
pub const WORKSPACE_FORMAT: u32 = 8;

/// How a workspace's first commit names its id: a line of its message.
const ROOT_ID_PREFIX: &str = "Workspace ";

/// The commit trailer that records who made a commit by their
/// [`Person::id`]: `Person-Id: 3f9a1c2b5e6d7f80`.
pub const PERSON_ID_TRAILER: &str = "Person-Id";

/// Who is using this device, as new commits record them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Person {
    /// Shown with their edits, e.g. in conflict blocks.
    pub name: String,
    /// The commit author's email.
    pub email: String,
    /// What tells them apart from others with the same name. Ours, not a
    /// Git host's: the app decides it (see the desktop app's `session/`).
    /// Recorded in every commit they make as a [`PERSON_ID_TRAILER`], and
    /// read back from there when a merge labels a conflict block.
    pub id: Option<String>,
}

impl Person {
    /// An AI agent, or another program that writes for someone: its commits
    /// are by `name` at an address no person has ([`layout::agent_email`]),
    /// so the history tells them from a person's.
    pub fn agent(name: &str) -> Self {
        Self {
            name: name.to_string(),
            email: layout::agent_email(name),
            id: None,
        }
    }

    /// One of the workspace's agents, by its name and id: its commits carry
    /// the id as a person's do, so its edits show like anyone's, under the
    /// name its agent.json has then (see [`crate::people`]).
    pub fn workspace_agent(name: &str, id: &str) -> Self {
        Self {
            id: Some(id.to_string()),
            ..Self::agent(name)
        }
    }
}

/// The workspace while [`SyncEngine::edit`] holds the sync lock.
pub struct Editing<'a> {
    engine: &'a SyncEngine,
    workspace: Workspace,
}

impl Editing<'_> {
    pub fn workspace(&self) -> &Workspace {
        &self.workspace
    }

    /// [`SyncEngine::restore_deleted`], inside the edit.
    pub fn restore_deleted(&self, key: &str) -> Result<Deleted> {
        self.engine.restore_deleted_locked(key)
    }

    /// [`SyncEngine::write_page_body`], inside the edit.
    pub fn write_page_body(&self, id: &str, base: &str, body: &str) -> Result<PageWrite> {
        self.engine.write_page_body_locked(id, base, body)
    }
}

/// Settings for one device's copy of a workspace.
#[derive(Debug, Clone)]
pub struct SyncConfig {
    pub remote: String,
    pub branch: String,
    pub layout: RemoteLayout,
    /// Shown in conflict blocks and conflict-copy names, e.g. "Arjan's
    /// MacBook", and recorded in every commit. The name to start with: see
    /// [`SyncEngine::set_device_name`].
    pub device_name: String,
    /// What tells this device apart from others with the same name, and
    /// stays when it's renamed: the desktop app's id for its install.
    /// Recorded in every commit and conflict block, so a version can be
    /// matched to the device it came from. Not the [`RemoteLayout`]'s
    /// device id, which is per copy of a workspace.
    pub device_id: Option<String>,
    /// How many fetch/merge/push rounds to try before giving up when other
    /// devices keep pushing in between.
    pub max_attempts: u32,
    /// Git lock files older than this are assumed to be left behind by a
    /// crashed process and are removed.
    pub stale_lock_age: Duration,
    /// A folder remote with more packs than this has its smallest combined
    /// (sync-design.md, "Combining packs").
    pub pack_limit: usize,
    /// How long the packs a combined pack replaces stay in a folder remote,
    /// for devices still downloading it.
    pub pack_grace: Duration,
}

impl SyncConfig {
    pub fn new(device_name: impl Into<String>) -> Self {
        Self {
            remote: "origin".into(),
            branch: "main".into(),
            layout: RemoteLayout::SharedBranch,
            device_name: device_name.into(),
            device_id: None,
            max_attempts: 8,
            stale_lock_age: Duration::from_secs(60),
            pack_limit: 50,
            pack_grace: Duration::from_secs(3 * 24 * 60 * 60),
        }
    }
}

/// What [`SyncEngine::write_page_body`] wrote, and the same for an agent's
/// skill or notes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PageWrite {
    /// The page was unchanged on disk, so `body` was written as given.
    Written,
    /// The page changed on disk since `base` (a sync, an AI agent or another
    /// program). Both sets of changes were merged, and `body` is what was
    /// written. Lines both sides changed are in `conflicts` conflict blocks.
    Merged { body: String, conflicts: u32 },
    /// The page no longer exists (a sync deleted it), so nothing was written.
    PageGone,
}

/// Synchronizes a workspace directory with a git remote.
///
/// All methods are safe to call from several processes at once (for example
/// the desktop app and an MCP server): they serialize on a lock file.
pub struct SyncEngine {
    git: Arc<dyn GitBackend>,
    root: PathBuf,
    config: SyncConfig,
    clock: Arc<dyn Clock>,
    /// Starts as the config's; see [`SyncEngine::set_device_name`].
    device_name: std::sync::Mutex<String>,
    /// Name and email of the person signed in on this device, if anyone;
    /// see [`SyncEngine::set_person`].
    person: std::sync::Mutex<Option<Person>>,
    /// Starts as the config's; see [`SyncEngine::set_remote_layout`].
    layout: std::sync::Mutex<RemoteLayout>,
    /// The commit the last upgrade left the branch at: from there the
    /// upgrade has nothing to do (see [`SyncEngine::sync`]).
    upgraded: std::sync::Mutex<Option<Oid>>,
}

impl SyncEngine {
    fn new(git: Arc<dyn GitBackend>, root: PathBuf, config: SyncConfig, clock: Arc<dyn Clock>) -> Self {
        let device_name = config.device_name.clone();
        let layout = config.layout.clone();
        Self {
            git,
            root,
            config,
            clock,
            device_name: std::sync::Mutex::new(device_name),
            person: std::sync::Mutex::new(None),
            layout: std::sync::Mutex::new(layout),
            upgraded: std::sync::Mutex::new(None),
        }
    }

    /// Create an empty folder remote at `dir`, e.g. `~/Dropbox/Notes.docsync`,
    /// for workspaces with [`RemoteLayout::DeviceRefs`].
    pub fn create_folder_remote(git: &dyn GitBackend, dir: &Path) -> Result<()> {
        if dir.exists() && fs::read_dir(dir).at(dir)?.next().is_some() {
            return Err(Error::InvalidState(format!("{} isn't empty", dir.display())));
        }
        git.init_folder_remote(dir)
    }

    /// Create a new, empty workspace at `root`.
    pub fn init(
        git: Arc<dyn GitBackend>,
        root: impl Into<PathBuf>,
        config: SyncConfig,
        clock: Arc<dyn Clock>,
    ) -> Result<Self> {
        let root = root.into();
        fs::create_dir_all(&root).at(&root)?;
        git.init(&root, &config.branch)?;
        let engine = Self::new(git, root, config, clock);
        engine.start_workspace()?;
        Ok(engine)
    }

    /// Set up a workspace at `root` that syncs with `url`. If the remote is
    /// empty, a new workspace is created and published on the next sync.
    pub fn clone_remote(
        git: Arc<dyn GitBackend>,
        url: &str,
        root: impl Into<PathBuf>,
        config: SyncConfig,
        clock: Arc<dyn Clock>,
    ) -> Result<Self> {
        let root = root.into();
        fs::create_dir_all(&root).at(&root)?;
        git.init(&root, &config.branch)?;
        git.set_remote_url(&root, &config.remote, url)?;
        let engine = Self::new(git, root, config, clock);
        let start = match engine.remote_layout() {
            RemoteLayout::SharedBranch => {
                engine
                    .git
                    .fetch(&engine.root, &engine.config.remote, &engine.config.branch)?
            }
            RemoteLayout::DeviceRefs { .. } => {
                prepare_folder_remote(&engine.folder_path()?).map_err(Error::Network)?;
                let mut report = SyncReport::default();
                let tips = engine.fetch_device_refs(&mut report)?;
                if tips.is_empty() && !report.incomplete_devices.is_empty() {
                    return Err(Error::Network(
                        "the workspace hasn't finished downloading into this folder yet".into(),
                    ));
                }
                // The first sync merges the other devices' refs.
                tips.into_iter().next().map(|(_, oid)| oid)
            }
        };
        match start {
            Some(remote) => {
                engine.check_format(&remote)?;
                let empty_tree = engine.git.write_index_tree(&engine.root)?;
                engine.git.checkout(&engine.root, &empty_tree, &remote)?;
                engine
                    .git
                    .update_ref(&engine.root, &engine.branch_ref(), &remote, None)?;
                engine.upgrade()?;
            }
            None => engine.start_workspace()?,
        }
        Ok(engine)
    }

    /// Open an existing workspace.
    pub fn open(
        git: Arc<dyn GitBackend>,
        root: impl Into<PathBuf>,
        config: SyncConfig,
        clock: Arc<dyn Clock>,
    ) -> Result<Self> {
        let engine = Self::new(git, root.into(), config, clock);
        let expected = engine.branch_ref();
        match engine.git.head_ref(&engine.root)? {
            Some(head) if head == expected => {}
            other => {
                return Err(Error::InvalidState(format!(
                    "HEAD is {other:?}, expected it to point at {expected}"
                )));
            }
        }
        match engine.head()? {
            Some(head) => engine.check_format(&head)?,
            None => return Err(Error::InvalidState(format!("{expected} has no commits"))),
        }
        // The upgrade reads every page, so only when the format is behind
        // or the workspace has no id yet. Old-layout files that arrive
        // later come with a sync, which upgrades them.
        let workspace = Workspace::new(&engine.root);
        if workspace.format() < WORKSPACE_FORMAT || workspace.id().is_none() {
            engine.upgrade()?;
        }
        Ok(engine)
    }

    /// Write the first files of a new workspace and commit them.
    fn start_workspace(&self) -> Result<()> {
        let id = crate::workspace::new_id();
        self.write_initial_files(&id)?;
        Workspace::new(&self.root).give_pages_a_folder()?;
        // The id in the message too makes every workspace's first commit
        // unique, even two made on one device in the same second, so
        // they're never taken for the same workspace. It's where
        // `give_id` finds it again.
        self.commit_local(&format!("Create workspace\n\n{ROOT_ID_PREFIX}{id}"))?;
        Ok(())
    }

    /// Move the files of a workspace in an older format to the current one
    /// ([`WORKSPACE_FORMAT`]), give it an id if it has none, and commit
    /// that.
    fn upgrade(&self) -> Result<()> {
        let _lock = self.lock()?;
        self.upgrade_locked()
    }

    fn upgrade_locked(&self) -> Result<()> {
        let workspace = Workspace::new(&self.root);
        // Also after the format is raised: a device still on the old format
        // may have added rows in the old layout before it saw the new one.
        // The projects first: everything after looks for one where it is now.
        let mut changed = workspace.move_agents_to_projects()? > 0;
        changed |= workspace.move_rows_into_pages()? > 0;
        changed |= workspace.rename_title_fields()? > 0;
        changed |= workspace.give_databases_titles()? > 0;
        changed |= workspace.move_skills_into_pages()? > 0;
        changed |= self.give_id(&workspace)?;
        // After the id, which the first folder takes.
        changed |= workspace.give_pages_a_folder()? > 0;
        changed |= workspace.turn_steps_into_checklists()? > 0;
        changed |= workspace.move_checklists_into_pages()? > 0;
        if workspace.format() < WORKSPACE_FORMAT {
            workspace.set_format(WORKSPACE_FORMAT)?;
            changed = true;
        }
        if changed {
            self.commit_locked("Upgrade the workspace")?;
        }
        *self.upgraded.lock().unwrap() = self.head()?;
        Ok(())
    }

    /// Give the workspace its id ([`Workspace::id`]) if it has none (one
    /// made before workspaces had ids): the one its first commit's message
    /// names, or that commit's own id for a workspace older still. So every
    /// device that does this finds the same one, and their changes merge
    /// without a conflict. After two devices started one workspace on an
    /// empty remote there are two first commits, and two ids until the
    /// first merge keeps the smaller (in [`crate::merge`]); the smaller is
    /// taken here too. Whether it wrote one.
    fn give_id(&self, workspace: &Workspace) -> Result<bool> {
        if workspace.id().is_some() {
            return Ok(false);
        }
        let Some(head) = self.head()? else {
            return Ok(false);
        };
        let first_ids = self
            .git
            .root_commits(&self.root, &head)?
            .into_iter()
            .map(|(oid, message)| {
                message
                    .lines()
                    .find_map(|line| line.strip_prefix(ROOT_ID_PREFIX))
                    .map(|id| id.trim().to_string())
                    .unwrap_or_else(|| oid.as_str()[..12].to_string())
            });
        let Some(id) = first_ids.min() else {
            return Ok(false);
        };
        workspace.set_id(&id)?;
        Ok(true)
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    /// The settings the engine was opened with. The device's name may have
    /// changed since; see [`SyncEngine::device_name`].
    pub fn config(&self) -> &SyncConfig {
        &self.config
    }

    /// This device's name, as conflict blocks and new commits have it.
    pub fn device_name(&self) -> String {
        self.device_name.lock().unwrap().clone()
    }

    /// Rename this device. Earlier commits, and the conflict blocks already
    /// in pages, keep the name they were written with.
    pub fn set_device_name(&self, name: impl Into<String>) {
        *self.device_name.lock().unwrap() = name.into();
    }

    /// Who is using this device, or `None` when nobody is known. New
    /// commits are by that person, made on this device; without one they're
    /// by the device itself. Earlier commits keep their author.
    pub fn set_person(&self, person: Option<Person>) {
        *self.person.lock().unwrap() = person;
    }

    /// Who writes on this device now: what conflict blocks call this
    /// device's version.
    pub fn writer(&self) -> Writer {
        let person = self.person();
        Writer {
            person_id: person.as_ref().and_then(|p| p.id.clone()),
            person: person.map(|p| p.name),
            device: Some(self.device_name()),
            device_id: self.config.device_id.clone(),
        }
    }

    /// The current local commit.
    pub fn head(&self) -> Result<Option<Oid>> {
        self.git.resolve(&self.root, &self.branch_ref())
    }

    /// Commit all edits in the working tree, if there are any. Call this
    /// shortly after the user (or an AI agent) changes something: commit
    /// times decide which edit wins when two devices change the same field.
    pub fn commit_local(&self, message: &str) -> Result<Option<Oid>> {
        let _lock = self.lock()?;
        self.commit_locked(message)
    }

    /// Change the workspace and commit exactly that change, by this
    /// engine's person. For a program that writes beside the app, such as
    /// the MCP server an AI agent works through: its engine's person is the
    /// agent ([`Person::agent`]), so the history says which changes are its.
    ///
    /// `edit` runs under the sync lock, so nothing else commits or syncs
    /// halfway. Edits that were already waiting in the working tree (a
    /// person typing in the app, which commits a moment later) are left out
    /// of the commit, for the app to commit as theirs. Only in a file both
    /// changed does the commit hold the person's part too.
    ///
    /// What `edit` wrote before it failed is committed all the same: it's
    /// in the files either way.
    pub fn edit<T>(&self, message: &str, edit: impl FnOnce(&Editing) -> Result<T>) -> Result<T> {
        let _lock = self.lock()?;
        let before = self.working_tree()?;
        let result = edit(&Editing {
            engine: self,
            workspace: Workspace::new(&self.root),
        });
        let after = self.working_tree()?;
        if after != before {
            self.commit_change(&before, &after, message)?;
        }
        result
    }

    /// What's in the Trash, the last deleted first (see [`crate::trash`]).
    pub fn trash(&self) -> Result<Vec<Deleted>> {
        match self.head()? {
            Some(head) => trash::list(&*self.git, &self.root, &head),
            None => Ok(Vec::new()),
        }
    }

    /// Bring back the Trash's item `key` (a [`Deleted::key`]) and return
    /// it. Doesn't commit: call [`SyncEngine::commit_local`] shortly after.
    pub fn restore_deleted(&self, key: &str) -> Result<Deleted> {
        let _lock = self.lock()?;
        self.restore_deleted_locked(key)
    }

    fn restore_deleted_locked(&self, key: &str) -> Result<Deleted> {
        let item = self
            .trash()?
            .into_iter()
            .find(|item| item.key == key)
            .ok_or_else(|| Error::InvalidState("it's no longer in the Trash".into()))?;
        trash::restore(&*self.git, &self.root, &item)?;
        // What was deleted in an older format comes back in this one: an
        // agent as a project, a skill from before skills were pages as one.
        let workspace = Workspace::new(&self.root);
        workspace.move_agents_to_projects()?;
        workspace.move_skills_into_pages()?;
        Ok(item)
    }

    /// The working tree as a tree object, staged on the way.
    fn working_tree(&self) -> Result<Oid> {
        self.stage()?;
        self.git.write_index_tree(&self.root)
    }

    /// Stage every change, but what stays on this device: the runtime and
    /// the files held back in projects' scripts ([`crate::scripts`]). The
    /// rules go in `.git/info/exclude`, which never syncs, so `git add`
    /// doesn't even read them; one held back that was committed before
    /// keeps the version committed.
    fn stage(&self) -> Result<()> {
        let held = Workspace::new(&self.root).held_back_scripts()?;
        self.write_exclude(&scripts::exclude_rules(&held))?;
        self.git.stage_all(&self.root)?;
        if !held.is_empty() && self.head()?.is_some() {
            let paths: Vec<String> = held.into_iter().map(|file| file.path).collect();
            self.git.unstage(&self.root, &paths)?;
        }
        Ok(())
    }

    /// Put `rules` in `.git/info/exclude`, between our markers, keeping
    /// any other lines there. Written only when they changed.
    fn write_exclude(&self, rules: &str) -> Result<()> {
        const START: &str = "# Sawmill: an agent's scripts that stay on this device\n";
        const END: &str = "# End of Sawmill's\n";
        let path = self.git_dir().join("info").join("exclude");
        let now = fs::read_to_string(&path).unwrap_or_default();
        let others = match (now.find(START), now.find(END)) {
            (Some(start), Some(end)) if start < end => {
                format!("{}{}", &now[..start], &now[end + END.len()..])
            }
            _ => now.clone(),
        };
        let wanted = format!("{others}{START}{rules}{END}");
        if wanted != now {
            if let Some(dir) = path.parent() {
                fs::create_dir_all(dir).at(dir)?;
            }
            fs::write(&path, wanted).at(&path)?;
        }
        Ok(())
    }

    /// Commit what changed between the working trees `before` and `after`
    /// on top of the current commit, without the edits that were waiting in
    /// `before`. They stay staged, so the next commit takes them.
    fn commit_change(&self, before: &Oid, after: &Oid, message: &str) -> Result<()> {
        let head = self
            .head()?
            .ok_or_else(|| Error::InvalidState("the local branch has no commits".into()))?;
        let head_tree = self
            .git
            .resolve(&self.root, &format!("{head}^{{tree}}"))?
            .ok_or_else(|| Error::InvalidState(format!("commit {head} has no tree")))?;
        let tree = if *before == head_tree {
            after.clone()
        } else {
            let mut edits = Vec::new();
            for path in self.git.changed_paths(&self.root, before, after)? {
                let file = self.git.list_tree(&self.root, after, Some(&path))?;
                edits.push(match file.into_iter().find(|entry| entry.path == path) {
                    Some(entry) => TreeEdit::Upsert {
                        path,
                        mode: entry.mode,
                        oid: entry.oid,
                    },
                    None => TreeEdit::Remove { path },
                });
            }
            self.git.edit_tree(&self.root, &head_tree, &edits)?
        };
        let commit = self.commit(&tree, std::slice::from_ref(&head), message)?;
        self.git
            .update_ref(&self.root, &self.branch_ref(), &commit, Some(&head))
    }

    /// Write a page's body that was edited starting from `base`, the body as
    /// it was read. If the file no longer equals `base`, the two sets of
    /// changes are merged line by line instead of overwriting the other one,
    /// with conflict blocks where both changed the same lines. Waits for a
    /// running sync, so it never writes in the middle of one.
    ///
    /// Doesn't commit: call [`SyncEngine::commit_local`] shortly after.
    pub fn write_page_body(&self, id: &str, base: &str, body: &str) -> Result<PageWrite> {
        let _lock = self.lock()?;
        self.write_page_body_locked(id, base, body)
    }

    fn write_page_body_locked(&self, id: &str, base: &str, body: &str) -> Result<PageWrite> {
        let workspace = Workspace::new(&self.root);
        if !workspace.page_exists(id) {
            return Ok(PageWrite::PageGone);
        }
        let on_disk = match workspace.read_body(id) {
            Ok(text) => text,
            Err(Error::Io { source, .. }) if source.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(e) => return Err(e),
        };
        self.write_merged(&format!("body of page {id}"), &on_disk, base, body, |text| {
            workspace.write_body(id, text)
        })
    }

    /// Write a project's notes, edited from `base`, as
    /// [`SyncEngine::write_page_body`] writes a page's body.
    /// [`PageWrite::PageGone`] when the project is.
    pub fn write_project_notes(&self, project: &str, base: &str, body: &str) -> Result<PageWrite> {
        let _lock = self.lock()?;
        let workspace = Workspace::new(&self.root);
        if !workspace.list_projects()?.iter().any(|id| id == project) {
            return Ok(PageWrite::PageGone);
        }
        let on_disk = workspace.read_notes(project)?;
        self.write_merged(
            &format!("notes of project {project}"),
            &on_disk,
            base,
            body,
            |text| workspace.write_notes_as_is(project, text),
        )
    }

    /// Write `body`, edited from `base`, where `on_disk` is now: as it is
    /// when the file still holds `base`, or else merged with what changed
    /// there, with conflict blocks where both changed the same lines.
    fn write_merged(
        &self,
        what: &str,
        on_disk: &str,
        base: &str,
        body: &str,
        write: impl FnOnce(&str) -> Result<()>,
    ) -> Result<PageWrite> {
        if on_disk == base || on_disk == body {
            if on_disk != body {
                write(body)?;
            }
            return Ok(PageWrite::Written);
        }
        let [base_oid, ours, theirs] =
            [base, body, on_disk].map(|text| self.git.write_blob(&self.root, text.as_bytes()));
        let merge = self.git.merge_text(
            &self.root,
            &base_oid?,
            &ours?,
            &theirs?,
            ["ours", "base", "theirs"],
            text_merge::MARKER_SIZE,
        )?;
        let merged = text_merge::rewrite_conflicts(
            &merge.content,
            &VersionLabel::By(self.writer()),
            &VersionLabel::Text(OTHER_CHANGES_LABEL.to_string()),
        );
        let merged = String::from_utf8(merged).map_err(|e| Error::InvalidData {
            path: what.to_string(),
            message: format!("merged text is not UTF-8: {e}"),
        })?;
        write(&merged)?;
        Ok(PageWrite::Merged {
            body: merged,
            conflicts: merge.conflicts,
        })
    }

    /// Resolve conflict block `index` on a page by keeping version `keep`
    /// (see [`crate::conflicts`]), and return the new body. Waits for a
    /// running sync. Doesn't commit.
    pub fn resolve_page_conflict(&self, id: &str, index: usize, keep: usize) -> Result<String> {
        let _lock = self.lock()?;
        let workspace = Workspace::new(&self.root);
        let body = conflicts::resolve_conflict(&workspace.read_body(id)?, index, keep)?;
        workspace.write_body(id, &body)?;
        Ok(body)
    }

    /// Move a page's front matter into its meta.json (see
    /// [`Workspace::lift_front_matter`]). Waits for a running sync. Returns
    /// whether the page changed; doesn't commit.
    pub fn lift_front_matter(&self, id: &str) -> Result<bool> {
        let _lock = self.lock()?;
        let workspace = Workspace::new(&self.root);
        if !workspace.page_exists(id) {
            return Ok(false);
        }
        workspace.lift_front_matter(id)
    }

    /// Save an attachment in page `id`'s `assets/` (see
    /// [`Workspace::add_page_asset`]). Doesn't commit.
    pub fn add_page_asset(&self, id: &str, name: &str, bytes: &[u8]) -> Result<String> {
        let _lock = self.lock()?;
        let workspace = Workspace::new(&self.root);
        if !workspace.page_exists(id) {
            return Err(Error::InvalidState(format!("page {id} doesn't exist")));
        }
        workspace.add_page_asset(id, name, bytes)
    }

    /// Delete the files in page `id`'s `assets/` it no longer links to (see
    /// [`Workspace::remove_unused_page_assets`]), and return their names.
    /// Nothing for a page that's gone. Doesn't commit.
    pub fn remove_unused_page_assets(&self, id: &str) -> Result<Vec<String>> {
        let _lock = self.lock()?;
        let workspace = Workspace::new(&self.root);
        if !workspace.page_exists(id) {
            return Ok(Vec::new());
        }
        workspace.remove_unused_page_assets(id)
    }

    /// Save a file in the workspace's own `assets/` (an uploaded icon); see
    /// [`Workspace::add_workspace_asset`].
    pub fn add_workspace_asset(&self, name: &str, bytes: &[u8]) -> Result<String> {
        let _lock = self.lock()?;
        Workspace::new(&self.root).add_workspace_asset(name, bytes)
    }

    /// Save an uploaded file in project `id`'s `assets/` (its icon); see
    /// [`Workspace::add_project_asset`].
    pub fn add_project_asset(&self, id: &str, name: &str, bytes: &[u8]) -> Result<String> {
        let _lock = self.lock()?;
        let workspace = Workspace::new(&self.root);
        if !workspace.list_projects()?.iter().any(|project| project == id) {
            return Err(Error::InvalidState(format!("project {id} doesn't exist")));
        }
        workspace.add_project_asset(id, name, bytes)
    }

    /// Import Markdown files and folders as pages under `parent` (see
    /// [`crate::import`]). Waits for a running sync, so a sync never
    /// publishes half an import. Doesn't commit.
    pub fn import_markdown(
        &self,
        sources: &[PathBuf],
        parent: Option<&str>,
    ) -> Result<crate::import::ImportReport> {
        let _lock = self.lock()?;
        crate::import::import_markdown(&Workspace::new(&self.root), sources, parent)
    }

    /// The folder a folder remote's URL points to.
    pub fn folder_path(&self) -> Result<PathBuf> {
        let url = self
            .git
            .remote_url(&self.root, &self.config.remote)?
            .ok_or_else(|| Error::Network("no remote is set".into()))?;
        Ok(PathBuf::from(url.strip_prefix("file://").unwrap_or(&url)))
    }

    /// The workspace format of `commit`: the `"format"` field of its
    /// `workspace.json`, or 1 when the file or field is missing or can't be
    /// read (workspaces made before the field existed).
    pub fn format_at(&self, commit: &Oid) -> Result<u32> {
        let rev = format!("{commit}:{}", layout::WORKSPACE_FILE);
        let Some(blob) = self.git.resolve(&self.root, &rev)? else {
            return Ok(1);
        };
        let bytes = self.git.read_blob(&self.root, &blob)?;
        Ok(serde_json::from_slice::<serde_json::Value>(&bytes)
            .ok()
            .and_then(|v| v.get("format")?.as_u64())
            .and_then(|f| u32::try_from(f).ok())
            .unwrap_or(1))
    }

    /// Refuse a commit written in a newer workspace format than this
    /// version knows: reading, merging or syncing it could damage it.
    fn check_format(&self, commit: &Oid) -> Result<()> {
        let found = self.format_at(commit)?;
        if found > WORKSPACE_FORMAT {
            return Err(Error::NewerFormat {
                found,
                supported: WORKSPACE_FORMAT,
            });
        }
        Ok(())
    }

    fn branch_ref(&self) -> String {
        format!("refs/heads/{}", self.config.branch)
    }

    /// Who is using this device, by the name their profile in the
    /// workspace has ([`Workspace::profile`]) when there is one: it may have
    /// been changed on another device since [`SyncEngine::set_person`].
    fn person(&self) -> Option<Person> {
        let mut person = self.person.lock().unwrap().clone()?;
        if let Some(profile) = person
            .id
            .as_deref()
            .and_then(|id| Workspace::new(&self.root).profile(id))
        {
            person.name = profile.name;
        }
        Some(person)
    }

    /// Who new commits are by: the person signed in, or else this device.
    fn author(&self) -> Signature {
        match self.person() {
            Some(person) => Signature {
                name: person.name,
                email: person.email,
                time: self.clock.now(),
            },
            None => self.committer(),
        }
    }

    /// Write a commit by [`SyncEngine::author`] on this device, with the
    /// person's id as a trailer when there is one.
    fn commit(&self, tree: &Oid, parents: &[Oid], message: &str) -> Result<Oid> {
        let id = self.person.lock().unwrap().as_ref().and_then(|p| p.id.clone());
        let message = match id {
            Some(id) => format!("{}\n\n{PERSON_ID_TRAILER}: {id}\n", message.trim_end()),
            None => message.to_string(),
        };
        self.git.commit_tree(
            &self.root,
            tree,
            parents,
            &message,
            &self.author(),
            &self.committer(),
        )
    }

    /// The device new commits are made on. Recorded as the committer, so a
    /// later merge can say whose version is whose by person and by device
    /// (see `merge::commit_writer`).
    fn committer(&self) -> Signature {
        let name = self.device_name();
        Signature {
            email: layout::device_email(&name, self.config.device_id.as_deref()),
            name,
            time: self.clock.now(),
        }
    }

    fn commit_locked(&self, message: &str) -> Result<Option<Oid>> {
        self.stage()?;
        let tree = self.git.write_index_tree(&self.root)?;
        let head = self.head()?;
        if let Some(head) = &head
            && self
                .git
                .resolve(&self.root, &format!("{head}^{{tree}}"))?
                .as_ref()
                == Some(&tree)
        {
            return Ok(None);
        }
        let parents: Vec<Oid> = head.iter().cloned().collect();
        let commit = self.commit(&tree, &parents, message)?;
        self.git
            .update_ref(&self.root, &self.branch_ref(), &commit, head.as_ref())?;
        Ok(Some(commit))
    }

    /// Update the working tree first and the branch second. If we crash in
    /// between, the next commit simply records the new files as local edits
    /// on top of the old commit, which merges cleanly. The other order would
    /// make the next commit undo the remote's changes.
    fn move_to(&self, from: &Oid, to: &Oid) -> Result<()> {
        self.git.checkout(&self.root, from, to)?;
        self.git
            .update_ref(&self.root, &self.branch_ref(), to, Some(from))
    }

    fn write_initial_files(&self, id: &str) -> Result<()> {
        let settings = json!({ "format": WORKSPACE_FORMAT, layout::WORKSPACE_ID: id });
        let files: [(&str, Vec<u8>); 2] = [
            (".gitignore", layout::GITIGNORE.as_bytes().to_vec()),
            (layout::WORKSPACE_FILE, json_merge::to_canonical_bytes(&settings)),
        ];
        for (name, content) in files {
            let path = self.root.join(name);
            if !path.exists() {
                fs::write(&path, content).at(&path)?;
            }
        }
        Ok(())
    }

    fn git_dir(&self) -> PathBuf {
        self.root.join(".git")
    }

    fn lock(&self) -> Result<File> {
        let path = self.git_dir().join("docsync.lock");
        let file = File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(&path)
            .at(&path)?;
        file.lock().at(&path)?;
        Ok(file)
    }

    /// Remove lock files and temporary indexes a crashed git process left
    /// behind. Only called while holding our own lock.
    fn remove_stale_locks(&self) -> Result<Vec<String>> {
        let git_dir = self.git_dir();
        let mut removed = Vec::new();
        let locks = [
            "index.lock".to_string(),
            "HEAD.lock".to_string(),
            format!("{}.lock", self.branch_ref()),
        ];
        for name in locks {
            let path = git_dir.join(&name);
            let Ok(meta) = fs::metadata(&path) else { continue };
            let age = meta
                .modified()
                .ok()
                .and_then(|m| SystemTime::now().duration_since(m).ok())
                .unwrap_or_default();
            if age >= self.config.stale_lock_age {
                fs::remove_file(&path).at(&path)?;
                removed.push(name);
            }
        }
        if let Ok(entries) = fs::read_dir(&git_dir) {
            for entry in entries.flatten() {
                if entry.file_name().to_string_lossy().starts_with("docsync-index-") {
                    let _ = fs::remove_file(entry.path());
                }
            }
        }
        Ok(removed)
    }
}
