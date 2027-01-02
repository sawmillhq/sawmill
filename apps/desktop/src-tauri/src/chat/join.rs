//! Putting a conversation on a task afterwards: one of the workspace's tasks
//! and its step, or a new task made from the conversation
//! (`docs/tasks-design.md`, "When there is a task": "Make it a task").

use std::path::PathBuf;

use docsync::Workspace;
use docsync::tasks::{By, NewStep};
use tauri::State;

use super::{Chat, check_id};
use crate::commands::{AppState, CmdResult};
use crate::mcp::NEW_AGENT;
use crate::tasks::{self, OnTask};
use crate::util::now_secs;

/// Put chat `id` on `on`, or on a new task named after it when `on` is
/// None; what it's on comes back. Only a chat with an agent works on a
/// task, as one that's asked does, and a done step it joins is open again.
pub(crate) fn join(ws: &Workspace, id: &str, on: Option<OnTask>, by: Option<By>) -> CmdResult<OnTask> {
    let root = ws.root();
    let chat = Chat::load(root, id);
    let agent = match chat.agent.as_deref() {
        _ if chat.turns.is_empty() => return Err("Ask something in it first.".into()),
        None | Some(NEW_AGENT) => return Err("Only a chat with an agent can work on a task.".into()),
        Some(agent) => agent.to_string(),
    };
    let on = match on {
        Some(on) if tasks::exists(ws, &on) => on,
        Some(_) => return Err("This task isn't in the workspace any more.".into()),
        None => {
            let title = chat.name().unwrap_or_default();
            let step = NewStep {
                title: title.clone(),
                agent: Some(agent),
                skill: None,
            };
            let task = ws
                .create_task(&title, by.as_ref(), &[step], now_secs())
                .map_err(|e| e.to_string())?;
            OnTask {
                step: task.steps[0].id.clone(),
                task: task.id,
            }
        }
    };
    tasks::reopen(ws, &on);
    // Whether it's done is the task's to say from now on.
    Chat::change(root, id, |chat| {
        chat.task = Some(on.clone());
        chat.done = None;
    })
    .map_err(|e| e.to_string())?;
    Ok(on)
}

/// Put chat `chat` on task `on`, or on a new task made from it.
#[tauri::command]
pub async fn chat_join_task(
    state: State<'_, AppState>,
    workspace: PathBuf,
    chat: String,
    on: Option<OnTask>,
) -> CmdResult<OnTask> {
    check_id(&chat)?;
    state
        .change(&workspace, "chat_join_task", move |engine| {
            let by = engine.writer().person_id.map(By::Person);
            join(&Workspace::new(engine.root()), &chat, on, by)
        })
        .await
}
