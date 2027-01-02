//! Putting a conversation on a task afterwards: one of its project's tasks,
//! or a new task made from the conversation (`docs/tasks-design.md`, "When
//! there is a task": "Make it a task").

use std::path::PathBuf;

use docsync::Workspace;
use docsync::tasks::By;
use tauri::State;

use super::{Chat, check_id};
use crate::commands::{AppState, CmdResult};
use crate::mcp::NEW_PROJECT;
use crate::tasks;
use crate::util::now_secs;

/// Put chat `id` on task `on`, or on a new task named after it when `on` is
/// None; the task's id comes back. Only a chat in a project works on a
/// task, and only on one of that project: a task never moves to another.
/// A done task it joins is open again.
pub(crate) fn join(ws: &Workspace, id: &str, on: Option<String>, by: Option<By>) -> CmdResult<String> {
    let root = ws.root();
    let chat = Chat::load(root, id);
    let agent = match chat.agent.as_deref() {
        _ if chat.turns.is_empty() => return Err("Ask something in it first.".into()),
        None | Some(NEW_PROJECT) => return Err("Only a chat in a project can work on a task.".into()),
        Some(agent) => agent.to_string(),
    };
    let on = match on {
        Some(on) if tasks::in_project(ws, &on, &agent) => on,
        Some(on) if tasks::exists(ws, &on) => return Err("This task is in another project.".into()),
        Some(_) => return Err("This task isn't in the workspace any more.".into()),
        None => {
            let title = chat.name().unwrap_or_default();
            ws.create_task(&title, by.as_ref(), Some(&agent), &[], now_secs())
                .map_err(|e| e.to_string())?
                .id
        }
    };
    tasks::carry_on(ws, &on);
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
    on: Option<String>,
) -> CmdResult<String> {
    check_id(&chat)?;
    state
        .change(&workspace, "chat_join_task", move |engine| {
            let by = engine.writer().person_id.map(By::Person);
            join(&Workspace::new(engine.root()), &chat, on, by)
        })
        .await
}
