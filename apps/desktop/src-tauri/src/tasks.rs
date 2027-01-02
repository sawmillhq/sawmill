//! Tasks (`docs/tasks-design.md`): pages with a checklist (`docsync::tasks`)
//! that gather the conversations and Inbox items of one piece of work, in
//! one project. A skill that's started makes one here, the MCP server makes
//! one when a conversation without a task reports an Inbox item, and a
//! conversation names the task it works on, which its agent is told with
//! each question. Where a task stands is worked out in the window, from its
//! conversations and items (activity.ts). A task is done when someone says
//! so: a person here, which closes its Inbox items, or its agent with
//! `finish`. Its checklist only says which parts are completed: the person
//! changes and ticks it here (`ChecklistEdit`), and its agent through the
//! MCP server (`mcp/tools/tasks.rs`). The to-do items in its page say so
//! too, and are counted whenever the tasks are listed (`docsync::todos`):
//! the checklist becomes those with #551.

use std::path::PathBuf;

use docsync::tasks::{By, Said, Task};
use docsync::{Workspace, todos};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::{self, AppState, CmdResult};
use crate::util::now_secs;
use crate::{devlog, inbox};

/// A task as the window lists it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskSummary {
    id: String,
    title: String,
    /// Seconds since the Unix epoch.
    made: i64,
    /// The project it's in, by id; null: of no project.
    project: Option<String>,
    /// When it was said to be done, in seconds since the Unix epoch; null
    /// until someone did.
    done: Option<i64>,
    checklist: Vec<ItemSummary>,
    /// The to-do items in its page's text, counted now.
    todos: TodoCount,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ItemSummary {
    id: String,
    title: String,
    /// When it was ticked, in seconds since the Unix epoch; null otherwise.
    done: Option<i64>,
}

/// How many to-do items a page has, and how many of them are ticked.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TodoCount {
    ticked: usize,
    total: usize,
}

/// `task` as the window lists it, with the to-do items of its page counted.
fn summary(ws: &Workspace, task: Task) -> TaskSummary {
    let todos = todos::count(&ws.read_body(&task.id).unwrap_or_default());
    TaskSummary {
        todos: TodoCount {
            ticked: todos.ticked,
            total: todos.total,
        },
        id: task.id,
        title: task.title,
        made: task.made,
        project: task.project,
        done: task.done.map(|said| said.at),
        checklist: task
            .checklist
            .into_iter()
            .map(|item| ItemSummary {
                id: item.id,
                title: item.title,
                done: item.done.map(|said| said.at),
            })
            .collect(),
    }
}

/// The task for skill `skill` of `project`, started now, in that
/// project: its id. The skill says what to do; the task has no checklist
/// until someone gives it one.
pub fn start(ws: &Workspace, project: &str, skill: &str, title: &str, by: &By) -> CmdResult<String> {
    ws.read_skill(project, skill)
        .map_err(|_| "This skill isn't its project's any more.")?;
    let task = ws
        .create_task(title, Some(by), Some(project), &[], now_secs())
        .map_err(|e| e.to_string())?;
    Ok(task.id)
}

/// Whether `task` is a task of the workspace.
pub fn exists(ws: &Workspace, task: &str) -> bool {
    ws.read_task(task).is_ok()
}

/// Whether `task` is one a conversation of `project` can work on: a task
/// of that project. A task never moves to another.
pub fn in_project(ws: &Workspace, task: &str, project: &str) -> bool {
    ws.read_task(task)
        .is_ok_and(|task| task.project.as_deref() == Some(project))
}

/// A conversation on task `task` starts or goes on: a task that was done
/// is open again, so the work is back in its project
/// (`docs/tasks-design.md`, "Done can be undone").
pub fn carry_on(ws: &Workspace, task: &str) {
    if ws.read_task(task).is_ok_and(|task| task.done.is_some())
        && let Err(e) = ws.reopen_task(task)
    {
        devlog::warn("tasks", format!("Couldn't open task {task} again: {e}"));
    }
}

/// What `finish` answers in a conversation that works on no task: the
/// conversation itself is done, which the app takes from here (`chat.rs`).
pub fn conversation_done() -> serde_json::Value {
    serde_json::json!({ "ok": true, "done": "conversation" })
}

/// Whether what `finish` answered (`result`) says the conversation is done.
pub fn ends_conversation(result: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(result).is_ok_and(|result| result["done"] == "conversation")
}

/// Task `task` is done, said by `by`: its open Inbox items leave the Inbox.
/// Its checklist stays as it is. Stopping a conversation at work on it is
/// the window's, which knows of them.
pub fn finish(ws: &Workspace, task: &str, by: Option<By>) -> CmdResult<()> {
    ws.read_task(task)
        .map_err(|_| "This task isn't in the workspace any more.")?;
    let now = now_secs();
    for item in inbox::list(ws)
        .into_iter()
        .filter(|item| item.task.as_deref() == Some(task))
    {
        if let Err(e) = ws.close_item(&item.agent, &item.id, now) {
            devlog::warn(
                "tasks",
                format!("Couldn't close item {} of task {task}: {e}", item.id),
            );
        }
    }
    ws.finish_task(task, &Said { at: now, by })
        .map_err(|e| e.to_string())
}

