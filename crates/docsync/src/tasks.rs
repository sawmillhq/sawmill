//! Tasks: work with an end, in steps (`docs/tasks-design.md`). A task is a
//! page whose meta.json has a `task` field, as a skill's has `agent` and a
//! row's has `row`:
//!
//! ```text
//! pages/<task>/meta.json   {"name": "Triage the inbox, Mon 8:00", "task": {
//!                             "made": <secs>, "by": {"person": "<id>"},
//!                             "done"?: {"at", "by"},
//!                             "steps": {"<step>": {"title", "position", "agent"?, "skill"?,
//!                                                  "done"?: {"at", "by", "result", "pages"},
//!                                                  "skipped"?: {"at", "by"}}}}}
//! ```
//!
//! Steps are keyed by id, as columns are, so two devices that change
//! different steps, or different fields of one, merge without a conflict.
//! Only what someone said is kept: who does a step, that it's done or
//! skipped, and that the whole task is done (marked done, whatever its
//! steps say: its open steps are then skipped).
//! Whether a task is at work or waits for someone is worked out from its
//! conversations and Inbox items, which name it.
//!
//! Steps are added, named, given to someone, moved, skipped and removed
//! one at a time, as a person does in the window, or planned as a whole,
//! as an agent does ([`Workspace::plan_steps`]): the plan is the steps not
//! done yet, in their order, and what's done or skipped stays as it is.

use serde_json::{Map, Value, json};

use crate::layout::PAGE_META;
use crate::workspace::{PAGE_NAME, Workspace, new_id, page_name};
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

/// That someone said so, and when: a task marked done, a step skipped.
#[derive(Debug, Clone, PartialEq)]
pub struct Said {
    /// Seconds since the Unix epoch.
    pub at: i64,
    pub by: Option<By>,
}

impl Said {
    fn to_json(&self) -> Value {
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
    /// Left out: the task was marked done while it was open.
    pub skipped: Option<Said>,
}

impl Step {
    /// Done or skipped: nothing is left of it.
    pub fn is_closed(&self) -> bool {
        self.done.is_some() || self.skipped.is_some()
    }
}

/// A step to add to a task.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct NewStep {
    pub title: String,
    pub agent: Option<String>,
    pub skill: Option<String>,
}

/// A step of a plan: one of the task's by `id`, as it should be from now
/// on, or a new one without.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Planned {
    pub id: Option<String>,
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
    /// Marked done by someone, whatever its steps said.
    pub done: Option<Said>,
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
                skipped: Said::from_json(&step["skipped"]),
            })
            .collect();
        steps.sort_by(|a, b| a.position.total_cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
        Some(Task {
            id: id.to_string(),
            title: page_name(meta).to_string(),
            made: task["made"].as_i64().unwrap_or_default(),
            by: By::from_json(&task["by"]),
            done: Said::from_json(&task["done"]),
            steps,
        })
    }

    pub fn step(&self, id: &str) -> Option<&Step> {
        self.steps.iter().find(|step| step.id == id)
    }

    /// Every step is done or skipped. A task without steps isn't.
    pub fn all_done(&self) -> bool {
        !self.steps.is_empty() && self.steps.iter().all(Step::is_closed)
    }
}

