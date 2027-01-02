//! Tasks: work with an end (`docs/tasks-design.md`). A task is a page whose
//! meta.json has a `task` field, as a skill's has `project` and a row's has
//! `row`:
//!
//! ```text
//! pages/<task>/meta.json   {"name": "Triage the inbox, Mon 8:00", "task": {
//!                             "made": <secs>, "by": {"person": "<id>"},
//!                             "project"?: "<project id>",
//!                             "done"?: {"at", "by"},
//!                             "checklist": {"<item>": {"title", "position",
//!                                                      "done"?: {"at", "by"}}}}}
//! ```
//!
//! A task is in one project, which it names, and never moves to another;
//! one without is of no project, as a chat with the assistant is. Its
//! conversations and Inbox items name it.
//!
//! The checklist says which parts are completed, and nothing more: its
//! items have no order that matters (`position` is only where each shows),
//! anyone ticks one and takes a tick back, and a task is never done
//! because its items are ticked. It's done when someone says so (`done`).
//!
//! Items are keyed by id, as columns are, so two devices that change
//! different items, or different fields of one, merge without a conflict.
//! They're added, named, moved, ticked and removed one at a time, as a
//! person does in the window, or planned as a whole, as an agent does
//! ([`Workspace::plan_checklist`]).
//!
//! Until workspace format 6 a task had steps, each a person's or an
//! agent's, done or skipped in their order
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

/// One line of a task's checklist: a part of the work, ticked or not.
#[derive(Debug, Clone, PartialEq)]
pub struct Item {
    pub id: String,
    pub title: String,
    /// Where it shows among the others.
    pub position: f64,
    /// Ticked: by whom and when.
    pub done: Option<Said>,
}

/// An item of a planned checklist: one of the task's by `id`, as it should
/// be from now on, or a new one without.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Planned {
    pub id: Option<String>,
    pub title: String,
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
    /// Said to be done, whatever its checklist says.
    pub done: Option<Said>,
    /// As they show.
    pub checklist: Vec<Item>,
}

impl Task {
    /// The task a page's meta.json holds, if it's one.
    pub fn from_meta(id: &str, meta: &Value) -> Option<Task> {
        let task = meta.get(PAGE_TASK).filter(|task| task.is_object())?;
        let mut checklist: Vec<Item> = task["checklist"]
            .as_object()
            .into_iter()
            .flatten()
            .map(|(id, item)| Item {
                id: id.clone(),
                title: item["title"].as_str().unwrap_or_default().to_string(),
                position: item["position"].as_f64().filter(|p| p.is_finite()).unwrap_or(0.0),
                done: Said::from_json(&item["done"]),
            })
            .collect();
        checklist.sort_by(|a, b| a.position.total_cmp(&b.position).then_with(|| a.id.cmp(&b.id)));
        Some(Task {
            id: id.to_string(),
            title: page_name(meta).to_string(),
            made: task["made"].as_i64().unwrap_or_default(),
            by: By::from_json(&task["by"]),
            project: task["project"].as_str().map(String::from),
            done: Said::from_json(&task["done"]),
            checklist,
        })
    }

    pub fn item(&self, id: &str) -> Option<&Item> {
        self.checklist.iter().find(|item| item.id == id)
    }
}

