//! Tasks (`docs/tasks-design.md`): pages with steps (`docsync::tasks`)
//! that gather the conversations and Inbox items of one piece of work. A
//! skill that's started makes one here, the MCP server makes one when a
//! conversation without a task reports an Inbox item, and a conversation
//! names the task and step it works on, which its agent is told with each
//! question and finishes with `finish`. Where a task stands is worked out
//! in the window, from its conversations and items (activity.ts). A person
//! can mark a whole task done, whatever its steps say, which skips the
//! steps left and closes its Inbox items, and open it again. Its steps are
//! the person's to add and change (`StepEdit`), and its agents' to plan
//! (`mcp/tools/tasks.rs`).

use std::path::PathBuf;

use docsync::Workspace;
use docsync::tasks::{By, Done, NewStep, Said, Step, Task};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::{self, AppState, CmdResult};
use crate::util::now_secs;
use crate::{devlog, inbox};

/// The task and step a conversation works on, by id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnTask {
    pub task: String,
    pub step: String,
}

/// A task as the window lists it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskSummary {
    id: String,
    title: String,
    /// Seconds since the Unix epoch.
    made: i64,
    /// When it was marked done, in seconds since the Unix epoch; null
    /// unless someone did.
    done: Option<i64>,
    steps: Vec<StepSummary>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StepSummary {
    id: String,
    title: String,
    agent: Option<String>,
    skill: Option<String>,
    /// When it was said to be done, in seconds since the Unix epoch, and
    /// what came of it; null while it's open.
    done: Option<i64>,
    result: Option<String>,
    /// The pages it made or changed, by id.
    pages: Vec<String>,
    /// When it was skipped, by itself or as its task was marked done; null
    /// otherwise.
    skipped: Option<i64>,
}

impl From<Task> for TaskSummary {
    fn from(task: Task) -> Self {
        TaskSummary {
            id: task.id,
            title: task.title,
            made: task.made,
            done: task.done.map(|said| said.at),
            steps: task
                .steps
                .into_iter()
                .map(|step| StepSummary {
                    done: step.done.as_ref().map(|done| done.at),
                    result: step
                        .done
                        .as_ref()
                        .map(|done| done.result.clone())
                        .filter(|r| !r.is_empty()),
                    pages: step.done.map(|done| done.pages).unwrap_or_default(),
                    skipped: step.skipped.map(|said| said.at),
                    id: step.id,
                    title: step.title,
                    agent: step.agent,
                    skill: step.skill,
                })
                .collect(),
        }
    }
}

/// The task for skill `skill` of `agent`, started now: one step, the skill.
pub fn start(ws: &Workspace, agent: &str, skill: &str, title: &str, by: &By) -> CmdResult<OnTask> {
    let found = ws
        .read_skill(agent, skill)
        .map_err(|_| "This skill isn't its project's any more.")?;
    let step = NewStep {
        title: found.title,
        agent: Some(agent.to_string()),
        skill: Some(skill.to_string()),
    };
    let task = ws
        .create_task(title, Some(by), &[step], now_secs())
        .map_err(|e| e.to_string())?;
    Ok(OnTask {
        step: task.steps[0].id.clone(),
        task: task.id,
    })
}

/// Whether `on` names a task of the workspace and one of its steps.
pub fn exists(ws: &Workspace, on: &OnTask) -> bool {
    ws.read_task(&on.task)
        .is_ok_and(|task| task.step(&on.step).is_some())
}

/// A step is on its way again: a new conversation on a step that was done
/// opens it again, and its task too if it was marked done
/// (`docs/tasks-design.md`, "Done can be undone").
pub fn reopen(ws: &Workspace, on: &OnTask) {
    let Ok(task) = ws.read_task(&on.task) else {
        return;
    };
    if task.done.is_some()
        && let Err(e) = ws.reopen_task(&on.task)
    {
        devlog::warn("tasks", format!("Couldn't open task {} again: {e}", on.task));
    }
    if task.step(&on.step).is_some_and(|step| step.done.is_some())
        && let Err(e) = ws.reopen_step(&on.task, &on.step)
    {
        devlog::warn("tasks", format!("Couldn't open step {} again: {e}", on.step));
    }
}