impl Workspace {
    /// Make a task at the top level, with `steps` in their order.
    pub fn create_task(&self, title: &str, by: Option<&By>, steps: &[NewStep], now: i64) -> Result<Task> {
        let id = new_id();
        let mut kept = Map::new();
        for (n, step) in steps.iter().enumerate() {
            let position = (n + 1) as f64;
            let fields = step_fields(
                &step.title,
                position,
                step.agent.as_deref(),
                step.skill.as_deref(),
            );
            kept.insert(new_id(), fields);
        }
        let mut task = json!({ "made": now, "steps": kept });
        if let Some(by) = by {
            task["by"] = by.to_json();
        }
        // In no folder: a task is in Work, not among the pages.
        let meta = json!({ "id": id, PAGE_NAME: title, "parent": null, "properties": {}, PAGE_TASK: task });
        self.write_new_page(&id, &meta, "")?;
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

    /// Say step `step` of task `task` is done, with what came of it. A
    /// skipped step done after all isn't skipped any more.
    pub fn finish_step(&self, task: &str, step: &str, done: &Done) -> Result<()> {
        let mut kept = json!({ "at": done.at, "result": done.result, "pages": done.pages });
        if let Some(by) = &done.by {
            kept["by"] = by.to_json();
        }
        self.change_step(task, step, |fields| {
            fields.insert("done".into(), kept);
            fields.remove("skipped");
        })
    }

    /// Open a step that was done or skipped again.
    pub fn reopen_step(&self, task: &str, step: &str) -> Result<()> {
        self.change_step(task, step, |fields| {
            fields.remove("done");
            fields.remove("skipped");
        })
    }

    /// Leave step `step` out: it isn't needed. One that's done stays done.
    pub fn skip_step(&self, task: &str, step: &str, said: &Said) -> Result<()> {
        self.change_step(task, step, |fields| {
            if !fields.contains_key("done") {
                fields.insert("skipped".into(), said.to_json());
            }
        })
    }

    /// Add a step after the others; its id comes back.
    pub fn add_step(&self, task: &str, step: &NewStep) -> Result<String> {
        let last = self
            .read_task(task)?
            .steps
            .last()
            .map_or(0.0, |step| step.position);
        let id = new_id();
        let fields = step_fields(
            &step.title,
            last + 1.0,
            step.agent.as_deref(),
            step.skill.as_deref(),
        );
        self.change_task(task, |task| {
            if let Some(steps) = steps_of(task) {
                steps.insert(id.clone(), fields);
            }
        })?;
        Ok(id)
    }

    /// Give step `step` another title.
    pub fn rename_step(&self, task: &str, step: &str, title: &str) -> Result<()> {
        self.change_step(task, step, |fields| {
            fields.insert("title".into(), title.into());
        })
    }

    /// Say who does step `step`: `agent`, with `skill` of its skills if
    /// it's one, or a person without an agent.
    pub fn assign_step(
        &self,
        task: &str,
        step: &str,
        agent: Option<&str>,
        skill: Option<&str>,
    ) -> Result<()> {
        self.change_step(task, step, |fields| set_who(fields, agent, skill))
    }

    /// Put step `step` at place `to` among the others, counted from 0. One
    /// position changes, halfway between its new neighbours; where they
    /// leave no room, the steps are numbered again.
    pub fn move_step(&self, task: &str, step: &str, to: usize) -> Result<()> {
        let read = self.read_task(task)?;
        if read.step(step).is_none() {
            return Err(self.no_step(task, step));
        }
        let others: Vec<&Step> = read.steps.iter().filter(|other| other.id != step).collect();
        let to = to.min(others.len());
        let before = to.checked_sub(1).map(|n| others[n].position);
        let after = others.get(to).map(|other| other.position);
        let position = match (before, after) {
            (Some(before), Some(after)) => (before + after) / 2.0,
            (Some(before), None) => before + 1.0,
            (None, Some(after)) => after - 1.0,
            (None, None) => 1.0,
        };
        if before.is_none_or(|before| before < position) && after.is_none_or(|after| position < after) {
            return self.change_step(task, step, |fields| {
                fields.insert("position".into(), number(position));
            });
        }
        let mut order: Vec<&str> = others.iter().map(|other| other.id.as_str()).collect();
        order.insert(to, step);
        self.change_task(task, |task| {
            for (n, id) in order.iter().enumerate() {
                if let Some(fields) = steps_of(task).and_then(|steps| steps.get_mut(*id)) {
                    fields["position"] = (n + 1).into();
                }
            }
        })
    }

    /// Take step `step` out of the task. A task keeps one step at least.
    pub fn remove_step(&self, task: &str, step: &str) -> Result<()> {
        let read = self.read_task(task)?;
        if read.step(step).is_none() {
            return Err(self.no_step(task, step));
        }
        if read.steps.len() < 2 {
            return Err(Error::InvalidData {
                path: self.page_dir(task).join(PAGE_META).display().to_string(),
                message: "a task keeps one step at least".into(),
            });
        }
        self.change_task(task, |task| {
            if let Some(steps) = steps_of(task) {
                steps.remove(step);
            }
        })
    }

    /// Plan the steps of task `task` that aren't done yet: `plan` is all of
    /// them from now on, in their order. One with an id is the task's step
    /// of that id, changed; one without is new; an open step the plan
    /// leaves out is removed. What's done or skipped stays as it is, before
    /// the planned ones. The ids of the planned steps come back, in the
    /// plan's order. An error when the plan names a step the task hasn't,
    /// one that's done or skipped, or one twice.
    pub fn plan_steps(&self, task: &str, plan: &[Planned]) -> Result<Vec<String>> {
        let read = self.read_task(task)?;
        let wrong = |message: String| Error::InvalidData {
            path: self.page_dir(task).join(PAGE_META).display().to_string(),
            message,
        };
        let mut ids: Vec<String> = Vec::new();
        for planned in plan {
            let id = match &planned.id {
                None => new_id(),
                Some(id) if ids.contains(id) => {
                    return Err(wrong(format!("step {id:?} is in the plan twice")));
                }
                Some(id) => match read.step(id) {
                    None => return Err(wrong(format!("the task has no step {id:?}"))),
                    Some(step) if step.is_closed() => {
                        return Err(wrong(format!("step {id:?} is done or skipped already")));
                    }
                    Some(_) => id.clone(),
                },
            };
            ids.push(id);
        }
        let closed = read.steps.iter().filter(|step| step.is_closed());
        let first = closed.map(|step| step.position).fold(0.0, f64::max).floor() + 1.0;
        self.change_task(task, |task| {
            let Some(steps) = steps_of(task) else { return };
            for step in read.steps.iter().filter(|step| !step.is_closed()) {
                if !ids.contains(&step.id) {
                    steps.remove(&step.id);
                }
            }
            for (n, (id, planned)) in ids.iter().zip(plan).enumerate() {
                let (agent, skill) = (planned.agent.as_deref(), planned.skill.as_deref());
                let position = first + n as f64;
                // One of the task's keeps what else it holds.
                match steps.get_mut(id).and_then(Value::as_object_mut) {
                    Some(fields) => {
                        fields.insert("title".into(), planned.title.as_str().into());
                        fields.insert("position".into(), number(position));
                        set_who(fields, agent, skill);
                    }
                    None => {
                        steps.insert(id.clone(), step_fields(&planned.title, position, agent, skill));
                    }
                }
            }
        })?;
        Ok(ids)
    }

    /// Mark task `task` done, whatever its steps say: those still open are
    /// skipped, not done, so what was really done stays clear.
    pub fn finish_task(&self, task: &str, said: &Said) -> Result<()> {
        self.change_task(task, |fields| {
            fields.insert("done".into(), said.to_json());
            let steps = fields.get_mut("steps").and_then(Value::as_object_mut);
            for step in steps.into_iter().flat_map(|steps| steps.values_mut()) {
                if let Some(step) = step.as_object_mut()
                    && !step.contains_key("done")
                    && !step.contains_key("skipped")
                {
                    step.insert("skipped".into(), said.to_json());
                }
            }
        })
    }

    /// Open a task that was marked done again: the steps that skipped are
    /// open again too. One skipped by itself before stays skipped.
    pub fn reopen_task(&self, task: &str) -> Result<()> {
        self.change_task(task, |fields| {
            let Some(done) = fields.remove("done") else { return };
            for step in steps_of(fields).into_iter().flat_map(|steps| steps.values_mut()) {
                if let Some(step) = step.as_object_mut()
                    && step
                        .get("skipped")
                        .is_some_and(|skipped| skipped["at"] == done["at"])
                {
                    step.remove("skipped");
                }
            }
        })
    }

    fn no_step(&self, task: &str, step: &str) -> Error {
        Error::InvalidData {
            path: self.page_dir(task).join(PAGE_META).display().to_string(),
            message: format!("the task has no step {step:?}"),
        }
    }

    fn change_task(&self, task: &str, change: impl FnOnce(&mut Map<String, Value>)) -> Result<()> {
        self.read_task(task)?;
        self.update_json(&self.page_dir(task).join(PAGE_META), |meta| {
            if let Some(fields) = meta.get_mut(PAGE_TASK).and_then(Value::as_object_mut) {
                change(fields);
            }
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
            return Err(self.no_step(task, step));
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

/// A new step's fields.
fn step_fields(title: &str, position: f64, agent: Option<&str>, skill: Option<&str>) -> Value {
    let mut fields = Map::new();
    fields.insert("title".into(), title.into());
    fields.insert("position".into(), number(position));
    set_who(&mut fields, agent, skill);
    fields.into()
}

/// Who does a step, in its fields: `agent`, with `skill` of its skills if
/// it's one; a person's step has neither.
fn set_who(fields: &mut Map<String, Value>, agent: Option<&str>, skill: Option<&str>) {
    for (key, value) in [("agent", agent), ("skill", skill.filter(|_| agent.is_some()))] {
        match value {
            Some(value) => fields.insert(key.into(), value.into()),
            None => fields.remove(key),
        };
    }
}

/// A position as it's written: a whole one without a fraction.
fn number(position: f64) -> Value {
    if position.fract() == 0.0 && position.abs() < 1e15 {
        (position as i64).into()
    } else {
        position.into()
    }
}

/// The steps in a page's `task` field.
fn steps_of(task: &mut Map<String, Value>) -> Option<&mut Map<String, Value>> {
    task.get_mut("steps").and_then(Value::as_object_mut)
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

    #[test]
    fn a_task_marked_done_skips_its_open_steps_and_can_be_opened_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task(
                "Ep. 42",
                None,
                &[
                    step("Script", "coach"),
                    step("Edit", "editor"),
                    step("Shorts", "shorts"),
                ],
                100,
            )
            .unwrap();
        let [script, edit, shorts] = [0, 1, 2].map(|n| task.steps[n].id.clone());
        let done = Done {
            at: 150,
            by: None,
            result: "1,840 words".into(),
            pages: vec![],
        };
        ws.finish_step(&task.id, &script, &done).unwrap();

        let said = Said {
            at: 200,
            by: Some(By::Person("me".into())),
        };
        ws.finish_task(&task.id, &said).unwrap();
        let task = ws.read_task(&task.id).unwrap();
        assert_eq!(task.done, Some(said.clone()));
        assert!(task.all_done());
        // What was done stays done; only what was open is skipped.
        assert_eq!(task.step(&script).unwrap().done, Some(done));
        assert_eq!(task.step(&script).unwrap().skipped, None);
        assert_eq!(task.step(&edit).unwrap().skipped, Some(said.clone()));
        assert_eq!(task.step(&edit).unwrap().done, None);

        // A skipped step done after all is done, not skipped.
        let shorts_done = Done {
            at: 300,
            by: None,
            result: String::new(),
            pages: vec![],
        };
        ws.finish_step(&task.id, &shorts, &shorts_done).unwrap();
        assert_eq!(
            ws.read_task(&task.id).unwrap().step(&shorts).unwrap().skipped,
            None
        );

        // A step skipped by itself, before the task was marked done, stays skipped.
        ws.reopen_task(&task.id).unwrap();
        let earlier = Said { at: 310, by: None };
        ws.skip_step(&task.id, &edit, &earlier).unwrap();
        ws.finish_task(&task.id, &Said { at: 320, by: None }).unwrap();
        ws.reopen_task(&task.id).unwrap();
        assert_eq!(
            ws.read_task(&task.id).unwrap().step(&edit).unwrap().skipped,
            Some(earlier)
        );
        ws.reopen_step(&task.id, &edit).unwrap();
        ws.finish_task(&task.id, &said).unwrap();

        ws.reopen_task(&task.id).unwrap();
        let task = ws.read_task(&task.id).unwrap();
        assert_eq!(task.done, None);
        assert_eq!(task.step(&edit).unwrap().skipped, None);
        assert!(task.step(&script).unwrap().done.is_some());
        assert!(!task.all_done());

        assert!(ws.finish_task("..", &said).is_err());
        let page = ws.create_page("Notes", None).unwrap();
        assert!(ws.finish_task(&page, &said).is_err());
    }

    #[test]
    fn steps_are_added_changed_moved_skipped_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task("Ep. 42", None, &[step("Script", "coach")], 100)
            .unwrap();
        let script = task.steps[0].id.clone();
        let titles = |ws: &Workspace| -> Vec<String> {
            let task = ws.read_task(&task.id).unwrap();
            task.steps.iter().map(|s| s.title.clone()).collect()
        };

        // A person's step, then an agent's with its skill.
        let record = ws
            .add_step(
                &task.id,
                &NewStep {
                    title: "Record".into(),
                    ..NewStep::default()
                },
            )
            .unwrap();
        let edit = ws.add_step(&task.id, &step("Edit", "editor")).unwrap();
        assert_eq!(titles(&ws), ["Script", "Record", "Edit"]);
        ws.rename_step(&task.id, &record, "Record it").unwrap();
        ws.assign_step(&task.id, &edit, Some("cutter"), Some("cut"))
            .unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read.step(&record).unwrap().agent, None);
        let cut = read.step(&edit).unwrap();
        assert_eq!(
            (cut.agent.as_deref(), cut.skill.as_deref()),
            (Some("cutter"), Some("cut"))
        );
        // A person has no skill to start.
        ws.assign_step(&task.id, &edit, None, Some("cut")).unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(
            (
                read.step(&edit).unwrap().agent.as_deref(),
                read.step(&edit).unwrap().skill.as_deref()
            ),
            (None, None)
        );

        // Moved to the front, between two, and to the end.
        ws.move_step(&task.id, &edit, 0).unwrap();
        assert_eq!(titles(&ws), ["Edit", "Script", "Record it"]);
        ws.move_step(&task.id, &edit, 1).unwrap();
        assert_eq!(titles(&ws), ["Script", "Edit", "Record it"]);
        ws.move_step(&task.id, &script, 9).unwrap();
        assert_eq!(titles(&ws), ["Edit", "Record it", "Script"]);
        // Only the moved step's position changed.
        assert_eq!(
            ws.read_task(&task.id).unwrap().step(&record).unwrap().position,
            2.0
        );
        assert!(ws.move_step(&task.id, "nostep", 0).is_err());

        // Skipped, and opened again; a done step isn't skipped.
        let said = Said {
            at: 200,
            by: Some(By::Person("me".into())),
        };
        ws.skip_step(&task.id, &record, &said).unwrap();
        assert_eq!(
            ws.read_task(&task.id).unwrap().step(&record).unwrap().skipped,
            Some(said.clone())
        );
        ws.reopen_step(&task.id, &record).unwrap();
        assert_eq!(
            ws.read_task(&task.id).unwrap().step(&record).unwrap().skipped,
            None
        );
        let done = Done {
            at: 300,
            by: None,
            result: String::new(),
            pages: vec![],
        };
        ws.finish_step(&task.id, &script, &done).unwrap();
        ws.skip_step(&task.id, &script, &said).unwrap();
        assert_eq!(
            ws.read_task(&task.id).unwrap().step(&script).unwrap().skipped,
            None
        );

        // Removed, down to the last one, which stays.
        ws.remove_step(&task.id, &edit).unwrap();
        ws.remove_step(&task.id, &record).unwrap();
        assert_eq!(titles(&ws), ["Script"]);
        assert!(ws.remove_step(&task.id, &script).is_err());
        assert!(ws.remove_step(&task.id, &edit).is_err());
        assert!(ws.add_step("..", &NewStep::default()).is_err());
    }

    #[test]
    fn steps_moved_where_no_room_is_left_are_numbered_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task(
                "Ep. 42",
                None,
                &[step("A", "x"), step("B", "x"), step("C", "x")],
                100,
            )
            .unwrap();
        // Two devices each added a step at the same place.
        let meta = ws.page_dir(&task.id).join(PAGE_META);
        ws.update_json(&meta, |meta| {
            for step in meta[PAGE_TASK]["steps"].as_object_mut().unwrap().values_mut() {
                step["position"] = 1.into();
            }
        })
        .unwrap();
        let read = ws.read_task(&task.id).unwrap();
        let last = read.steps[2].id.clone();
        ws.move_step(&task.id, &last, 1).unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read.steps[1].id, last);
        let positions: Vec<f64> = read.steps.iter().map(|s| s.position).collect();
        assert_eq!(positions, [1.0, 2.0, 3.0]);
    }

