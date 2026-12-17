//! Keeping an agent's data small (`docs/agents-design.md`, "Keeping the
//! data small"): what an agent has finished is cleared after its Keep time,
//! `keep_finished` in its agent.json:
//!
//! - its run records that ended;
//! - its Inbox items that were closed;
//! - the finished rows of its own tables: rows whose choice in a select
//!   column is one of that column's `finished` ones (sent, skipped);
//! - the tasks a schedule started for one of its skills, once done, with
//!   nothing of theirs left in the Inbox.
//!
//! Each counts from when it finished: a run's end, an item's close, a
//! row's last edit, a task's last step. What has pages under it is kept,
//! as those are work of their own. Every device clears the same things, as
//! the Keep time syncs: two devices deleting one file merge without a
//! conflict, and a row edited on one device while another cleared it comes
//! back whole.
//!
//! Clearing is one commit of its own ([`CLEARED`]), which the Trash leaves
//! out: what's cleared is gone from the app, and only the history keeps it.

use std::collections::{HashMap, HashSet};
use std::fs;

use serde_json::Value;

use crate::agent::{AGENT_RUNS, RunStatus};
use crate::database::{ColumnType, row_times};
use crate::error::IoContext;
use crate::inbox::AGENT_INBOX;
use crate::skills::page_agent;
use crate::tasks::{By, Task};
use crate::workspace::row_database;
use crate::{Result, SyncEngine, Workspace};

/// The field of agent.json that holds its Keep time.
pub const KEEP_FIELD: &str = "keep_finished";

/// The message of the commit that clears; the Trash leaves its deletions
/// out.
pub const CLEARED: &str = "Clear finished items";

const DAY: i64 = 24 * 60 * 60;

/// How long an agent's finished items are kept.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Keep {
    /// For this many days after they finished.
    Days(i64),
    /// Never cleared.
    Always,
}

impl Keep {
    /// The choices a person has, shortest first.
    pub const CHOICES: [Keep; 5] = [
        Keep::Days(7),
        Keep::Days(30),
        Keep::Days(90),
        Keep::Days(365),
        Keep::Always,
    ];

    /// The Keep time of an agent that has none.
    pub const DEFAULT: Keep = Keep::Days(90);

    /// As agent.json has it: `7d`, `30d`, `90d`, `1y` or `always`.
    pub fn as_str(self) -> &'static str {
        match self {
            Keep::Days(7) => "7d",
            Keep::Days(30) => "30d",
            Keep::Days(90) => "90d",
            Keep::Days(365) => "1y",
            // Not one of the choices: only [`Keep::parse`] makes one.
            Keep::Days(_) => Keep::DEFAULT.as_str(),
            Keep::Always => "always",
        }
    }

    /// One of the choices, as [`Keep::as_str`] writes it.
    pub fn parse(text: &str) -> Option<Keep> {
        Keep::CHOICES.into_iter().find(|k| k.as_str() == text)
    }

    /// Whether what finished at `finished` is cleared at `now`, both in
    /// seconds since the Unix epoch.
    pub fn expired(self, finished: i64, now: i64) -> bool {
        match self {
            Keep::Days(days) => finished + days * DAY <= now,
            Keep::Always => false,
        }
    }
}

/// What was cleared.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Cleared {
    pub runs: usize,
    pub items: usize,
    pub rows: usize,
    pub tasks: usize,
}

impl Cleared {
    pub fn is_empty(&self) -> bool {
        *self == Cleared::default()
    }
}

/// A select column, by id, and its choices that finish a row.
type FinishedChoices = (String, Vec<String>);

/// A page, as clearing needs it.
struct Page {
    id: String,
    meta: Value,
}

impl Workspace {
    /// Agent `id`'s Keep time: [`Keep::DEFAULT`] when it has none, or one
    /// this version can't read.
    pub fn agent_keep(&self, id: &str) -> Keep {
        self.read_agent_json(id)
            .ok()
            .and_then(|manifest| manifest[KEEP_FIELD].as_str().and_then(Keep::parse))
            .unwrap_or(Keep::DEFAULT)
    }

    /// Set agent `id`'s Keep time.
    pub fn set_agent_keep(&self, id: &str, keep: Keep) -> Result<()> {
        self.set_agent_field(id, KEEP_FIELD, Some(keep.as_str().into()))
    }

