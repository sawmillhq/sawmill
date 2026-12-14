//! Tasks (`docs/tasks-design.md`): pages with steps (`docsync::tasks`)
//! that gather the conversations and Inbox items of one piece of work. A
//! skill that's started makes one here, the MCP server makes one when a
//! conversation without a task reports an Inbox item, and a conversation
//! names the task and step it works on, which its agent is told with each
//! question and finishes with `finish`. Where a task stands is worked out
//! in the window, from its conversations and items (activity.ts).

use std::path::PathBuf;

use docsync::Workspace;
use docsync::tasks::{By, Done, NewStep, Task};
use serde::{Deserialize, Serialize};
use tauri::State;

use crate::commands::{self, AppState, CmdResult};
use crate::devlog;
use crate::util::now_secs;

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
}

impl From<Task> for TaskSummary {
    fn from(task: Task) -> Self {
        TaskSummary {
            id: task.id,
            title: task.title,
            made: task.made,
            steps: task
                .steps
                .into_iter()
                .map(|step| StepSummary {
                    done: step.done.as_ref().map(|done| done.at),
                    result: step.done.map(|done| done.result).filter(|r| !r.is_empty()),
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

/// Whether `on` names a task of the space and one of its steps.
pub fn exists(ws: &Workspace, on: &OnTask) -> bool {
    ws.read_task(&on.task)
        .is_ok_and(|task| task.step(&on.step).is_some())
}

/// A step is on its way again: a new conversation on a step that was done
/// opens it again (`docs/tasks-design.md`, "Done can be undone").
pub fn reopen(ws: &Workspace, on: &OnTask) {
    let done = ws
        .read_task(&on.task)
        .ok()
        .and_then(|task| task.step(&on.step).map(|step| step.done.is_some()));
    if done == Some(true)
        && let Err(e) = ws.reopen_step(&on.task, &on.step)
    {
        devlog::warn("tasks", format!("Couldn't open step {} again: {e}", on.step));
    }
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
            None => "open".to_string(),
        };
        let this = if one.id == step.id { " (this one)" } else { "" };
        text.push_str(&format!("\n- {}{this}: {state}", one.title));
    }
    Some(text)
}

/// The space's tasks, the newest first.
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
            .map_err(|_| "This task isn't in the space any more.")?;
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
}