    #[test]
    fn a_plan_is_the_steps_not_done_yet_and_leaves_what_is_done() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task(
                "Ep. 42",
                None,
                &[
                    step("Script", "coach"),
                    step("Edit", "editor"),
                    step("Shorts", "shorts"),
                ],
                100,
            )
            .unwrap();
        let [script, edit, shorts] = [0, 1, 2].map(|n| task.steps[n].id.clone());
        let done = Done {
            at: 150,
            by: None,
            result: "1,840 words".into(),
            pages: vec![],
        };
        ws.finish_step(&task.id, &script, &done).unwrap();

        let planned = |id: Option<&str>, title: &str, agent: Option<&str>| Planned {
            id: id.map(String::from),
            title: title.into(),
            agent: agent.map(String::from),
            skill: None,
        };
        // A step before Edit, Edit renamed and given to a person, Shorts left out.
        let ids = ws
            .plan_steps(
                &task.id,
                &[
                    planned(None, "Record", None),
                    planned(Some(&edit), "Rough cut", None),
                ],
            )
            .unwrap();
        assert_eq!(ids[1], edit);
        let read = ws.read_task(&task.id).unwrap();
        let titles: Vec<&str> = read.steps.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Script", "Record", "Rough cut"]);
        assert_eq!(read.step(&script).unwrap().done, Some(done));
        assert_eq!(read.step(&edit).unwrap().agent, None);
        assert!(read.step(&shorts).is_none());

        // Not a step that's done, one the task hasn't, or one twice; nothing changes then.
        for wrong in [
            vec![planned(Some(&script), "Script again", None)],
            vec![planned(Some("nostep"), "x", None)],
            vec![planned(Some(&edit), "x", None), planned(Some(&edit), "y", None)],
        ] {
            assert!(ws.plan_steps(&task.id, &wrong).is_err(), "{wrong:?}");
        }
        assert_eq!(ws.read_task(&task.id).unwrap(), read);
    }
}