    /// Clear what every agent finished longer ago than its Keep time, at
    /// `now` (seconds since the Unix epoch). See the module's documentation.
    pub fn clear_finished(&self, now: i64) -> Result<Cleared> {
        let mut cleared = Cleared::default();
        let keeps: HashMap<String, Keep> = self
            .list_agents()?
            .into_iter()
            .map(|agent| {
                let keep = self.agent_keep(&agent);
                (agent, keep)
            })
            .collect();
        let pages: Vec<Page> = self
            .list_pages()?
            .into_iter()
            .filter_map(|id| {
                Some(Page {
                    meta: self.read_page_meta(&id).ok()?,
                    id,
                })
            })
            .collect();
        let parents: HashSet<&str> = pages
            .iter()
            .filter_map(|page| page.meta["parent"].as_str())
            .collect();
        let mut open_tasks: HashSet<String> = HashSet::new();

        for (agent, keep) in &keeps {
            for run in self.list_runs(agent)? {
                let ended = !matches!(run.status, RunStatus::Working | RunStatus::NeedsYou);
                if ended && keep.expired(run.ended.unwrap_or(run.started), now) {
                    self.remove_file(
                        &self
                            .agent_dir(agent)
                            .join(AGENT_RUNS)
                            .join(format!("{}.json", run.id)),
                    )?;
                    cleared.runs += 1;
                }
            }
            for item in self.list_items(agent)? {
                if item.is_open() {
                    open_tasks.extend(item.task);
                    continue;
                }
                if item
                    .closed
                    .as_ref()
                    .is_some_and(|closed| keep.expired(closed.at, now))
                {
                    self.remove_file(
                        &self
                            .agent_dir(agent)
                            .join(AGENT_INBOX)
                            .join(format!("{}.json", item.id)),
                    )?;
                    cleared.items += 1;
                }
            }
        }

        // The agents' tables, with the columns that say a row is finished.
        let mut finished_in: HashMap<String, (Keep, Vec<FinishedChoices>)> = HashMap::new();
        for db in self.list_databases()? {
            let Ok(schema) = self.read_schema(&db) else {
                continue;
            };
            let Some(keep) = schema.agent.as_ref().and_then(|agent| keeps.get(agent)) else {
                continue;
            };
            let columns: Vec<FinishedChoices> = schema
                .columns
                .into_iter()
                .filter(|c| c.kind == ColumnType::Select && !c.finished.is_empty())
                .map(|c| (c.id, c.finished))
                .collect();
            if !columns.is_empty() {
                finished_in.insert(db, (*keep, columns));
            }
        }

        for page in &pages {
            if parents.contains(page.id.as_str()) {
                continue;
            }
            let clear = if let Some(db) = row_database(&page.meta) {
                finished_in.get(db).is_some_and(|(keep, columns)| {
                    let finished = columns.iter().any(|(column, finished)| {
                        page.meta["properties"][column]
                            .as_str()
                            .is_some_and(|choice| finished.iter().any(|f| f == choice))
                    });
                    let edited = row_times(&page.meta).1;
                    finished && edited.is_some_and(|ms| keep.expired(ms / 1000, now))
                })
            } else if let Some(task) = Task::from_meta(&page.id, &page.meta) {
                !open_tasks.contains(&task.id)
                    && self
                        .scheduled_by(&task, &keeps)
                        .zip(finished_at(&task))
                        .is_some_and(|(keep, at)| keep.expired(at, now))
            } else {
                false
            };
            if clear {
                self.delete_page(&page.id)?;
                match row_database(&page.meta) {
                    Some(_) => cleared.rows += 1,
                    None => cleared.tasks += 1,
                }
            }
        }
        Ok(cleared)
    }

    /// The Keep time of the agent whose skill's schedule made `task`;
    /// `None` for a task a person or an agent made. A skill that's gone
    /// leaves the agent of its steps.
    fn scheduled_by(&self, task: &Task, keeps: &HashMap<String, Keep>) -> Option<Keep> {
        let Some(By::Schedule(skill)) = &task.by else {
            return None;
        };
        let meta = self.read_page_meta(skill).ok();
        let agent = meta
            .as_ref()
            .and_then(|meta| page_agent(meta).map(String::from))
            .or_else(|| task.steps.iter().find_map(|step| step.agent.clone()))?;
        Some(keeps.get(&agent).copied().unwrap_or(Keep::DEFAULT))
    }

    fn remove_file(&self, path: &std::path::Path) -> Result<()> {
        match fs::remove_file(path) {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            result => result.at(path),
        }
    }
}

/// When a done task finished: the last that was said of it or its steps.
/// `None` while it isn't done.
fn finished_at(task: &Task) -> Option<i64> {
    if task.done.is_none() && !task.all_done() {
        return None;
    }
    let steps = task.steps.iter().flat_map(|step| {
        let done = step.done.as_ref().map(|d| d.at);
        let skipped = step.skipped.as_ref().map(|s| s.at);
        done.into_iter().chain(skipped)
    });
    task.done.as_ref().map(|d| d.at).into_iter().chain(steps).max()
}

