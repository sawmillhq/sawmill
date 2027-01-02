//! Projects: a kind of work each, with its skills, notes and settings,
//! defined by files in a workspace (`docs/agents-design.md`). A project's
//! agent is the AI with the project's skills: a teammate, known by the
//! project's id.
//!
//! ```text
//! projects/<id>/project.json                  {"id", "name", "description", "icon"?, "harness"?, ...}
//! pages/<skill>/meta.json                     with "project": "<id>": one job ([`crate::skills`])
//! projects/<id>/notes.md                      feedback, read at the start of every run
//! projects/<id>/runs/<run>.json               what one run did
//! projects/<id>/inbox/<item>.json             what it has for a person ([`crate::inbox`])
//! projects/<id>/assets/                       its uploaded icon, and the project's own files
//! projects/<id>/scripts/, views/              the project's own, as it likes
//! databases/<db>/schema.json                  with "project": "<id>": its own tables
//! .docsync/projects/<id>/                     this device's own: downloads, caches
//! ```
//!
//! A project is an entity, like a page ([`crate::layout::dir_entity`]):
//! deleted on one device while changed on another, it comes back whole.
//! Its skills are ordinary pages and its tables ordinary databases, rows
//! and all, so they read, merge and show like any other; their `project`
//! field says whose they are.
//!
//! The manifest holds more than [`Project`] reads: its secrets
//! ([`crate::secrets`]), its schedules and fields still being designed
//! (rules), which are kept as they are. Reading is lenient, since a project's files are edited by hand and by
//! the harness that runs it.

use std::fs;
use std::path::PathBuf;

use serde_json::{Map, Value, json};

use crate::error::IoContext;
use crate::layout::{DATABASE_SCHEMA, DEVICE_DIR, PAGE_ASSETS, PROJECTS_DIR};
use crate::skills::PAGE_PROJECT;
use crate::workspace::id_path;
use crate::workspace::{Workspace, list_ids, new_id, save_new_file};
use crate::{Error, Result};

pub const PROJECT_MANIFEST: &str = "project.json";
/// What the manifest was called before workspace format 7. See
/// [`Workspace::move_agents_to_projects`].
pub const LEGACY_AGENT_MANIFEST: &str = "agent.json";
/// Where its skills were before they were pages (workspace format 4):
/// `skills/<skill>/SKILL.md`, see [`Workspace::move_skills_into_pages`].
pub const PROJECT_SKILLS: &str = "skills";
pub const SKILL_FILE: &str = "SKILL.md";
pub const PROJECT_NOTES: &str = "notes.md";
pub const PROJECT_RUNS: &str = "runs";
/// The field of project.json that holds its icon, as a page's meta.json does.
pub const PROJECT_ICON: &str = "icon";
/// What a project is, from its `project.json`.
#[derive(Debug, Clone, PartialEq)]
pub struct Project {
    pub id: String,
    pub name: String,
    /// One line on what it does.
    pub description: String,
    /// An emoji, `fluent:<name>`, or `assets/<file>` in the project's folder.
    pub icon: Option<String>,
    /// The provider that runs it (`claude-code`, `codex`); the device's
    /// choice when there is none.
    pub harness: Option<String>,
}

impl Project {
    /// `id` is the project's folder name, which wins over an `id` field that
    /// disagrees.
    pub fn from_json(id: &str, value: &Value) -> Project {
        let text = |key: &str| value[key].as_str().unwrap_or_default().trim().to_string();
        Project {
            id: id.to_string(),
            name: text("name"),
            description: text("description"),
            icon: Some(text(PROJECT_ICON)).filter(|i| !i.is_empty()),
            harness: Some(text("harness")).filter(|h| !h.is_empty()),
        }
    }
}

/// Where a run stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunStatus {
    Working,
    /// Waiting for a person: a question, or something to approve.
    NeedsYou,
    Done,
    Failed,
    /// Stopped on the device it ran on.
    Stopped,
    /// Cancelled from any device, for when its device is gone or it's stuck.
    Cancelled,
}

