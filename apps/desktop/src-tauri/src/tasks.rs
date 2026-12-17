//! Tasks (`docs/tasks-design.md`): pages with steps (`docsync::tasks`)
//! that gather the conversations and Inbox items of one piece of work. A
//! skill that's started makes one here, the MCP server makes one when a
//! conversation without a task reports an Inbox item, and a conversation
//! names the task and step it works on, which its agent is told with each
//! question and finishes with `finish`. Where a task stands is worked out
//! in the window, from its conversations and items (activity.ts). A person
//! can mark a whole task done, whatever its steps say, which skips the
//! steps left and closes its Inbox items, and open it again.

use std::path::PathBuf;

use docsync::Workspace;
use docsync::tasks::{By, Done, NewStep, Said, Task};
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
    /// When it was skipped, as its task was marked done; null otherwise.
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
                    result: step.done.map(|done| done.result).filter(|r| !r.is_empty()),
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
        .map_err(|_| "This skill isn't its agent's any more.")?;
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

/// What the agent is told with each question of a conversation on `on`:
/// the task, its steps and the one it's on. None when the task is gone.
pub fn told(ws: &Workspace, on: &OnTask) -> Option<String> {
    let task = ws.read_task(&on.task).ok()?;
    let step = task.step(&on.step)?;
    let mut text = format!(
        "This conversation works on the step “{}” of the task “{}” (page id {}). Its steps:",
        step.title,
        if task.title.is_empty() {
            "Untitled"
        } else {
            &task.title
        },
        task.id
    );
    for one in &task.steps {
        let state = match &one.done {
            Some(done) if done.result.is_empty() => "done".to_string(),
            Some(done) => format!("done: {}", done.result),
            None if one.skipped.is_some() => "skipped".to_string(),
            None => "open".to_string(),
        };
        let this = if one.id == step.id { " (this one)" } else { "" };
        text.push_str(&format!("\n- {}{this}: {state}", one.title));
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
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("task_start", move || {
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
        edited();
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
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("task_done", move || {
        let done = Done {
            at: now_secs(),
            by: engine.writer().person_id.map(By::Person),
            result: String::new(),
            pages: Vec::new(),
        };
        Workspace::new(engine.root())
            .finish_step(&task, &step, &done)
            .map_err(|_| "This task isn't in the workspace any more.")?;
        edited();
        Ok(())
    })
    .await
}

/// The person marks task `task` done (`finish`).
#[tauri::command]
pub async fn task_finish(state: State<'_, AppState>, workspace: PathBuf, task: String) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("task_finish", move || {
        let by = engine.writer().person_id.map(By::Person);
        finish(&Workspace::new(engine.root()), &task, by)?;
        devlog::debug("tasks", format!("Marked task {task} done"));
        edited();
        Ok(())
    })
    .await
}

/// The person opens task `task` again, which was marked done: its skipped
/// steps are open again.
#[tauri::command]
pub async fn task_reopen(state: State<'_, AppState>, workspace: PathBuf, task: String) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("task_reopen", move || {
        Workspace::new(engine.root())
            .reopen_task(&task)
            .map_err(|_| "This task isn't in the workspace any more.")?;
        devlog::debug("tasks", format!("Opened task {task} again"));
        edited();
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
        assert!(text.contains("- Triage the inbox (this one): open"), "{text}");

        let done = Done {
            at: 1,
            by: None,
            result: "14 archived".into(),
            pages: vec![],
        };
        ws.finish_step(&on.task, &on.step, &done).unwrap();
        assert!(told(&ws, &on).unwrap().contains("(this one): done: 14 archived"));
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
}