/// A conversation on a task goes on: when the whole task was done, the
/// task and the conversation's step are open again, as with a new
/// conversation (`reopen`), so the work is back with its agent. A done step
/// of a task that's still open stays done.
pub fn carry_on(ws: &Workspace, on: &OnTask) {
    if ws
        .read_task(&on.task)
        .is_ok_and(|task| task.done.is_some() || task.all_done())
    {
        reopen(ws, on);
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

/// The person marks task `task` done, whatever its steps say: the steps
/// left are skipped, and its open Inbox items leave the Inbox. Stopping a
/// conversation at work on it is the window's, which knows of them.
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

/// The longest a step's title is, in characters.
const MAX_TITLE: usize = 80;

/// As much of a task's text as goes with each question, in characters.
const MAX_TOLD_TEXT: usize = 4000;

/// A step's title as it's kept: one line, with something in it.
pub fn step_title(title: &str) -> CmdResult<String> {
    let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
    if title.is_empty() {
        return Err("A step needs a title.".into());
    }
    if title.chars().count() > MAX_TITLE {
        return Err(format!(
            "A step's title is at most {MAX_TITLE} characters: the rest goes in the task's page."
        ));
    }
    Ok(title)
}

/// Refuse who does a step unless it's a person (no agent), or an agent of
/// the workspace with, if one is named, a skill of its own. The ids come
/// from the window or an AI and name folders.
pub fn check_who(ws: &Workspace, agent: Option<&str>, skill: Option<&str>) -> CmdResult<()> {
    match (agent, skill) {
        (None, _) => Ok(()),
        (Some(agent), _) if !ws.list_agents().unwrap_or_default().iter().any(|id| id == agent) => {
            Err("This project isn't in the workspace any more.".into())
        }
        (Some(_), None) => Ok(()),
        (Some(agent), Some(skill)) => ws
            .read_skill(agent, skill)
            .map(drop)
            .map_err(|_| "This skill isn't its project's any more.".into()),
    }
}

/// A change to the steps of a task, as the person makes it in the task's
/// view.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum StepEdit {
    /// A new step after the others: a person's without an agent.
    Add {
        title: String,
        agent: Option<String>,
        skill: Option<String>,
    },
    Rename {
        step: String,
        title: String,
    },
    /// Who does it: a person (no agent), or an agent and one of its skills.
    Assign {
        step: String,
        agent: Option<String>,
        skill: Option<String>,
    },
    /// To place `to` among the other steps, counted from 0.
    Move {
        step: String,
        to: usize,
    },
    Skip {
        step: String,
    },
    /// A step that was done or skipped is open again.
    Reopen {
        step: String,
    },
    Remove {
        step: String,
    },
}

/// Make `change` to the steps of task `task`, said by `by`.
pub fn edit(ws: &Workspace, task: &str, change: StepEdit, by: Option<By>) -> CmdResult<()> {
    let read = ws
        .read_task(task)
        .map_err(|_| "This task isn't in the workspace any more.")?;
    let gone = |_| "This step isn't in its task any more.".to_string();
    match change {
        StepEdit::Add { title, agent, skill } => {
            check_who(ws, agent.as_deref(), skill.as_deref())?;
            let step = NewStep {
                title: step_title(&title)?,
                skill: skill.filter(|_| agent.is_some()),
                agent,
            };
            ws.add_step(task, &step).map(drop).map_err(|e| e.to_string())
        }
        StepEdit::Rename { step, title } => ws.rename_step(task, &step, &step_title(&title)?).map_err(gone),
        StepEdit::Assign { step, agent, skill } => {
            check_who(ws, agent.as_deref(), skill.as_deref())?;
            ws.assign_step(task, &step, agent.as_deref(), skill.as_deref())
                .map_err(gone)
        }
        StepEdit::Move { step, to } => ws.move_step(task, &step, to).map_err(gone),
        StepEdit::Skip { step } => {
            let said = Said { at: now_secs(), by };
            ws.skip_step(task, &step, &said).map_err(gone)
        }
        StepEdit::Reopen { step } => ws.reopen_step(task, &step).map_err(gone),
        StepEdit::Remove { .. } if read.steps.len() < 2 => Err("A task keeps one step at least.".into()),
        StepEdit::Remove { step } => ws.remove_step(task, &step).map_err(gone),
    }
}

/// Who does `step`, as an agent is told: an agent's name, or the person.
fn who_does(ws: &Workspace, step: &Step) -> String {
    match &step.agent {
        None => "the person".into(),
        Some(agent) => match ws.read_agent(agent) {
            Ok(agent) if !agent.name.is_empty() => format!("the agent “{}”", agent.name),
            _ => "an agent".into(),
        },
    }
}

/// What the agent is told with each question of a conversation on `on`:
/// the task's title and text, every step (who does it, whether it's done,
/// what came of it and the pages it made) and the one it's on. None when
/// the task is gone.
pub fn told(ws: &Workspace, on: &OnTask) -> Option<String> {
    let task = ws.read_task(&on.task).ok()?;
    let step = task.step(&on.step)?;
    let mut text = format!(
        "This conversation works on the step “{}” of the task “{}” (page id {}). Its steps, in their order:",
        step.title,
        if task.title.is_empty() {
            "Untitled"
        } else {
            &task.title
        },
        task.id
    );
    for one in &task.steps {
        let mut state = match &one.done {
            Some(done) if done.result.is_empty() => "done".to_string(),
            Some(done) => format!("done: {}", done.result),
            None if one.skipped.is_some() => "skipped".to_string(),
            None => "open".to_string(),
        };
        let pages: Vec<String> = one
            .done
            .iter()
            .flat_map(|done| &done.pages)
            .filter_map(|id| {
                let meta = ws.read_page_meta(id).ok()?;
                Some(format!(
                    "“{}” (page id {id})",
                    docsync::workspace::page_name(&meta)
                ))
            })
            .collect();
        if !pages.is_empty() {
            state.push_str(&format!("; its pages: {}", pages.join(", ")));
        }
        let this = if one.id == step.id { ", this one" } else { "" };
        text.push_str(&format!(
            "\n- {} (step id {}, by {}{this}): {state}",
            one.title,
            one.id,
            who_does(ws, one)
        ));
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
        Ok(Workspace::new(&root)
            .list_tasks()
            .unwrap_or_default()
            .into_iter()
            .map(TaskSummary::from)
            .collect())
    })
    .await
}