impl RunStatus {
    const ALL: [RunStatus; 6] = [
        RunStatus::Working,
        RunStatus::NeedsYou,
        RunStatus::Done,
        RunStatus::Failed,
        RunStatus::Stopped,
        RunStatus::Cancelled,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            RunStatus::Working => "working",
            RunStatus::NeedsYou => "needs-you",
            RunStatus::Done => "done",
            RunStatus::Failed => "failed",
            RunStatus::Stopped => "stopped",
            RunStatus::Cancelled => "cancelled",
        }
    }

    pub fn parse(text: &str) -> Option<RunStatus> {
        Self::ALL.into_iter().find(|s| s.as_str() == text)
    }
}

/// The record of one run, which syncs, so every device shows what
/// happened. The device that runs it writes it when the run starts and when
/// it ends or waits for a person. What it left for a person is an Inbox
/// item ([`crate::inbox`]).
#[derive(Debug, Clone, PartialEq)]
pub struct Run {
    pub id: String,
    /// The id of the device it runs on, where its conversation stays.
    pub device: String,
    /// Seconds since the Unix epoch.
    pub started: i64,
    pub ended: Option<i64>,
    /// The person who started it, by id; `None` for a schedule.
    pub person: Option<String>,
    /// The skill it does, by id, or what it was asked in words.
    pub skill: Option<String>,
    pub asked: Option<String>,
    pub status: RunStatus,
    /// One line for lists: "23 new: 14 archived, 6 drafts, 3 for you".
    pub summary: String,
}

impl Run {
    /// A run starting now on `device`.
    pub fn start(device: &str, started: i64) -> Run {
        Run {
            id: new_id(),
            device: device.to_string(),
            started,
            ended: None,
            person: None,
            skill: None,
            asked: None,
            status: RunStatus::Working,
            summary: String::new(),
        }
    }

    /// Read a record. `None` when it's no record: no device, no start, or
    /// a status this version doesn't know.
    pub fn from_json(id: &str, value: &Value) -> Option<Run> {
        let text = |key: &str| value[key].as_str().map(String::from);
        Some(Run {
            id: id.to_string(),
            device: text("device")?,
            started: value["started"].as_i64()?,
            ended: value["ended"].as_i64(),
            person: text("person"),
            skill: text("skill"),
            asked: text("asked"),
            status: RunStatus::parse(value["status"].as_str()?)?,
            summary: text("summary").unwrap_or_default(),
        })
    }

    /// Its fields, with `null` for those it doesn't have, so writing them
    /// removes them from the file.
    fn fields(&self) -> Map<String, Value> {
        let json = json!({
            "id": self.id,
            "device": self.device,
            "started": self.started,
            "ended": self.ended,
            "person": self.person,
            "skill": self.skill,
            "asked": self.asked,
            "status": self.status.as_str(),
            "summary": self.summary,
        });
        match json {
            Value::Object(map) => map,
            _ => unreachable!("an object"),
        }
    }
}

impl Workspace {
    // ---- projects --------------------------------------------------------

    /// A new project with nothing but its manifest. Returns its id.
    pub fn create_project(&self, name: &str, description: &str) -> Result<String> {
        let id = new_id();
        let manifest = json!({ "id": id, "name": name, "description": description });
        self.write_json(&self.project_dir(&id)?.join(PROJECT_MANIFEST), &manifest)?;
        Ok(id)
    }

    pub fn project_exists(&self, id: &str) -> bool {
        self.project_dir(id)
            .is_ok_and(|dir| dir.join(PROJECT_MANIFEST).is_file())
    }

    pub fn list_projects(&self) -> Result<Vec<String>> {
        list_ids(&self.root().join(PROJECTS_DIR), Some(PROJECT_MANIFEST))
    }

    /// The project's project.json as written, fields still being designed and all.
    pub fn read_project_json(&self, id: &str) -> Result<Value> {
        self.read_json(&self.project_dir(id)?.join(PROJECT_MANIFEST))
    }

    pub fn read_project(&self, id: &str) -> Result<Project> {
        Ok(Project::from_json(id, &self.read_project_json(id)?))
    }

