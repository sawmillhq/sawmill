//! Projects, and the agent each has: teammates defined by files in a
//! workspace (`docs/agents-design.md`). In this code a project is still
//! called an agent, as it was before workspace format 7.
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
//! The manifest holds more than [`Agent`] reads: its secrets
//! ([`crate::secrets`]), its schedules and fields still being designed
//! (rules), which are kept as they are. Reading is lenient, since an agent's files are edited by hand and by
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
pub const AGENT_SKILLS: &str = "skills";
pub const SKILL_FILE: &str = "SKILL.md";
pub const AGENT_NOTES: &str = "notes.md";
pub const AGENT_RUNS: &str = "runs";
/// The field of project.json that holds its icon, as a page's meta.json does.
pub const AGENT_ICON: &str = "icon";
/// Who an agent is, from its `project.json`.
#[derive(Debug, Clone, PartialEq)]
pub struct Agent {
    pub id: String,
    pub name: String,
    /// One line on what it does.
    pub description: String,
    /// An emoji, `fluent:<name>`, or `assets/<file>` in the agent's folder.
    pub icon: Option<String>,
    /// The provider that runs it (`claude-code`, `codex`); the device's
    /// choice when there is none.
    pub harness: Option<String>,
}

impl Agent {
    /// `id` is the agent's folder name, which wins over an `id` field that
    /// disagrees.
    pub fn from_json(id: &str, value: &Value) -> Agent {
        let text = |key: &str| value[key].as_str().unwrap_or_default().trim().to_string();
        Agent {
            id: id.to_string(),
            name: text("name"),
            description: text("description"),
            icon: Some(text(AGENT_ICON)).filter(|i| !i.is_empty()),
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
    // ---- agents --------------------------------------------------------

    /// A new agent with nothing but its manifest. Returns its id.
    pub fn create_agent(&self, name: &str, description: &str) -> Result<String> {
        let id = new_id();
        let manifest = json!({ "id": id, "name": name, "description": description });
        self.write_json(&self.agent_dir(&id)?.join(PROJECT_MANIFEST), &manifest)?;
        Ok(id)
    }

    pub fn agent_exists(&self, id: &str) -> bool {
        self.agent_dir(id)
            .is_ok_and(|dir| dir.join(PROJECT_MANIFEST).is_file())
    }

    pub fn list_agents(&self) -> Result<Vec<String>> {
        list_ids(&self.root().join(PROJECTS_DIR), Some(PROJECT_MANIFEST))
    }

    /// The agent's project.json as written, fields still being designed and all.
    pub fn read_agent_json(&self, id: &str) -> Result<Value> {
        self.read_json(&self.agent_dir(id)?.join(PROJECT_MANIFEST))
    }

    pub fn read_agent(&self, id: &str) -> Result<Agent> {
        Ok(Agent::from_json(id, &self.read_agent_json(id)?))
    }

    /// Set a field of the agent's manifest, or remove it with `None`. A new
    /// name renames the links to it that read the old one.
    pub fn set_agent_field(&self, id: &str, key: &str, value: Option<Value>) -> Result<()> {
        let name = || self.read_agent(id).map(|a| a.name).unwrap_or_default();
        let old = (key == "name").then(name);
        self.update_json(&self.agent_dir(id)?.join(PROJECT_MANIFEST), |manifest| {
            match value {
                Some(value) => manifest.insert(key.into(), value),
                None => manifest.remove(key),
            };
        })?;
        if let Some(old) = old {
            crate::links::retitle_links(self, crate::links::Target::Agent(id), &old, &name())?;
        }
        Ok(())
    }

    /// Save an uploaded file (its icon) in the agent's `assets/`, under
    /// `name` or a free name like it. Returns the link to it from the
    /// agent's folder, `assets/<file>`.
    pub fn add_agent_asset(&self, id: &str, name: &str, bytes: &[u8]) -> Result<String> {
        save_new_file(&self.agent_dir(id)?.join(PAGE_ASSETS), name, bytes)
    }

    /// Where this device keeps the agent's own state: downloads, caches,
    /// scratch files. It never syncs.
    pub fn agent_device_dir(&self, id: &str) -> Result<PathBuf> {
        id_path(self.root().join(DEVICE_DIR).join(PROJECTS_DIR), id)
    }

    /// Delete an agent, to the Trash (see [`crate::trash`]): its folder,
    /// with its notes, runs and Inbox items, its skills with the pages under
    /// them, and the databases that are its own, with their rows. What it
    /// keeps on this device ([`Workspace::agent_device_dir`]) stays, for
    /// when it's restored.
    pub fn delete_agent(&self, id: &str) -> Result<()> {
        if !self.agent_exists(id) {
            return Err(Error::InvalidData {
                path: self.agent_dir(id)?.display().to_string(),
                message: format!("there's no agent {id:?}"),
            });
        }
        for db in self.agent_databases(id)? {
            self.delete_database(&db)?;
        }
        for page in self.agent_pages(id)? {
            self.delete_page(&page)?;
        }
        let dir = self.agent_dir(id)?;
        fs::remove_dir_all(&dir).at(&dir)
    }

    // ---- notes ---------------------------------------------------------

    /// The agent's notes, empty when it has none.
    pub fn read_notes(&self, agent: &str) -> Result<String> {
        let path = self.agent_dir(agent)?.join(AGENT_NOTES);
        match fs::read_to_string(&path) {
            Ok(notes) => Ok(notes),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
            Err(e) => Err(e).at(&path),
        }
    }

    /// Add a line of feedback to the agent's notes, as a list item at the
    /// end, where two devices' additions merge.
    pub fn add_note(&self, agent: &str, note: &str) -> Result<()> {
        let note = note.split_whitespace().collect::<Vec<_>>().join(" ");
        if note.is_empty() {
            return Ok(());
        }
        let mut notes = self.read_notes(agent)?;
        if !notes.is_empty() && !notes.ends_with('\n') {
            notes.push('\n');
        }
        notes.push_str(&format!("- {note}\n"));
        self.write_file(&self.agent_dir(agent)?.join(AGENT_NOTES), notes.as_bytes())
    }

    /// Write the agent's notes as they are, as the editor saved them.
    pub(crate) fn write_notes_as_is(&self, agent: &str, notes: &str) -> Result<()> {
        self.write_file(&self.agent_dir(agent)?.join(AGENT_NOTES), notes.as_bytes())
    }

    /// Write the agent's notes whole, as changed by the agent.
    pub fn write_notes(&self, agent: &str, notes: &str) -> Result<()> {
        let mut notes = notes.trim().to_string();
        if !notes.is_empty() {
            notes.push('\n');
        }
        self.write_file(&self.agent_dir(agent)?.join(AGENT_NOTES), notes.as_bytes())
    }

    // ---- runs ----------------------------------------------------------

    /// Write a run's record. Fields this version doesn't know stay as they
    /// are.
    pub fn write_run(&self, agent: &str, run: &Run) -> Result<()> {
        let path = self.run_path(agent, &run.id)?;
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

    pub fn read_run(&self, agent: &str, id: &str) -> Result<Run> {
        let path = self.run_path(agent, id)?;
        Run::from_json(id, &self.read_json(&path)?).ok_or_else(|| Error::InvalidData {
            path: path.display().to_string(),
            message: "not a run record".into(),
        })
    }

    /// The agent's runs, newest first. Records that can't be read are left
    /// out.
    pub fn list_runs(&self, agent: &str) -> Result<Vec<Run>> {
        let ids = list_ids(&self.agent_dir(agent)?.join(AGENT_RUNS), None)?;
        let mut runs: Vec<Run> = ids
            .iter()
            .filter_map(|id| self.read_run(agent, id).ok())
            .collect();
        runs.sort_by(|a, b| b.started.cmp(&a.started).then_with(|| a.id.cmp(&b.id)));
        Ok(runs)
    }

    pub(crate) fn run_path(&self, agent: &str, id: &str) -> Result<PathBuf> {
        let runs = self.agent_dir(agent)?.join(AGENT_RUNS);
        Ok(id_path(runs, id)?.with_extension("json"))
    }

    // ---- the agent's tables --------------------------------------------

    /// Make a database the agent's own table, or nobody's with `None`.
    pub fn set_database_agent(&self, db: &str, agent: Option<&str>) -> Result<()> {
        self.update_json(&self.database_dir(db)?.join(DATABASE_SCHEMA), |schema| {
            match agent {
                Some(agent) => schema.insert(PAGE_PROJECT.into(), agent.into()),
                None => schema.remove(PAGE_PROJECT),
            };
        })
    }

    /// The databases that are the agent's own tables.
    pub fn agent_databases(&self, agent: &str) -> Result<Vec<String>> {
        let mut databases = Vec::new();
        for db in self.list_databases()? {
            if self
                .read_schema(&db)
                .is_ok_and(|s| s.agent.as_deref() == Some(agent))
            {
                databases.push(db);
            }
        }
        Ok(databases)
    }

    /// The folder of agent `id`, whether it exists or not.
    pub fn agent_dir(&self, id: &str) -> Result<PathBuf> {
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
    fn an_agent_reads_back_and_keeps_fields_it_does_not_know() {
        let (_dir, ws) = workspace();
        let id = ws.create_agent("Email", "Triages the inbox").unwrap();
        ws.set_agent_field(&id, "keep_runs", Some("90d".into())).unwrap();
        ws.set_agent_field(&id, "harness", Some("claude-code".into()))
            .unwrap();
        assert_eq!(ws.list_agents().unwrap(), vec![id.clone()]);
        let agent = ws.read_agent(&id).unwrap();
        assert_eq!(agent.name, "Email");
        assert_eq!(agent.description, "Triages the inbox");
        assert_eq!(agent.harness.as_deref(), Some("claude-code"));
        assert_eq!(agent.icon, None);
        ws.set_agent_field(&id, AGENT_ICON, Some("📬".into())).unwrap();
        assert_eq!(ws.read_agent(&id).unwrap().icon.as_deref(), Some("📬"));
        assert_eq!(ws.read_agent_json(&id).unwrap()["keep_runs"], "90d");
    }

    #[test]
    fn notes_are_added_as_list_items() {
        let (_dir, ws) = workspace();
        let agent = ws.create_agent("Email", "").unwrap();
        assert_eq!(ws.read_notes(&agent).unwrap(), "");
        ws.add_note(&agent, "Don't draft replies to recruiters,\narchive them.")
            .unwrap();
        ws.add_note(&agent, "  ").unwrap();
        ws.add_note(&agent, "Sign as Anna").unwrap();
        assert_eq!(
            ws.read_notes(&agent).unwrap(),
            "- Don't draft replies to recruiters, archive them.\n- Sign as Anna\n"
        );
        ws.write_notes(&agent, "- Sign as Anna\n\n").unwrap();
        assert_eq!(ws.read_notes(&agent).unwrap(), "- Sign as Anna\n");
        ws.write_notes(&agent, " \n").unwrap();
        assert_eq!(ws.read_notes(&agent).unwrap(), "");
    }

    #[test]
    fn run_records_read_back_newest_first() {
        let (_dir, ws) = workspace();
        let agent = ws.create_agent("Email", "").unwrap();
        let mut first = Run::start("mac", 100);
        first.skill = Some("triage".into());
        ws.write_run(&agent, &first).unwrap();
        let mut second = Run::start("mini", 200);
        second.asked = Some("Anything from Anna?".into());
        second.person = Some("p1".into());
        ws.write_run(&agent, &second).unwrap();

        first.status = RunStatus::NeedsYou;
        first.ended = Some(160);
        first.summary = "23 new: 14 archived, 6 drafts, 3 for you".into();
        ws.write_run(&agent, &first).unwrap();

        assert_eq!(ws.list_runs(&agent).unwrap(), vec![second, first]);
    }

    #[test]
    fn writing_a_run_keeps_fields_it_does_not_know_and_drops_emptied_ones() {
        let (_dir, ws) = workspace();
        let agent = ws.create_agent("Email", "").unwrap();
        let mut run = Run::start("mac", 100);
        run.skill = Some("triage".into());
        ws.write_run(&agent, &run).unwrap();
        ws.update_json(&ws.run_path(&agent, &run.id).unwrap(), |record| {
            record.insert("steps".into(), json!(["Read 23 emails"]));
        })
        .unwrap();
        run.skill = None;
        ws.write_run(&agent, &run).unwrap();
        let record = ws.read_json(&ws.run_path(&agent, &run.id).unwrap()).unwrap();
        assert_eq!(record["steps"], json!(["Read 23 emails"]));
        assert!(record.get("skill").is_none());
        assert!(record.get("ended").is_none());
    }

    #[test]
    fn a_record_that_is_no_run_is_left_out() {
        let (_dir, ws) = workspace();
        let agent = ws.create_agent("Email", "").unwrap();
        let path = ws.agent_dir(&agent).unwrap().join(AGENT_RUNS).join("odd.json");
        ws.write_json(
            &path,
            &json!({ "device": "mac", "started": 1, "status": "dreaming" }),
        )
        .unwrap();
        assert!(ws.list_runs(&agent).unwrap().is_empty());
        assert!(ws.read_run(&agent, "odd").is_err());
    }

    #[test]
    fn an_agents_tables_are_databases_that_name_it() {
        let (_dir, ws) = workspace();
        let agent = ws.create_agent("Email", "").unwrap();
        let drafts = ws.create_database("Drafts", &["to"]).unwrap();
        ws.create_database("Contacts", &[]).unwrap();
        ws.set_database_agent(&drafts, Some(&agent)).unwrap();
        assert_eq!(ws.agent_databases(&agent).unwrap(), vec![drafts.clone()]);
        assert_eq!(
            ws.read_schema(&drafts).unwrap().agent.as_deref(),
            Some(agent.as_str())
        );
        ws.set_database_agent(&drafts, None).unwrap();
        assert!(ws.agent_databases(&agent).unwrap().is_empty());
    }

    #[test]
    fn device_state_is_in_the_folder_git_ignores() {
        let (_dir, ws) = workspace();
        let dir = ws.agent_device_dir("e1").unwrap();
        assert!(dir.starts_with(ws.root().join(".docsync")));
        assert!(crate::layout::GITIGNORE.contains(".docsync/"));
    }

    #[test]
    fn an_uploaded_icon_goes_in_the_agents_assets() {
        let (_dir, ws) = workspace();
        let agent = ws.create_agent("Email", "").unwrap();
        assert_eq!(
            ws.add_agent_asset(&agent, "icon.png", b"x").unwrap(),
            "assets/icon.png"
        );
        assert_eq!(
            ws.add_agent_asset(&agent, "icon.png", b"y").unwrap(),
            "assets/icon-2.png"
        );
        assert!(ws.agent_dir(&agent).unwrap().join("assets/icon-2.png").is_file());
    }
}