impl SyncEngine {
    /// [`Workspace::clear_finished`], as a commit of its own that the Trash
    /// leaves out.
    pub fn clear_finished(&self, now: i64) -> Result<Cleared> {
        self.edit(CLEARED, |editing| editing.workspace().clear_finished(now))
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;
    use crate::agent::Run;
    use crate::database::ColumnChange;
    use crate::inbox::Report;
    use crate::tasks::{Done, NewStep, Said};

    const NOW: i64 = 1_000 * DAY;

    fn workspace() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let agent = ws.create_agent("Email", "").unwrap();
        (dir, ws, agent)
    }

    #[test]
    fn the_keep_time_reads_back_and_is_90_days_without_one() {
        let (_dir, ws, agent) = workspace();
        assert_eq!(ws.agent_keep(&agent), Keep::Days(90));
        ws.set_agent_keep(&agent, Keep::Days(7)).unwrap();
        assert_eq!(ws.read_agent_json(&agent).unwrap()[KEEP_FIELD], "7d");
        assert_eq!(ws.agent_keep(&agent), Keep::Days(7));
        ws.set_agent_field(&agent, KEEP_FIELD, Some("forever".into()))
            .unwrap();
        assert_eq!(ws.agent_keep(&agent), Keep::DEFAULT);
        for keep in Keep::CHOICES {
            assert_eq!(Keep::parse(keep.as_str()), Some(keep));
        }
        assert!(!Keep::Always.expired(0, NOW));
        assert!(Keep::Days(7).expired(NOW - 7 * DAY, NOW));
        assert!(!Keep::Days(7).expired(NOW - 7 * DAY + 1, NOW));
    }

    #[test]
    fn runs_that_ended_are_cleared_after_the_keep_time() {
        let (_dir, ws, agent) = workspace();
        let run = |status, ended: Option<i64>| {
            let mut run = Run::start("mac", ended.unwrap_or(NOW) - 10);
            run.status = status;
            run.ended = ended;
            ws.write_run(&agent, &run).unwrap();
            run.id
        };
        let old = run(RunStatus::Done, Some(NOW - 91 * DAY));
        run(RunStatus::Failed, Some(NOW - 10 * DAY));
        // Still going, or waiting for a person: kept, however old.
        run(RunStatus::Working, None);
        let mut waits = Run::start("mac", NOW - 200 * DAY);
        waits.status = RunStatus::NeedsYou;
        ws.write_run(&agent, &waits).unwrap();

        assert_eq!(ws.clear_finished(NOW).unwrap().runs, 1);
        let left: Vec<String> = ws.list_runs(&agent).unwrap().into_iter().map(|r| r.id).collect();
        assert_eq!(left.len(), 3);
        assert!(!left.contains(&old));

        ws.set_agent_keep(&agent, Keep::Days(7)).unwrap();
        assert_eq!(ws.clear_finished(NOW).unwrap().runs, 1);
        ws.set_agent_keep(&agent, Keep::Always).unwrap();
        assert!(ws.clear_finished(NOW + 3650 * DAY).unwrap().is_empty());
    }

    #[test]
    fn closed_inbox_items_are_cleared_and_open_ones_kept() {
        let (_dir, ws, agent) = workspace();
        let report = |name: &str| Report {
            name: name.into(),
            title: name.into(),
            ..Report::default()
        };
        let closed = ws.report(&agent, &report("closed"), NOW - 100 * DAY).unwrap().id;
        ws.close_item(&agent, &closed, NOW - 95 * DAY).unwrap();
        let recent = ws.report(&agent, &report("recent"), NOW - 100 * DAY).unwrap().id;
        ws.close_item(&agent, &recent, NOW - DAY).unwrap();
        ws.report(&agent, &report("open"), NOW - 200 * DAY).unwrap();

        assert_eq!(ws.clear_finished(NOW).unwrap().items, 1);
        let names: Vec<String> = ws
            .list_items(&agent)
            .unwrap()
            .into_iter()
            .map(|i| i.name)
            .collect();
        assert_eq!(names, ["recent", "open"]);
    }

