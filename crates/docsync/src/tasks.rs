//! Tasks: work with an end, in steps (`docs/tasks-design.md`). A task is a
//! page whose meta.json has a `task` field, as a skill's has `agent` and a
//! row's has `row`:
//!
//! ```text
//! pages/<task>/meta.json   {"name": "Triage the inbox, Mon 8:00", "task": {
//!                             "made": <secs>, "by": {"person": "<id>"},
//!                             "steps": {"<step>": {"title", "position", "agent"?, "skill"?,
//!                                                  "done"?: {"at", "by", "result", "pages"}}}}}
//! ```
//!
//! Steps are keyed by id, as columns are, so two devices that change
//! different steps, or different fields of one, merge without a conflict.
//! Only what someone said is kept: who does a step, and that it's done.
//! Whether a task is at work or waits for someone is worked out from its
//! conversations and Inbox items, which name it.

use serde_json::{Map, Value, json};

use crate::layout::PAGE_META;
use crate::workspace::{Workspace, new_id, page_name};
use crate::{Error, Result};

/// The field of a page's meta.json that makes it a task.
pub const PAGE_TASK: &str = "task";

/// Whether a page's meta.json makes it a task.
pub fn is_task(meta: &Value) -> bool {
    meta[PAGE_TASK].is_object()
}

/// Who made a task or said a step is done.
#[derive(Debug, Clone, PartialEq)]
pub enum By {
    Person(String),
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

    fn from_json(value: &Value) -> Option<By> {
        let id = |key: &str| value[key].as_str().map(String::from);
        id("person")
            .map(By::Person)
            .or_else(|| id("agent").map(By::Agent))
            .or_else(|| id("schedule").map(By::Schedule))
    }
}

/// That a step is done, and what came of it.
#[derive(Debug, Clone, PartialEq)]
pub struct Done {
    /// Seconds since the Unix epoch.
    pub at: i64,
    pub by: Option<By>,
    /// What came of it, in a line: "14 archived, 5 sent, 1 skipped".
    pub result: String,
    /// The pages it made or changed, by id.
    pub pages: Vec<String>,
}

/// One part of a task: one job for a person or an agent.
#[derive(Debug, Clone, PartialEq)]
pub struct Step {
    pub id: String,
    pub title: String,
    pub position: f64,
    /// The agent that does it; a person's step without one.
    pub agent: Option<String>,
    /// The agent's skill it does, by page id.
    pub skill: Option<String>,
    pub done: Option<Done>,
}

/// A step to add to a task.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct NewStep {
    pub title: String,
    pub agent: Option<String>,
    pub skill: Option<String>,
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
    /// In their order.
    pub steps: Vec<Step>,
}

impl Task {
    /// The task a page's meta.json holds, if it's one.
    pub fn from_meta(id: &str, meta: &Value) -> Option<Task> {
        let task = meta.get(PAGE_TASK).filter(|task| task.is_object())?;
        let mut steps: Vec<Step> = task["steps"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(id, step)| Step {
                id: id.clone(),
                title: step["title"].as_str().unwrap_or_default().to_string(),
                position: step["position"].as_f64().filter(|p| p.is_finite()).unwrap_or(0.0),
                agent: step["agent"].as_str().map(String::from),
                skill: step["skill"].as_str().map(String::from),
                done: step["done"]["at"].as_i64().map(|at| Done {
                    at,
                    by: By::from_json(&step["done"]["by"]),
                    result: step["done"]["result"].as_str().unwrap_or_default().to_string(),
                    pages: step["done"]["pages"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|page| page.as_str().map(String::from))
                        .collect(),
                }),
            })
            .collect();
        steps.sort_by(|a, b| a.position.total_cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
        Some(Task {
            id: id.to_string(),
            title: page_name(meta).to_string(),
            made: task["made"].as_i64().unwrap_or_default(),
            by: By::from_json(&task["by"]),
            steps,
        })
    }

    pub fn step(&self, id: &str) -> Option<&Step> {
        self.steps.iter().find(|step| step.id == id)
    }

    /// Every step is done. A task without steps isn't.
    pub fn all_done(&self) -> bool {
        !self.steps.is_empty() && self.steps.iter().all(|step| step.done.is_some())
    }
}

impl Workspace {
    /// Make a task at the top level, with `steps` in their order.
    pub fn create_task(&self, title: &str, by: Option<&By>, steps: &[NewStep], now: i64) -> Result<Task> {
        let id = new_id();
        self.create_page_with_id(&id, title, None)?;
        let mut kept = Map::new();
        for (n, step) in steps.iter().enumerate() {
            let mut fields = json!({ "title": step.title, "position": n + 1 });
            if let Some(agent) = &step.agent {
                fields["agent"] = agent.as_str().into();
            }
            if let Some(skill) = &step.skill {
                fields["skill"] = skill.as_str().into();
            }
            kept.insert(new_id(), fields);
        }
        let mut task = json!({ "made": now, "steps": kept });
        if let Some(by) = by {
            task["by"] = by.to_json();
        }
        self.update_json(&self.page_dir(&id).join(PAGE_META), |meta| {
            meta.insert(PAGE_TASK.into(), task);
        })?;
        self.read_task(&id)
    }