impl Workspace {
    /// Make a task at the top level, in `project` if one is given, with a
    /// checklist of `items`, by their titles.
    pub fn create_task(
        &self,
        title: &str,
        by: Option<&By>,
        project: Option<&str>,
        items: &[String],
        now: i64,
    ) -> Result<Task> {
        let id = new_id();
        let mut kept = Map::new();
        for (n, item) in items.iter().enumerate() {
            kept.insert(new_id(), item_fields(item, (n + 1) as f64));
        }
        let mut task = json!({ "made": now, "checklist": kept });
        if let Some(by) = by {
            task["by"] = by.to_json();
        }
        if let Some(project) = project {
            task["project"] = project.into();
        }
        // In no folder: a task is in Work, not among the pages.
        let meta = json!({ "id": id, PAGE_NAME: title, "parent": null, "properties": {}, PAGE_TASK: task });
        self.write_new_page(&id, &meta, "")?;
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

    /// Tick item `item` of task `task`. One that's ticked keeps who did.
    pub fn tick_item(&self, task: &str, item: &str, said: &Said) -> Result<()> {
        self.change_item(task, item, |fields| {
            if !fields.contains_key("done") {
                fields.insert("done".into(), said.to_json());
            }
        })
    }

    /// Take the tick of item `item` back.
    pub fn untick_item(&self, task: &str, item: &str) -> Result<()> {
        self.change_item(task, item, |fields| {
            fields.remove("done");
        })
    }

    /// Add an item after the others; its id comes back.
    pub fn add_item(&self, task: &str, title: &str) -> Result<String> {
        let last = self
            .read_task(task)?
            .checklist
            .last()
            .map_or(0.0, |item| item.position);
        let id = new_id();
        self.change_task(task, |task| {
            checklist_of(task).insert(id.clone(), item_fields(title, last + 1.0));
        })?;
        Ok(id)
    }

    /// Give item `item` another title.
    pub fn rename_item(&self, task: &str, item: &str, title: &str) -> Result<()> {
        self.change_item(task, item, |fields| {
            fields.insert("title".into(), title.into());
        })
    }

    /// Show item `item` at place `to` among the others, counted from 0. One
    /// position changes, halfway between its new neighbours; where they
    /// leave no room, the items are numbered again.
    pub fn move_item(&self, task: &str, item: &str, to: usize) -> Result<()> {
        let read = self.read_task(task)?;
        if read.item(item).is_none() {
            return Err(self.no_item(task, item));
        }
        let others: Vec<&Item> = read.checklist.iter().filter(|other| other.id != item).collect();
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
            return self.change_item(task, item, |fields| {
                fields.insert("position".into(), number(position));
            });
        }
        let mut order: Vec<&str> = others.iter().map(|other| other.id.as_str()).collect();
        order.insert(to, item);
        self.change_task(task, |task| {
            for (n, id) in order.iter().enumerate() {
                if let Some(fields) = checklist_of(task).get_mut(*id) {
                    fields["position"] = (n + 1).into();
                }
            }
        })
    }

    /// Take item `item` off the checklist.
    pub fn remove_item(&self, task: &str, item: &str) -> Result<()> {
        if self.read_task(task)?.item(item).is_none() {
            return Err(self.no_item(task, item));
        }
        self.change_task(task, |task| {
            checklist_of(task).remove(item);
        })
    }

    /// Plan the checklist of task `task`: `plan` is all of it from now on,
    /// as it shows. An item with an id is the task's item of that id, with
    /// its tick, under the plan's title; one without is new; an item the
    /// plan leaves out is removed. The ids of the planned items come back,
    /// in the plan's order. An error when the plan names an item the task
    /// hasn't, or one twice.
    pub fn plan_checklist(&self, task: &str, plan: &[Planned]) -> Result<Vec<String>> {
        let read = self.read_task(task)?;
        let wrong = |message: String| Error::InvalidData {
            path: format!("{PAGES_DIR}/{task}/{PAGE_META}"),
            message,
        };
        let mut ids: Vec<String> = Vec::new();
        for planned in plan {
            let id = match &planned.id {
                None => new_id(),
                Some(id) if ids.contains(id) => {
                    return Err(wrong(format!("item {id:?} is in the plan twice")));
                }
                Some(id) if read.item(id).is_none() => {
                    return Err(wrong(format!("the task has no item {id:?}")));
                }
                Some(id) => id.clone(),
            };
            ids.push(id);
        }
        self.change_task(task, |task| {
            let items = checklist_of(task);
            items.retain(|id, _| ids.contains(id));
            for (n, (id, planned)) in ids.iter().zip(plan).enumerate() {
                let position = (n + 1) as f64;
                // One of the task's keeps what else it holds: its tick.
                match items.get_mut(id).and_then(Value::as_object_mut) {
                    Some(fields) => {
                        fields.insert("title".into(), planned.title.as_str().into());
                        fields.insert("position".into(), number(position));
                    }
                    None => {
                        items.insert(id.clone(), item_fields(&planned.title, position));
                    }
                }
            }
        })?;
        Ok(ids)
    }

    /// Say task `task` is done, whatever its checklist says.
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

    fn no_item(&self, task: &str, item: &str) -> Error {
        Error::InvalidData {
            path: format!("{PAGES_DIR}/{task}/{PAGE_META}"),
            message: format!("the task has no item {item:?}"),
        }
    }