/// The longest an item's title is, in characters.
const MAX_TITLE: usize = 80;

/// As much of a task's text as goes with each question, in characters.
const MAX_TOLD_TEXT: usize = 4000;

/// An item's title as it's kept: one line, with something in it.
pub fn item_title(title: &str) -> CmdResult<String> {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        return Err("An item needs a title.".into());
    }
    if title.chars().count() > MAX_TITLE {
        return Err(format!(
            "An item's title is at most {MAX_TITLE} characters: the rest goes in the task's page."
        ));
    }
    Ok(title)
}

/// A change to the checklist of a task, as the person makes it in the
/// task's view.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ChecklistEdit {
    /// A new item after the others.
    Add {
        title: String,
    },
    Rename {
        item: String,
        title: String,
    },
    /// To place `to` among the other items, counted from 0.
    Move {
        item: String,
        to: usize,
    },
    Tick {
        item: String,
    },
    /// Take its tick back.
    Untick {
        item: String,
    },
    Remove {
        item: String,
    },
}

/// Make `change` to the checklist of task `task`, said by `by`.
pub fn edit(ws: &Workspace, task: &str, change: ChecklistEdit, by: Option<By>) -> CmdResult<()> {
    ws.read_task(task)
        .map_err(|_| "This task isn't in the workspace any more.")?;
    let gone = |_| "This item isn't on its task's checklist any more.".to_string();
    match change {
        ChecklistEdit::Add { title } => ws
            .add_item(task, &item_title(&title)?)
            .map(drop)
            .map_err(|e| e.to_string()),
        ChecklistEdit::Rename { item, title } => {
            ws.rename_item(task, &item, &item_title(&title)?).map_err(gone)
        }
        ChecklistEdit::Move { item, to } => ws.move_item(task, &item, to).map_err(gone),
        ChecklistEdit::Tick { item } => {
            let said = Said { at: now_secs(), by };
            ws.tick_item(task, &item, &said).map_err(gone)
        }
        ChecklistEdit::Untick { item } => ws.untick_item(task, &item).map_err(gone),
        ChecklistEdit::Remove { item } => ws.remove_item(task, &item).map_err(gone),
    }
}

/// What the agent is told with each question of a conversation on task
/// `task`: the task's title, its checklist with what's ticked, and its
/// text. None when the task is gone.
pub fn told(ws: &Workspace, task: &str) -> Option<String> {
    let task = ws.read_task(task).ok()?;
    let mut text = format!(
        "This conversation works on the task “{}” (page id {}).",
        if task.title.is_empty() {
            "Untitled"
        } else {
            &task.title
        },
        task.id
    );
    if task.checklist.is_empty() {
        text.push_str(" It has no checklist.");
    } else {
        text.push_str(" Its checklist, which says what parts are completed:");
        for item in &task.checklist {
            let mark = if item.done.is_some() { "x" } else { " " };
            text.push_str(&format!("\n- [{mark}] {} (item id {})", item.title, item.id));
        }
    }
    let body = ws.read_body(&task.id).unwrap_or_default();
    let body = body.trim();
    if !body.is_empty() {
        text.push_str("\nThe text of the task's page:\n");
        match body.char_indices().nth(MAX_TOLD_TEXT) {
            None => text.push_str(body),
            Some((end, _)) => {
                text.push_str(&body[..end]);
                text.push_str("…\n(It goes on: read the page for the rest.)");
            }
        }
    }
    Some(text)
}

/// The workspace's tasks, the newest first.
#[tauri::command]
pub async fn task_list(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<Vec<TaskSummary>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("task_list", move || {
        let ws = Workspace::new(&root);
        let tasks = ws.list_tasks().unwrap_or_default();
        Ok(tasks.into_iter().map(|task| summary(&ws, task)).collect())
    })
    .await
}

/// Start skill `skill` of `project` as the task `title`: by the person, or by
/// its schedule. Its conversation goes on the task this gives.
#[tauri::command]
pub async fn task_start(
    state: State<'_, AppState>,
    workspace: PathBuf,
    project: String,
    skill: String,
    title: String,
    scheduled: bool,
) -> CmdResult<String> {
    state
        .change(&workspace, "task_start", move |engine| {
            let by = match engine.writer().person_id {
                _ if scheduled => By::Schedule(skill.clone()),
                Some(person) => By::Person(person),
                None => By::Schedule(skill.clone()),
            };
            let task = start(&Workspace::new(engine.root()), &project, &skill, &title, &by)?;
            devlog::debug(
                "tasks",
                format!("Started skill {skill} of project {project} as task {task}"),
            );
            Ok(task)
        })
        .await
}