    /// A database with a Status column; returns it and the column's id.
    fn drafts(ws: &Workspace, finished: &[&str]) -> (String, String) {
        let db = ws.create_database("Drafts", &[]).unwrap();
        let status = ws.add_column(&db, "Status", ColumnType::Select).unwrap();
        let change = ColumnChange {
            options: Some(vec!["draft".into(), "sent".into(), "skipped".into()]),
            finished: Some(finished.iter().map(|f| f.to_string()).collect()),
            ..ColumnChange::default()
        };
        ws.update_column(&db, &status, &change).unwrap();
        (db, status)
    }

    fn row(ws: &Workspace, (db, status): &(String, String), choice: &str, edited_days_ago: i64) -> String {
        let cells = json!({ status.as_str(): choice });
        let row = ws.add_row(db, cells.as_object().unwrap().clone()).unwrap();
        ws.update_json(&ws.page_dir(&row).join(crate::layout::PAGE_META), |meta| {
            meta["row"]["edited"] = json!((NOW - edited_days_ago * DAY) * 1000);
        })
        .unwrap();
        row
    }

    #[test]
    fn finished_rows_of_an_agents_tables_are_cleared() {
        let (_dir, ws, agent) = workspace();
        let table = drafts(&ws, &["sent", "skipped"]);
        let drafts = table.0.clone();
        let sent = row(&ws, &table, "sent", 100);
        let skipped = row(&ws, &table, "skipped", 10);
        let waiting = row(&ws, &table, "draft", 300);
        let with_page = row(&ws, &table, "sent", 300);
        let note = ws.create_page("Notes on it", Some(&with_page)).unwrap();

        // Nobody's table: kept.
        assert!(ws.clear_finished(NOW).unwrap().is_empty());

        ws.set_database_agent(&drafts, Some(&agent)).unwrap();
        assert_eq!(ws.clear_finished(NOW).unwrap().rows, 1);
        let mut left = ws.list_rows(&drafts).unwrap();
        left.sort();
        let mut kept = vec![skipped, waiting, with_page];
        kept.sort();
        assert_eq!(left, kept);
        assert!(!ws.page_exists(&sent));
        assert!(ws.page_exists(&note));
    }

    #[test]
    fn a_choice_renamed_stays_finished() {
        let (_dir, ws, _agent) = workspace();
        let (db, status) = drafts(&ws, &["sent"]);
        let finished = || {
            ws.read_schema(&db)
                .unwrap()
                .column(&status)
                .unwrap()
                .finished
                .clone()
        };
        ws.change_option(&db, &status, "sent", Some("Sent")).unwrap();
        assert_eq!(finished(), ["Sent"]);
        ws.change_option(&db, &status, "Sent", None).unwrap();
        assert!(finished().is_empty());
    }

    #[test]
    fn done_tasks_a_schedule_made_are_cleared() {
        let (_dir, ws, agent) = workspace();
        let skill = ws.create_skill(&agent, "Triage", "").unwrap();
        let step = NewStep {
            title: "Triage".into(),
            agent: Some(agent.clone()),
            skill: Some(skill.clone()),
        };
        let task = |by: By| {
            let task = ws
                .create_task(
                    "Email, Mon 8:00",
                    Some(&by),
                    std::slice::from_ref(&step),
                    NOW - 200 * DAY,
                )
                .unwrap();
            let done = Done {
                at: NOW - 100 * DAY,
                by: None,
                result: String::new(),
                pages: vec![],
            };
            ws.finish_step(&task.id, &task.steps[0].id, &done).unwrap();
            task.id
        };
        let scheduled = task(By::Schedule(skill.clone()));
        let by_person = task(By::Person("me".into()));
        let open = ws
            .create_task(
                "Email, Tue 8:00",
                Some(&By::Schedule(skill.clone())),
                std::slice::from_ref(&step),
                NOW - 200 * DAY,
            )
            .unwrap()
            .id;
        let marked = ws
            .create_task(
                "Email, Wed 8:00",
                Some(&By::Schedule(skill.clone())),
                std::slice::from_ref(&step),
                NOW - 200 * DAY,
            )
            .unwrap()
            .id;
        ws.finish_task(
            &marked,
            &Said {
                at: NOW - DAY,
                by: None,
            },
        )
        .unwrap();
        // Something of it still in the Inbox: kept.
        let waits = task(By::Schedule(skill.clone()));
        let report = Report {
            name: "reply".into(),
            title: "Reply".into(),
            task: Some(waits.clone()),
            ..Report::default()
        };
        ws.report(&agent, &report, NOW - 100 * DAY).unwrap();

        assert_eq!(ws.clear_finished(NOW).unwrap().tasks, 1);
        assert!(!ws.page_exists(&scheduled));
        for kept in [&by_person, &open, &marked, &waits] {
            assert!(ws.page_exists(kept));
        }
    }
}