    fn change_task(&self, task: &str, change: impl FnOnce(&mut Map<String, Value>)) -> Result<()> {
        self.read_task(task)?;
        self.update_json(&self.page_dir(task)?.join(PAGE_META), |meta| {
            if let Some(fields) = meta.get_mut(PAGE_TASK).and_then(Value::as_object_mut) {
                change(fields);
            }
        })
    }

    fn change_item(
        &self,
        task: &str,
        item: &str,
        change: impl FnOnce(&mut Map<String, Value>),
    ) -> Result<()> {
        if self.read_task(task)?.item(item).is_none() {
            return Err(self.no_item(task, item));
        }
        self.change_task(task, |task| {
            if let Some(fields) = checklist_of(task).get_mut(item).and_then(Value::as_object_mut) {
                change(fields);
            }
        })
    }
}

/// A new item's fields.
pub(crate) fn item_fields(title: &str, position: f64) -> Value {
    json!({ "title": title, "position": number(position) })
}

/// A position as it's written: a whole one without a fraction.
fn number(position: f64) -> Value {
    if position.fract() == 0.0 && position.abs() < 1e15 {
        (position as i64).into()
    } else {
        position.into()
    }
}

/// The checklist in a page's `task` field, which gets one if it has none.
fn checklist_of(task: &mut Map<String, Value>) -> &mut Map<String, Value> {
    let items = task.entry("checklist").or_insert_with(|| json!({}));
    if !items.is_object() {
        *items = json!({});
    }
    items.as_object_mut().expect("just made an object")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn items(titles: &[&str]) -> Vec<String> {
        titles.iter().map(|title| title.to_string()).collect()
    }

    fn titles(task: &Task) -> Vec<&str> {
        task.checklist.iter().map(|item| item.title.as_str()).collect()
    }

    fn said(at: i64) -> Said {
        Said {
            at,
            by: Some(By::Agent("email".into())),
        }
    }

    #[test]
    fn a_task_is_a_page_in_a_project_with_a_checklist() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let by = By::Schedule("skill".into());
        let task = ws
            .create_task(
                "Email, Mon 8:00",
                Some(&by),
                Some("email"),
                &items(&["Triage", "Report"]),
                100,
            )
            .unwrap();
        assert!(ws.page_exists(&task.id));
        assert!(is_task(&ws.read_page_meta(&task.id).unwrap()));
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read, task);
        assert_eq!(read.title, "Email, Mon 8:00");
        assert_eq!(read.by, Some(by));
        assert_eq!(read.project.as_deref(), Some("email"));
        assert_eq!(titles(&read), ["Triage", "Report"]);
        assert_eq!(ws.list_tasks().unwrap(), [read]);

        // One of no project, with nothing to tick.
        let loose = ws.create_task("Plan the week", None, None, &[], 200).unwrap();
        assert_eq!((loose.project, loose.checklist.len()), (None, 0));

        // An ordinary page is none.
        let page = ws.create_page("Notes", None).unwrap();
        assert!(ws.read_task(&page).is_err());
        assert_eq!(ws.list_tasks().unwrap().len(), 2);
    }

    #[test]
    fn an_item_is_ticked_and_the_tick_taken_back_and_neither_says_the_task_is_done() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task("Ep. 42", None, None, &items(&["Edit"]), 100)
            .unwrap();
        let edit = task.checklist[0].id.clone();
        ws.tick_item(&task.id, &edit, &said(200)).unwrap();
        // Ticked again, it keeps who ticked it first.
        ws.tick_item(&task.id, &edit, &said(300)).unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read.checklist[0].done, Some(said(200)));
        // Every item ticked, the task is as open as before.
        assert_eq!(read.done, None);

        assert!(ws.tick_item(&task.id, "noitem", &said(200)).is_err());
        // Nothing outside the pages is a task.
        for id in ["", "..", "../pages/x", "a/b"] {
            assert!(ws.read_task(id).is_err(), "{id}");
            assert!(ws.tick_item(id, &edit, &said(200)).is_err(), "{id}");
        }

        ws.untick_item(&task.id, &edit).unwrap();
        assert_eq!(ws.read_task(&task.id).unwrap().checklist[0].done, None);
    }

    #[test]
    fn a_task_is_done_when_someone_says_so_and_can_be_opened_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task("Ep. 42", None, None, &items(&["Edit", "Publish"]), 100)
            .unwrap();
        ws.tick_item(&task.id, &task.checklist[0].id, &said(150)).unwrap();
        ws.finish_task(&task.id, &said(200)).unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read.done, Some(said(200)));
        // What wasn't ticked stays unticked: it says what was completed.
        let ticked: Vec<bool> = read.checklist.iter().map(|item| item.done.is_some()).collect();
        assert_eq!(ticked, [true, false]);

        ws.reopen_task(&task.id).unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read.done, None);
        assert!(read.checklist[0].done.is_some());
    }

    #[test]
    fn items_are_added_named_moved_and_removed() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws.create_task("Ep. 42", None, None, &[], 100).unwrap();
        let script = ws.add_item(&task.id, "Script").unwrap();
        let record = ws.add_item(&task.id, "Record").unwrap();
        let edit = ws.add_item(&task.id, "Edit").unwrap();
        ws.rename_item(&task.id, &record, "Record it").unwrap();
        ws.move_item(&task.id, &edit, 0).unwrap();
        assert_eq!(
            titles(&ws.read_task(&task.id).unwrap()),
            ["Edit", "Script", "Record it"]
        );
        ws.move_item(&task.id, &edit, 9).unwrap();
        ws.remove_item(&task.id, &script).unwrap();
        assert_eq!(titles(&ws.read_task(&task.id).unwrap()), ["Record it", "Edit"]);
        // The last one goes too: a task needs no checklist.
        ws.remove_item(&task.id, &record).unwrap();
        ws.remove_item(&task.id, &edit).unwrap();
        assert!(ws.read_task(&task.id).unwrap().checklist.is_empty());
        assert!(ws.remove_item(&task.id, &edit).is_err());
        assert!(ws.rename_item(&task.id, &edit, "x").is_err());
        assert!(ws.move_item(&task.id, &edit, 0).is_err());
    }

    #[test]
    fn items_moved_where_no_room_is_left_are_numbered_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task("Ep. 42", None, None, &items(&["A", "B", "C"]), 100)
            .unwrap();
        let c = task.checklist[2].id.clone();
        // Always between the same two: the room halves until none is left.
        for _ in 0..80 {
            ws.move_item(&task.id, &c, 1).unwrap();
            let b = ws.read_task(&task.id).unwrap().checklist[2].id.clone();
            ws.move_item(&task.id, &b, 1).unwrap();
        }
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(read.checklist.len(), 3);
        assert_eq!(read.checklist[0].title, "A");
        let positions: Vec<f64> = read.checklist.iter().map(|item| item.position).collect();
        assert!(
            positions.windows(2).all(|pair| pair[0] < pair[1]),
            "{positions:?}"
        );
    }

    #[test]
    fn a_plan_is_the_whole_checklist_and_keeps_the_ticks_of_what_stays() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws
            .create_task("Ep. 42", None, None, &items(&["Script", "Record", "Edit"]), 100)
            .unwrap();
        let [script, record, edit] = [0, 1, 2].map(|n| task.checklist[n].id.clone());
        ws.tick_item(&task.id, &script, &said(200)).unwrap();
        let keep = |id: &str, title: &str| Planned {
            id: Some(id.into()),
            title: title.into(),
        };
        let new = |title: &str| Planned {
            id: None,
            title: title.into(),
        };
        let ids = ws
            .plan_checklist(
                &task.id,
                &[keep(&edit, "Edit it"), new("Thumbnail"), keep(&script, "Script")],
            )
            .unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert_eq!(titles(&read), ["Edit it", "Thumbnail", "Script"]);
        assert_eq!(
            ids,
            read.checklist
                .iter()
                .map(|item| item.id.clone())
                .collect::<Vec<_>>()
        );
        // What stayed keeps its tick, and what the plan left out is gone.
        assert_eq!(read.item(&script).unwrap().done, Some(said(200)));
        assert!(read.item(&record).is_none());

        for wrong in [
            vec![keep("noitem", "x")],
            vec![keep(&edit, "x"), keep(&edit, "y")],
            vec![keep(&record, "Record")],
        ] {
            assert!(ws.plan_checklist(&task.id, &wrong).is_err());
        }
        assert_eq!(
            titles(&ws.read_task(&task.id).unwrap()),
            ["Edit it", "Thumbnail", "Script"]
        );
        // An empty plan clears it.
        ws.plan_checklist(&task.id, &[]).unwrap();
        assert!(ws.read_task(&task.id).unwrap().checklist.is_empty());
    }
}