/// Start skill `skill` of `agent` as the task `title`: by the person, or by
/// its schedule. Its conversation goes on the step this gives.
#[tauri::command]
pub async fn task_start(
    state: State<'_, AppState>,
    workspace: PathBuf,
    agent: String,
    skill: String,
    title: String,
    scheduled: bool,
) -> CmdResult<OnTask> {
    state
        .change(&workspace, "task_start", move |engine| {
            let by = match engine.writer().person_id {
                _ if scheduled => By::Schedule(skill.clone()),
                Some(person) => By::Person(person),
                None => By::Schedule(skill.clone()),
            };
            let on = start(&Workspace::new(engine.root()), &agent, &skill, &title, &by)?;
            devlog::debug(
                "tasks",
                format!("Started skill {skill} of agent {agent} as task {}", on.task),
            );
            Ok(on)
        })
        .await
}

/// The person says step `step` of task `task` is done.
#[tauri::command]
pub async fn task_done(
    state: State<'_, AppState>,
    workspace: PathBuf,
    task: String,
    step: String,
) -> CmdResult<()> {
    state
        .change(&workspace, "task_done", move |engine| {
            let done = Done {
                at: now_secs(),
                by: engine.writer().person_id.map(By::Person),
                result: String::new(),
                pages: Vec::new(),
            };
            Workspace::new(engine.root())
                .finish_step(&task, &step, &done)
                .map_err(|_| "This task isn't in the workspace any more.")?;
            Ok(())
        })
        .await
}

