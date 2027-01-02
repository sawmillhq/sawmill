//! Tasks: work with an end (`docs/tasks-design.md`). A task is a page whose
//! meta.json has a `task` field, as a skill's has `project` and a row's has
//! `row`:
//!
//! ```text
//! pages/<task>/meta.json   {"name": "Triage the inbox, Mon 8:00", "task": {
//!                             "made": <secs>, "by": {"person": "<id>"},
//!                             "project"?: "<project id>",
//!                             "done"?: {"at", "by"}}}
//! ```
//!
//! A task is in one project, which it names, and never moves to another;
//! one without is of no project, as a chat with the assistant is. Its
//! conversations and Inbox items name it.
//!
//! Its checklist is the to-do items in its page's text ([`crate::todos`]),
//! which anyone writes and ticks as any page's. They say which parts are
//! completed and nothing more: a task is never done because they're
//! ticked. It's done when someone says so (`done`).
//!
//! Until workspace format 8 the checklist was a field here, its items
//! keyed by id ([`Workspace::move_checklists_into_pages`]), and until
//! format 6 a task had steps, each a person's or an agent's
//! ([`Workspace::turn_steps_into_checklists`]).

use serde_json::{Map, Value, json};

use crate::layout::{PAGE_META, PAGES_DIR};
use crate::workspace::{PAGE_NAME, Workspace, new_id, page_name};
use crate::{Error, Result};

/// The field of a page's meta.json that makes it a task.
pub const PAGE_TASK: &str = "task";

/// Whether a page's meta.json makes it a task.
pub fn is_task(meta: &Value) -> bool {
    meta[PAGE_TASK].is_object()
}

/// Who made a task, ticked an item or said a task is done.
#[derive(Debug, Clone, PartialEq)]
pub enum By {
    Person(String),
    /// A project's agent, by the project's id.
    Agent(String),
    /// A skill's schedule, by the skill's id.
    Schedule(String),
}

impl By {
    fn to_json(&self) -> Value {
        match self {
            By::Person(id) => json!({ "person": id }),
            By::Agent(id) => json!({ "agent": id }),
            By::Schedule(skill) => json!({ "schedule": skill }),
        }
    }

    pub(crate) fn from_json(value: &Value) -> Option<By> {
        let id = |key: &str| value[key].as_str().map(String::from);
        id("person")
            .map(By::Person)
            .or_else(|| id("agent").map(By::Agent))
            .or_else(|| id("schedule").map(By::Schedule))
    }
}

/// That someone said so, and when: a task marked done, an item ticked.
#[derive(Debug, Clone, PartialEq)]
pub struct Said {
    /// Seconds since the Unix epoch.
    pub at: i64,
    pub by: Option<By>,
}

impl Said {
    pub(crate) fn to_json(&self) -> Value {
        let mut kept = json!({ "at": self.at });
        if let Some(by) = &self.by {
            kept["by"] = by.to_json();
        }
        kept
    }

    fn from_json(value: &Value) -> Option<Said> {
        Some(Said {
            at: value["at"].as_i64()?,
            by: By::from_json(&value["by"]),
        })
    }
}

/// A task, from its page.
#[derive(Debug, Clone, PartialEq)]
pub struct Task {
    /// The page's id.
    pub id: String,
    pub title: String,
    /// Seconds since the Unix epoch.
    pub made: i64,
    pub by: Option<By>,
    /// The project it's in, by id; none: of no project.
    pub project: Option<String>,
    /// Said to be done, whatever is ticked in its page.
    pub done: Option<Said>,
}

impl Task {
    /// The task a page's meta.json holds, if it's one.
    pub fn from_meta(id: &str, meta: &Value) -> Option<Task> {
        let task = meta.get(PAGE_TASK).filter(|task| task.is_object())?;
        Some(Task {
            id: id.to_string(),
            title: page_name(meta).to_string(),
            made: task["made"].as_i64().unwrap_or_default(),
            by: By::from_json(&task["by"]),
            project: task["project"].as_str().map(String::from),
            done: Said::from_json(&task["done"]),
        })
    }
}