    /// Set a field of the project's manifest, or remove it with `None`. A new
    /// name renames the links to it that read the old one.
    pub fn set_project_field(&self, id: &str, key: &str, value: Option<Value>) -> Result<()> {
        let name = || self.read_project(id).map(|a| a.name).unwrap_or_default();
        let old = (key == "name").then(name);
        self.update_json(&self.project_dir(id)?.join(PROJECT_MANIFEST), |manifest| {
            match value {
                Some(value) => manifest.insert(key.into(), value),
                None => manifest.remove(key),
            };
        })?;
        if let Some(old) = old {
            crate::links::retitle_links(self, crate::links::Target::Project(id), &old, &name())?;
        }
        Ok(())
    }

    /// Save an uploaded file (its icon) in the project's `assets/`, under
    /// `name` or a free name like it. Returns the link to it from the
    /// project's folder, `assets/<file>`.
    pub fn add_project_asset(&self, id: &str, name: &str, bytes: &[u8]) -> Result<String> {
        save_new_file(&self.project_dir(id)?.join(PAGE_ASSETS), name, bytes)
    }

    /// Where this device keeps the project's own state: downloads, caches,
    /// scratch files. It never syncs.
    pub fn project_device_dir(&self, id: &str) -> Result<PathBuf> {
        id_path(self.root().join(DEVICE_DIR).join(PROJECTS_DIR), id)
    }

    /// Delete a project, to the Trash (see [`crate::trash`]): its folder,
    /// with its notes, runs and Inbox items, its skills with the pages under
    /// them, and the databases that are its own, with their rows. What it
    /// keeps on this device ([`Workspace::project_device_dir`]) stays, for
    /// when it's restored.
    pub fn delete_project(&self, id: &str) -> Result<()> {
        if !self.project_exists(id) {
            return Err(Error::InvalidData {
                path: self.project_dir(id)?.display().to_string(),
                message: format!("there's no project {id:?}"),
            });
        }
        for db in self.project_databases(id)? {
            self.delete_database(&db)?;
        }
        for page in self.project_pages(id)? {
            self.delete_page(&page)?;
        }
        let dir = self.project_dir(id)?;
        fs::remove_dir_all(&dir).at(&dir)
    }

    // ---- notes ---------------------------------------------------------