/// The person changes the checklist of task `task` (`edit`).
#[tauri::command]
pub async fn task_edit(
    state: State<'_, AppState>,
    workspace: PathBuf,
    task: String,
    change: ChecklistEdit,
) -> CmdResult<()> {
    state
        .change(&workspace, "task_edit", move |engine| {
            let by = engine.writer().person_id.map(By::Person);
            edit(&Workspace::new(engine.root()), &task, change, by)?;
            Ok(())
        })
        .await
}

/// The person marks task `task` done (`finish`).
#[tauri::command]
pub async fn task_finish(state: State<'_, AppState>, workspace: PathBuf, task: String) -> CmdResult<()> {
    state
        .change(&workspace, "task_finish", move |engine| {
            let by = engine.writer().person_id.map(By::Person);
            finish(&Workspace::new(engine.root()), &task, by)?;
            devlog::debug("tasks", format!("Marked task {task} done"));
            Ok(())
        })
        .await
}

/// The person opens task `task` again, which was done.
#[tauri::command]
pub async fn task_reopen(state: State<'_, AppState>, workspace: PathBuf, task: String) -> CmdResult<()> {
    state
        .change(&workspace, "task_reopen", move |engine| {
            Workspace::new(engine.root())
                .reopen_task(&task)
                .map_err(|_| "This task isn't in the workspace any more.")?;
            devlog::debug("tasks", format!("Opened task {task} again"));
            Ok(())
        })
        .await
}

#[cfg(test)]
mod tests {
    use docsync::inbox::Report;

    use super::*;

    #[test]
    fn a_started_skill_is_a_task_in_its_project_which_its_agent_is_told() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_project("Email", "").unwrap();
        let skill = ws
            .create_skill(&email, "Triage the inbox", "Read it all.")
            .unwrap();
        assert!(start(&ws, &email, "nothing", "x", &By::Schedule("nothing".into())).is_err());

        let by = By::Schedule(skill.clone());
        let on = start(&ws, &email, &skill, "Triage the inbox, Mon 8:00", &by).unwrap();
        let task = ws.read_task(&on).unwrap();
        assert_eq!(task.title, "Triage the inbox, Mon 8:00");
        assert_eq!(task.project.as_deref(), Some(email.as_str()));
        assert!(task.checklist.is_empty());
        assert!(exists(&ws, &on) && !exists(&ws, "nothing"));
        // A task is its project's, and no other's.
        let video = ws.create_project("Video", "").unwrap();
        assert!(in_project(&ws, &on, &email) && !in_project(&ws, &on, &video));