impl Workspace {
    /// Make a task at the top level, in `project` if one is given, whose
    /// page starts with `text`: usually a to-do list of its parts, or
    /// nothing.
    pub fn create_task(
        &self,
        title: &str,
        by: Option<&By>,
        project: Option<&str>,
        text: &str,
        now: i64,
    ) -> Result<Task> {
        let id = new_id();
        let mut task = json!({ "made": now });
        if let Some(by) = by {
            task["by"] = by.to_json();
        }
        if let Some(project) = project {
            task["project"] = project.into();
        }
        // In no folder: a task is in Work, not among the pages.
        let meta = json!({ "id": id, PAGE_NAME: title, "parent": null, "properties": {}, PAGE_TASK: task });
        self.write_new_page(&id, &meta, text)?;
        self.read_task(&id)
    }

    /// The task page `id` is. An error when it's no task.
    pub fn read_task(&self, id: &str) -> Result<Task> {
        let meta = self.read_page_meta(id)?;
        Task::from_meta(id, &meta).ok_or_else(|| Error::InvalidData {
            path: format!("{PAGES_DIR}/{id}/{PAGE_META}"),
            message: "not a task".into(),
        })
    }

    /// Every task in the space, the newest first.
    pub fn list_tasks(&self) -> Result<Vec<Task>> {
        let mut tasks: Vec<Task> = self
            .list_pages()?
            .iter()
            .filter_map(|id| Task::from_meta(id, &self.read_page_meta(id).ok()?))
            .collect();
        tasks.sort_by(|a, b| b.made.cmp(&a.made).then_with(|| a.id.cmp(&b.id)));
        Ok(tasks)
    }

    /// Say task `task` is done, whatever is ticked in its page.
    pub fn finish_task(&self, task: &str, said: &Said) -> Result<()> {
        self.change_task(task, |fields| {
            fields.insert("done".into(), said.to_json());
        })
    }

    /// Open a task that was done again.
    pub fn reopen_task(&self, task: &str) -> Result<()> {
        self.change_task(task, |fields| {
            fields.remove("done");
        })
    }

    fn change_task(&self, task: &str, change: impl FnOnce(&mut Map<String, Value>)) -> Result<()> {
        self.read_task(task)?;
        self.update_json(&self.page_dir(task)?.join(PAGE_META), |meta| {
            if let Some(fields) = meta.get_mut(PAGE_TASK).and_then(Value::as_object_mut) {
                change(fields);
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn said(at: i64) -> Said {
        Said {
            at,
            by: Some(By::Agent("email".into())),
        }
    }

    #[test]
    fn a_task_is_a_page_in_a_project_whose_text_is_what_it_starts_with() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let by = By::Schedule("skill".into());
        let text = "- [ ] Triage\n- [ ] Report\n";
        let task = ws
            .create_task("Email, Mon 8:00", Some(&by), Some("email"), text, 100)
            .unwrap();
        assert!(ws.page_exists(&task.id));
        assert!(is_task(&ws.read_page_meta(&task.id).unwrap()));
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read, task);
        assert_eq!(read.title, "Email, Mon 8:00");
        assert_eq!(read.by, Some(by));
        assert_eq!(read.project.as_deref(), Some("email"));
        assert_eq!(ws.read_body(&task.id).unwrap(), text);
        assert_eq!(ws.list_tasks().unwrap(), [read]);

        // One of no project, with an empty page.
        let loose = ws.create_task("Plan the week", None, None, "", 200).unwrap();
        assert_eq!(loose.project, None);
        assert_eq!(ws.read_body(&loose.id).unwrap(), "");

        // An ordinary page is none, and nothing outside the pages is.
        let page = ws.create_page("Notes", None).unwrap();
        assert!(ws.read_task(&page).is_err());
        for id in ["", "..", "../pages/x", "a/b"] {
            assert!(ws.read_task(id).is_err(), "{id}");
            assert!(ws.finish_task(id, &said(200)).is_err(), "{id}");
        }
        assert_eq!(ws.list_tasks().unwrap().len(), 2);
    }

    #[test]
    fn a_task_is_done_when_someone_says_so_and_can_be_opened_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        // Every to-do ticked: the task is as open as any.
        let text = "- [x] Edit\n- [x] Publish\n";
        let task = ws.create_task("Ep. 42", None, None, text, 100).unwrap();
        assert_eq!(task.done, None);
        ws.finish_task(&task.id, &said(200)).unwrap();
        assert_eq!(ws.read_task(&task.id).unwrap().done, Some(said(200)));
        // Its page is as it was: done ticks nothing.
        assert_eq!(ws.read_body(&task.id).unwrap(), text);

        ws.reopen_task(&task.id).unwrap();
        assert_eq!(ws.read_task(&task.id).unwrap().done, None);
    }
}