    /// The project's notes, empty when it has none.
    pub fn read_notes(&self, project: &str) -> Result<String> {
        let path = self.project_dir(project)?.join(PROJECT_NOTES);
        match fs::read_to_string(&path) {
            Ok(notes) => Ok(notes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
            Err(e) => Err(e).at(&path),
        }
    }

    /// Add a line of feedback to the project's notes, as a list item at the
    /// end, where two devices' additions merge.
    pub fn add_note(&self, project: &str, note: &str) -> Result<()> {
        let note = note.split_whitespace().collect::<Vec<_>>().join(" ");
        if note.is_empty() {
            return Ok(());
        }
        let mut notes = self.read_notes(project)?;
        if !notes.is_empty() && !notes.ends_with('\n') {
            notes.push('\n');
        }
        notes.push_str(&format!("- {note}\n"));
        self.write_file(&self.project_dir(project)?.join(PROJECT_NOTES), notes.as_bytes())
    }

    /// Write the project's notes as they are, as the editor saved them.
    pub(crate) fn write_notes_as_is(&self, project: &str, notes: &str) -> Result<()> {
        self.write_file(&self.project_dir(project)?.join(PROJECT_NOTES), notes.as_bytes())
    }

    /// Write the project's notes whole, as changed by its agent.
    pub fn write_notes(&self, project: &str, notes: &str) -> Result<()> {
        let mut notes = notes.trim().to_string();
        if !notes.is_empty() {
            notes.push('\n');
        }
        self.write_file(&self.project_dir(project)?.join(PROJECT_NOTES), notes.as_bytes())
    }

    // ---- runs ----------------------------------------------------------

    /// Write a run's record. Fields this version doesn't know stay as they
    /// are.
    pub fn write_run(&self, project: &str, run: &Run) -> Result<()> {
        let path = self.run_path(project, &run.id)?;
        let mut record = match self.read_json(&path) {
            Ok(Value::Object(record)) => record,
            _ => Map::new(),
        };
        for (key, value) in run.fields() {
            match value {
                Value::Null => record.remove(&key),
                value => record.insert(key, value),
            };
        }
        self.write_json(&path, &Value::Object(record))
    }

    pub fn read_run(&self, project: &str, id: &str) -> Result<Run> {
        let path = self.run_path(project, id)?;
        Run::from_json(id, &self.read_json(&path)?).ok_or_else(|| Error::InvalidData {
            path: path.display().to_string(),
            message: "not a run record".into(),
        })
    }

    /// The project's runs, newest first. Records that can't be read are left
    /// out.
    pub fn list_runs(&self, project: &str) -> Result<Vec<Run>> {
        let ids = list_ids(&self.project_dir(project)?.join(PROJECT_RUNS), None)?;
        let mut runs: Vec<Run> = ids
            .iter()
            .filter_map(|id| self.read_run(project, id).ok())
            .collect();
        runs.sort_by(|a, b| b.started.cmp(&a.started).then_with(|| a.id.cmp(&b.id)));
        Ok(runs)
    }

    pub(crate) fn run_path(&self, project: &str, id: &str) -> Result<PathBuf> {
        let runs = self.project_dir(project)?.join(PROJECT_RUNS);
        Ok(id_path(runs, id)?.with_extension("json"))
    }

    // ---- the project's tables --------------------------------------------

    /// Make a database the project's own table, or nobody's with `None`.
    pub fn set_database_project(&self, db: &str, project: Option<&str>) -> Result<()> {
        self.update_json(&self.database_dir(db)?.join(DATABASE_SCHEMA), |schema| {
            match project {
                Some(project) => schema.insert(PAGE_PROJECT.into(), project.into()),
                None => schema.remove(PAGE_PROJECT),
            };
        })
    }

    /// The databases that are the project's own tables.
    pub fn project_databases(&self, project: &str) -> Result<Vec<String>> {
        let mut databases = Vec::new();
        for db in self.list_databases()? {
            if self
                .read_schema(&db)
                .is_ok_and(|s| s.project.as_deref() == Some(project))
            {
                databases.push(db);
            }
        }
        Ok(databases)
    }

    /// The folder of project `id`, whether it exists or not.
    pub fn project_dir(&self, id: &str) -> Result<PathBuf> {
        id_path(self.root().join(PROJECTS_DIR), id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        (dir, ws)
    }

    #[test]
    fn a_project_reads_back_and_keeps_fields_it_does_not_know() {
        let (_dir, ws) = workspace();
        let id = ws.create_project("Email", "Triages the inbox").unwrap();
        ws.set_project_field(&id, "keep_runs", Some("90d".into()))
            .unwrap();
        ws.set_project_field(&id, "harness", Some("claude-code".into()))
            .unwrap();
        assert_eq!(ws.list_projects().unwrap(), vec![id.clone()]);
        let project = ws.read_project(&id).unwrap();
        assert_eq!(project.name, "Email");
        assert_eq!(project.description, "Triages the inbox");
        assert_eq!(project.harness.as_deref(), Some("claude-code"));
        assert_eq!(project.icon, None);
        ws.set_project_field(&id, PROJECT_ICON, Some("📬".into()))
            .unwrap();
        assert_eq!(ws.read_project(&id).unwrap().icon.as_deref(), Some("📬"));
        assert_eq!(ws.read_project_json(&id).unwrap()["keep_runs"], "90d");
    }

    #[test]
    fn notes_are_added_as_list_items() {
        let (_dir, ws) = workspace();
        let project = ws.create_project("Email", "").unwrap();
        assert_eq!(ws.read_notes(&project).unwrap(), "");
        ws.add_note(&project, "Don't draft replies to recruiters,\narchive them.")
            .unwrap();
        ws.add_note(&project, "  ").unwrap();
        ws.add_note(&project, "Sign as Anna").unwrap();
        assert_eq!(
            ws.read_notes(&project).unwrap(),
            "- Don't draft replies to recruiters, archive them.\n- Sign as Anna\n"
        );
        ws.write_notes(&project, "- Sign as Anna\n\n").unwrap();
        assert_eq!(ws.read_notes(&project).unwrap(), "- Sign as Anna\n");
        ws.write_notes(&project, " \n").unwrap();
        assert_eq!(ws.read_notes(&project).unwrap(), "");
    }

    #[test]
    fn run_records_read_back_newest_first() {
        let (_dir, ws) = workspace();
        let project = ws.create_project("Email", "").unwrap();
        let mut first = Run::start("mac", 100);
        first.skill = Some("triage".into());
        ws.write_run(&project, &first).unwrap();
        let mut second = Run::start("mini", 200);
        second.asked = Some("Anything from Anna?".into());
        second.person = Some("p1".into());
        ws.write_run(&project, &second).unwrap();

        first.status = RunStatus::NeedsYou;
        first.ended = Some(160);
        first.summary = "23 new: 14 archived, 6 drafts, 3 for you".into();
        ws.write_run(&project, &first).unwrap();

        assert_eq!(ws.list_runs(&project).unwrap(), vec![second, first]);
    }

    #[test]
    fn writing_a_run_keeps_fields_it_does_not_know_and_drops_emptied_ones() {
        let (_dir, ws) = workspace();
        let project = ws.create_project("Email", "").unwrap();
        let mut run = Run::start("mac", 100);
        run.skill = Some("triage".into());
        ws.write_run(&project, &run).unwrap();
        ws.update_json(&ws.run_path(&project, &run.id).unwrap(), |record| {
            record.insert("steps".into(), json!(["Read 23 emails"]));
        })
        .unwrap();
        run.skill = None;
        ws.write_run(&project, &run).unwrap();
        let record = ws.read_json(&ws.run_path(&project, &run.id).unwrap()).unwrap();
        assert_eq!(record["steps"], json!(["Read 23 emails"]));
        assert!(record.get("skill").is_none());
        assert!(record.get("ended").is_none());
    }

    #[test]
    fn a_record_that_is_no_run_is_left_out() {
        let (_dir, ws) = workspace();
        let project = ws.create_project("Email", "").unwrap();
        let path = ws
            .project_dir(&project)
            .unwrap()
            .join(PROJECT_RUNS)
            .join("odd.json");
        ws.write_json(
            &path,
            &json!({ "device": "mac", "started": 1, "status": "dreaming" }),
        )
        .unwrap();
        assert!(ws.list_runs(&project).unwrap().is_empty());
        assert!(ws.read_run(&project, "odd").is_err());
    }

    #[test]
    fn a_projects_tables_are_databases_that_name_it() {
        let (_dir, ws) = workspace();
        let project = ws.create_project("Email", "").unwrap();
        let drafts = ws.create_database("Drafts", &["to"]).unwrap();
        ws.create_database("Contacts", &[]).unwrap();
        ws.set_database_project(&drafts, Some(&project)).unwrap();
        assert_eq!(ws.project_databases(&project).unwrap(), vec![drafts.clone()]);
        assert_eq!(
            ws.read_schema(&drafts).unwrap().project.as_deref(),
            Some(project.as_str())
        );
        ws.set_database_project(&drafts, None).unwrap();
        assert!(ws.project_databases(&project).unwrap().is_empty());
    }

    #[test]
    fn device_state_is_in_the_folder_git_ignores() {
        let (_dir, ws) = workspace();
        let dir = ws.project_device_dir("e1").unwrap();
        assert!(dir.starts_with(ws.root().join(".docsync")));
        assert!(crate::layout::GITIGNORE.contains(".docsync/"));
    }

    #[test]
    fn an_uploaded_icon_goes_in_the_projects_assets() {
        let (_dir, ws) = workspace();
        let project = ws.create_project("Email", "").unwrap();
        assert_eq!(
            ws.add_project_asset(&project, "icon.png", b"x").unwrap(),
            "assets/icon.png"
        );
        assert_eq!(
            ws.add_project_asset(&project, "icon.png", b"y").unwrap(),
            "assets/icon-2.png"
        );
        assert!(
            ws.project_dir(&project)
                .unwrap()
                .join("assets/icon-2.png")
                .is_file()
        );
    }
}