        let told_first = told(&ws, &on).unwrap();
        assert_eq!(
            told_first,
            format!(
                "This conversation works on the task “Triage the inbox, Mon 8:00” (page id {on}). It has no checklist."
            )
        );
        assert_eq!(told(&ws, "nothing"), None);
    }

    #[test]
    fn a_task_is_listed_with_the_to_dos_of_its_page_counted() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws.create_task("Ep. 42", None, None, &[], 1).unwrap();
        let count = |ws: &Workspace| summary(ws, ws.read_task(&task.id).unwrap()).todos;
        // No page text yet, and then one without to-dos.
        assert_eq!(count(&ws), TodoCount { ticked: 0, total: 0 });
        ws.write_body(&task.id, "The hook comes first.\n").unwrap();
        assert_eq!(count(&ws), TodoCount { ticked: 0, total: 0 });

        ws.write_body(
            &task.id,
            "- [x] Script\n- [ ] Rough cut\n  - [x] Cut the pauses\n\nNotes.\n",
        )
        .unwrap();
        assert_eq!(count(&ws), TodoCount { ticked: 2, total: 3 });
        // Every one ticked: the task is as open as it was.
        ws.write_body(&task.id, "- [x] Script\n- [x] Rough cut\n")
            .unwrap();
        let listed = summary(&ws, ws.read_task(&task.id).unwrap());
        assert_eq!(
            (listed.todos, listed.done),
            (TodoCount { ticked: 2, total: 2 }, None)
        );
    }

    #[test]
    fn an_agent_is_told_the_checklist_with_its_ticks_and_the_tasks_text() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let items = ["Script".to_string(), "Record".to_string()];
        let task = ws.create_task("Ep. 42", None, None, &items, 1).unwrap();
        let [script, record] = [0, 1].map(|n| task.checklist[n].id.clone());
        edit(&ws, &task.id, ChecklistEdit::Tick { item: script.clone() }, None).unwrap();
        ws.write_body(&task.id, "The hook comes first.\n").unwrap();
        assert_eq!(
            told(&ws, &task.id).unwrap(),
            format!(
                "This conversation works on the task “Ep. 42” (page id {}). Its checklist, which says what \
                 parts are completed:\n- [x] Script (item id {script})\n- [ ] Record (item id {record})\n\
                 The text of the task's page:\nThe hook comes first.",
                task.id
            )
        );
        // A long text is cut, with a pointer to the page.
        ws.write_body(&task.id, &"é".repeat(MAX_TOLD_TEXT + 10)).unwrap();
        let long = told(&ws, &task.id).unwrap();
        assert!(long.ends_with("…\n(It goes on: read the page for the rest.)"));
        assert!(long.chars().count() < MAX_TOLD_TEXT + 400);
    }

    #[test]
    fn a_task_said_done_closes_its_inbox_items_and_carrying_on_opens_it_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_project("Email", "").unwrap();
        let items = ["Read".to_string(), "Answer".to_string()];
        let task = ws.create_task("Mail", None, Some(&email), &items, 1).unwrap();
        let other = ws.create_task("Other", None, Some(&email), &[], 1).unwrap();
        let report = |name: &str, task: &str| Report {
            name: name.into(),
            title: name.into(),
            task: Some(task.into()),
            ..Report::default()
        };
        ws.report(&email, &report("reply", &task.id), 2).unwrap();
        ws.report(&email, &report("else", &other.id), 2).unwrap();
        let tick = ChecklistEdit::Tick {
            item: task.checklist[0].id.clone(),
        };
        edit(&ws, &task.id, tick, None).unwrap();

        // Every item ticked or not, it's done only when someone says so.
        assert!(ws.read_task(&task.id).unwrap().done.is_none());
        finish(&ws, &task.id, Some(By::Person("me".into()))).unwrap();
        let read = ws.read_task(&task.id).unwrap();
        assert!(read.done.is_some());
        let ticked: Vec<bool> = read.checklist.iter().map(|item| item.done.is_some()).collect();
        assert_eq!(ticked, [true, false]);
        let open: Vec<String> = ws
            .list_items(&email)
            .unwrap()
            .into_iter()
            .filter(|item| item.is_open())
            .map(|item| item.name)
            .collect();
        assert_eq!(open, ["else"]);
        assert!(finish(&ws, "nothing", None).is_err());

        // A conversation that goes on in it opens it again; an open one stays as it is.
        carry_on(&ws, &task.id);
        assert!(ws.read_task(&task.id).unwrap().done.is_none());
        carry_on(&ws, &other.id);
        carry_on(&ws, "nothing");
    }

    #[test]
    fn a_person_changes_the_checklist_and_takes_a_tick_back() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws.create_task("Ep. 42", None, None, &[], 1).unwrap().id;
        let add = |title: &str| {
            let title = title.to_string();
            edit(&ws, &task, ChecklistEdit::Add { title }, None)
        };
        add("  Script   the hook ").unwrap();
        add("Record").unwrap();
        assert_eq!(add(" ").unwrap_err(), "An item needs a title.");
        assert!(
            add(&"x".repeat(MAX_TITLE + 1))
                .unwrap_err()
                .contains("at most 80")
        );
        let read = || ws.read_task(&task).unwrap();
        let titles = || -> Vec<String> { read().checklist.into_iter().map(|i| i.title).collect() };
        assert_eq!(titles(), ["Script the hook", "Record"]);
        let [script, record] = [0, 1].map(|n| read().checklist[n].id.clone());

        let by = Some(By::Person("me".into()));
        let item = script.clone();
        edit(&ws, &task, ChecklistEdit::Tick { item }, by.clone()).unwrap();
        assert_eq!(read().item(&script).unwrap().done.as_ref().unwrap().by, by);
        let item = script.clone();
        edit(&ws, &task, ChecklistEdit::Untick { item }, None).unwrap();
        assert!(read().item(&script).unwrap().done.is_none());

        let (item, title) = (record.clone(), "Record it".to_string());
        edit(&ws, &task, ChecklistEdit::Rename { item, title }, None).unwrap();
        let item = record.clone();
        edit(&ws, &task, ChecklistEdit::Move { item, to: 0 }, None).unwrap();
        assert_eq!(titles(), ["Record it", "Script the hook"]);
        let item = script.clone();
        edit(&ws, &task, ChecklistEdit::Remove { item }, None).unwrap();
        let item = record.clone();
        edit(&ws, &task, ChecklistEdit::Remove { item }, None).unwrap();
        assert!(read().checklist.is_empty());
        let gone = edit(&ws, &task, ChecklistEdit::Tick { item: script }, None).unwrap_err();
        assert_eq!(gone, "This item isn't on its task's checklist any more.");
        let add = ChecklistEdit::Add { title: "x".into() };
        assert!(edit(&ws, "nothing", add, None).is_err());
    }
}