/// The person changes the steps of task `task` (`edit`).
#[tauri::command]
pub async fn task_edit(
    state: State<'_, AppState>,
    workspace: PathBuf,
    task: String,
    change: StepEdit,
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

/// The person opens task `task` again, which was marked done: its skipped
/// steps are open again.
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
    use super::*;

    #[test]
    fn a_started_skill_is_a_task_with_one_step_which_its_agent_is_told() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_agent("Email", "").unwrap();
        let skill = ws
            .create_skill(&email, "Triage the inbox", "Read it all.")
            .unwrap();
        assert!(start(&ws, &email, "nothing", "x", &By::Schedule("nothing".into())).is_err());

        let on = start(
            &ws,
            &email,
            &skill,
            "Triage the inbox, Mon 8:00",
            &By::Schedule(skill.clone()),
        )
        .unwrap();
        let task = ws.read_task(&on.task).unwrap();
        assert_eq!(task.title, "Triage the inbox, Mon 8:00");
        let step = task.step(&on.step).unwrap();
        assert_eq!(
            (step.title.as_str(), step.agent.as_deref(), step.skill.as_deref()),
            ("Triage the inbox", Some(email.as_str()), Some(skill.as_str()))
        );
        let text = told(&ws, &on).unwrap();
        assert!(
            text.contains("the step “Triage the inbox” of the task “Triage the inbox, Mon 8:00”"),
            "{text}"
        );
        assert!(
            text.contains(&format!(
                "- Triage the inbox (step id {}, by the agent “Email”, this one): open",
                on.step
            )),
            "{text}"
        );

        let done = Done {
            at: 1,
            by: None,
            result: "14 archived".into(),
            pages: vec![],
        };
        ws.finish_step(&on.task, &on.step, &done).unwrap();
        assert!(told(&ws, &on).unwrap().contains(", this one): done: 14 archived"));
        reopen(&ws, &on);
        assert!(!ws.read_task(&on.task).unwrap().all_done());
    }

    #[test]
    fn a_task_marked_done_closes_its_items_and_a_new_conversation_opens_it_again() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_agent("Email", "").unwrap();
        let skill = ws.create_skill(&email, "Triage", "Read it all.").unwrap();
        let on = start(
            &ws,
            &email,
            &skill,
            "Triage, Mon 8:00",
            &By::Schedule(skill.clone()),
        )
        .unwrap();
        let other = start(
            &ws,
            &email,
            &skill,
            "Triage, Mon 16:00",
            &By::Schedule(skill.clone()),
        )
        .unwrap();
        let item = |name: &str, on: &OnTask| docsync::inbox::Report {
            name: name.into(),
            title: name.into(),
            task: Some(on.task.clone()),
            step: Some(on.step.clone()),
            ..Default::default()
        };
        ws.report(&email, &item("replies", &on), 100).unwrap();
        ws.report(&email, &item("later", &other), 100).unwrap();

        finish(&ws, &on.task, Some(By::Person("me".into()))).unwrap();
        let task = ws.read_task(&on.task).unwrap();
        assert!(task.done.is_some());
        assert!(task.steps[0].skipped.is_some() && task.steps[0].done.is_none());
        // Its items leave the Inbox; another task's stay.
        let left: Vec<String> = inbox::list(&ws).into_iter().map(|i| i.title).collect();
        assert_eq!(left, ["later"]);
        assert!(finish(&ws, "nothing", None).is_err());

        reopen(&ws, &on);
        let task = ws.read_task(&on.task).unwrap();
        assert!(task.done.is_none() && task.steps[0].skipped.is_none());
    }

    #[test]
    fn an_agent_is_told_the_text_who_does_each_step_and_what_came_of_it() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let editor = ws.create_agent("Video editor", "").unwrap();
        let script = ws.create_page("Script for Ep. 42", None).unwrap();
        let steps = [
            NewStep {
                title: "Script".into(),
                ..NewStep::default()
            },
            NewStep {
                title: "Edit".into(),
                agent: Some(editor.clone()),
                skill: None,
            },
        ];
        let task = ws.create_task("Ep. 42", None, &steps, 100).unwrap();
        ws.write_body(&task.id, "Aim for 12 minutes.\n").unwrap();
        let done = Done {
            at: 150,
            by: None,
            result: "1,840 words".into(),
            pages: vec![script.clone(), "gone".into()],
        };
        ws.finish_step(&task.id, &task.steps[0].id, &done).unwrap();
        let on = OnTask {
            task: task.id.clone(),
            step: task.steps[1].id.clone(),
        };
        let text = told(&ws, &on).unwrap();
        let lines: Vec<&str> = text.lines().skip(1).collect();
        assert_eq!(
            lines,
            [
                format!(
                    "- Script (step id {}, by the person): done: 1,840 words; its pages: “Script for Ep. 42” (page id {script})",
                    task.steps[0].id
                )
                .as_str(),
                format!(
                    "- Edit (step id {}, by the agent “Video editor”, this one): open",
                    on.step
                )
                .as_str(),
                "The text of the task's page:",
                "Aim for 12 minutes.",
            ]
        );

        // A long text is cut, and says so.
        ws.write_body(&task.id, &"é".repeat(MAX_TOLD_TEXT + 10)).unwrap();
        let text = told(&ws, &on).unwrap();
        assert!(
            text.ends_with("é…\n(It goes on: read the page for the rest.)"),
            "{}",
            &text[text.len() - 80..]
        );
    }

    #[test]
    fn a_person_changes_the_steps_only_to_what_the_workspace_has() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_agent("Email", "").unwrap();
        let other = ws.create_agent("Other", "").unwrap();
        let skill = ws.create_skill(&email, "Triage", "Read it all.").unwrap();
        let on = start(&ws, &email, &skill, "Triage, Mon 8:00", &By::Person("me".into())).unwrap();
        let me = || Some(By::Person("me".into()));
        let add = |title: &str, agent: Option<&str>, skill: Option<&str>| StepEdit::Add {
            title: title.into(),
            agent: agent.map(String::from),
            skill: skill.map(String::from),
        };

        edit(&ws, &on.task, add("  Check\n the replies ", None, None), me()).unwrap();
        edit(&ws, &on.task, add("Send", Some(&email), Some(&skill)), me()).unwrap();
        // No title, an agent the workspace hasn't, or a skill that's another agent's.
        assert!(edit(&ws, &on.task, add(" ", None, None), me()).is_err());
        assert!(edit(&ws, &on.task, add("x", Some("../x"), None), me()).is_err());
        assert!(edit(&ws, &on.task, add("x", Some(&other), Some(&skill)), me()).is_err());
        assert!(edit(&ws, "nothing", add("x", None, None), me()).is_err());
        let task = ws.read_task(&on.task).unwrap();
        let titles: Vec<&str> = task.steps.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Triage", "Check the replies", "Send"]);
        let [check, send] = [1, 2].map(|n| task.steps[n].id.clone());

        let assign = StepEdit::Assign {
            step: check.clone(),
            agent: Some(other.clone()),
            skill: Some(skill.clone()),
        };
        assert!(edit(&ws, &on.task, assign, me()).is_err());
        let assign = StepEdit::Assign {
            step: check.clone(),
            agent: Some(other.clone()),
            skill: None,
        };
        edit(&ws, &on.task, assign, me()).unwrap();
        edit(
            &ws,
            &on.task,
            StepEdit::Move {
                step: send.clone(),
                to: 0,
            },
            me(),
        )
        .unwrap();
        edit(&ws, &on.task, StepEdit::Skip { step: check.clone() }, me()).unwrap();
        let task = ws.read_task(&on.task).unwrap();
        assert_eq!(task.steps[0].id, send);
        let skipped = task.step(&check).unwrap();
        assert_eq!(skipped.agent.as_deref(), Some(other.as_str()));
        assert_eq!(skipped.skipped.as_ref().and_then(|said| said.by.clone()), me());

        edit(&ws, &on.task, StepEdit::Reopen { step: check.clone() }, me()).unwrap();
        edit(&ws, &on.task, StepEdit::Remove { step: check.clone() }, me()).unwrap();
        edit(&ws, &on.task, StepEdit::Remove { step: send }, me()).unwrap();
        assert!(
            edit(
                &ws,
                &on.task,
                StepEdit::Remove {
                    step: on.step.clone()
                },
                me()
            )
            .is_err()
        );
        assert!(edit(&ws, &on.task, StepEdit::Remove { step: check }, me()).is_err());
        assert_eq!(ws.read_task(&on.task).unwrap().steps.len(), 1);
    }
}