    /// The task page `id` is. An error when it's no task. The id comes from
    /// the window, a conversation or an Inbox item another device wrote, and
    /// names a folder: nothing that could lead out of `pages/` is one.
    pub fn read_task(&self, id: &str) -> Result<Task> {
        if id.is_empty() || id.contains(['/', '\\', '.']) {
            return Err(Error::InvalidData {
                path: id.to_string(),
                message: "not a page's id".into(),
            });
        }
        let meta = self.read_page_meta(id)?;
        Task::from_meta(id, &meta).ok_or_else(|| Error::InvalidData {
            path: self.page_dir(id).join(PAGE_META).display().to_string(),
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

    /// Say step `step` of task `task` is done, with what came of it.
    pub fn finish_step(&self, task: &str, step: &str, done: &Done) -> Result<()> {
        let mut kept = json!({ "at": done.at, "result": done.result, "pages": done.pages });
        if let Some(by) = &done.by {
            kept["by"] = by.to_json();
        }
        self.change_step(task, step, |fields| {
            fields.insert("done".into(), kept);
        })
    }

    /// Open a step that was done again.
    pub fn reopen_step(&self, task: &str, step: &str) -> Result<()> {
        self.change_step(task, step, |fields| {
            fields.remove("done");
        })
    }

    fn change_step(
        &self,
        task: &str,
        step: &str,
        change: impl FnOnce(&mut Map<String, Value>),
    ) -> Result<()> {
        let path = self.page_dir(task).join(PAGE_META);
        if self.read_task(task)?.step(step).is_none() {
            return Err(Error::InvalidData {
                path: path.display().to_string(),
                message: format!("the task has no step {step:?}"),
            });
        }
        self.update_json(&path, |meta| {
            if let Some(fields) = meta
                .get_mut(PAGE_TASK)
                .and_then(|task| task.get_mut("steps"))
                .and_then(|steps| steps.get_mut(step))
                .and_then(Value::as_object_mut)
            {
                change(fields);
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(title: &str, agent: &str) -> NewStep {
        NewStep {
            title: title.into(),
            agent: Some(agent.into()),
            skill: None,
        }
    }

    #[test]
    fn a_task_is_a_page_with_its_steps_in_order() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let by = By::Schedule("skill".into());
        let task = ws
            .create_task(
                "Email, Mon 8:00",
                Some(&by),
                &[step("Triage", "email"), step("Report", "email")],
                100,
            )
            .unwrap();
        assert!(ws.page_exists(&task.id));
        assert!(is_task(&ws.read_page_meta(&task.id).unwrap()));
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read, task);
        assert_eq!(read.title, "Email, Mon 8:00");
        assert_eq!(read.by, Some(by));
        let titles: Vec<&str> = read.steps.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Triage", "Report"]);
        assert_eq!(ws.list_tasks().unwrap(), [read]);

        // An ordinary page is none.
        let page = ws.create_page("Notes", None).unwrap();
        assert!(ws.read_task(&page).is_err());
        assert_eq!(ws.list_tasks().unwrap().len(), 1);
    }

    #[test]
    fn a_step_is_done_when_someone_says_so_and_can_be_opened_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task("Ep. 42", None, &[step("Edit", "editor")], 100)
            .unwrap();
        let edit = task.steps[0].id.clone();
        assert!(!task.all_done());
        let done = Done {
            at: 200,
            by: Some(By::Agent("editor".into())),
            result: "Rough cut ready".into(),
            pages: vec!["cut".into()],
        };
        ws.finish_step(&task.id, &edit, &done).unwrap();
        let task = ws.read_task(&task.id).unwrap();
        assert_eq!(task.steps[0].done, Some(done.clone()));
        assert!(task.all_done());

        assert!(ws.finish_step(&task.id, "nostep", &done).is_err());
        // Nothing outside the pages is a task.
        for id in ["", "..", "../pages/x", "a/b"] {
            assert!(ws.read_task(id).is_err(), "{id}");
            assert!(ws.finish_step(id, &edit, &done).is_err(), "{id}");
        }

        ws.reopen_step(&task.id, &edit).unwrap();
        assert_eq!(ws.read_task(&task.id).unwrap().steps[0].done, None);
    }
}
