//! Saying a conversation of no task is done, and opening it again
//! (`docs/tasks-design.md`, "Done"): the person does from the window, and
//! its agent with `finish` (`chat.rs`). Done, it's listed under "Done" in
//! Work's sidebar, not with its agent. A task's conversation has no done of
//! its own: the task says when it is.

use std::path::{Path, PathBuf};

use docsync::Workspace;
use tauri::State;

use super::{Chat, check_id};
use crate::commands::{self, AppState, CmdResult};
use crate::tasks;
use crate::util::now_ms;

/// Say chat `id` is done, or with `done` false that it isn't any more. One
/// whose task is gone is a conversation of none, as the window lists it.
pub(crate) fn set(root: &Path, id: &str, done: bool) -> CmdResult<()> {
    let chat = Chat::load(root, id);
    if chat.turns.is_empty() {
        return Err("There's no such chat.".into());
    }
    let ws = Workspace::new(root);
    if chat.task.as_ref().is_some_and(|on| tasks::exists(&ws, on)) {
        return Err("This conversation works on a task: mark the task as done.".into());
    }
    Chat::change(root, id, |chat| chat.done = done.then(now_ms)).map_err(|e| e.to_string())
}

/// The person marks chat `chat` done, or opens it again.
#[tauri::command]
pub async fn chat_done(
    state: State<'_, AppState>,
    workspace: PathBuf,
    chat: String,
    done: bool,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    check_id(&chat)?;
    commands::blocking("chat_done", move || set(&root, &chat, done)).await
}

#[cfg(test)]
mod tests {
    use docsync::tasks::{By, Done, NewStep};
    use serde_json::json;

    use super::super::tests::{Scripted, workspace};
    use super::super::{With, ask, join, list};
    use super::*;
    use crate::ai::{Event, Stop};
    use crate::tasks::OnTask;

    /// Ask in `chat` with `agent`, on `task` if it's given.
    fn go(provider: &Scripted, root: &Path, chat: &str, agent: Option<&str>, task: Option<OnTask>) {
        ask(
            provider,
            root,
            chat,
            agent,
            task,
            None,
            "Go".into(),
            With::Page(None),
            None,
            &Stop::default(),
            &mut |_| {},
        )
        .unwrap();
    }

    fn done_of(root: &Path, chat: &str) -> Option<u64> {
        list(root).into_iter().find(|c| c.id == chat).unwrap().done
    }

    /// A provider whose answer calls `finish`, which answers `result`.
    fn finishing(result: serde_json::Value) -> Scripted {
        Scripted {
            events: vec![
                Event::Tool {
                    id: "1".into(),
                    name: "finish".into(),
                    input: json!({ "result": "Answered" }),
                },
                Event::ToolDone {
                    id: "1".into(),
                    failed: false,
                    result: result.to_string(),
                },
            ],
            ..Scripted::default()
        }
    }

    #[test]
    fn a_person_marks_a_chat_done_and_asking_in_it_opens_it_again() {
        let dir = workspace();
        let root = dir.path();
        let provider = Scripted::default();
        // Not one that never started.
        assert!(set(root, "100", true).is_err());
        assert!(list(root).is_empty());

        go(&provider, root, "100", None, None);
        assert_eq!(done_of(root, "100"), None);
        set(root, "100", true).unwrap();
        assert!(done_of(root, "100").is_some());
        set(root, "100", false).unwrap();
        assert_eq!(done_of(root, "100"), None);

        set(root, "100", true).unwrap();
        go(&provider, root, "100", None, None);
        assert_eq!(done_of(root, "100"), None);
    }

    #[test]
    fn an_agent_finishes_its_own_conversation_of_no_task() {
        let dir = workspace();
        let root = dir.path();
        let ws = Workspace::new(root);
        let email = ws.create_agent("Email", "").unwrap();

        go(
            &finishing(tasks::conversation_done()),
            root,
            "100",
            Some(&email),
            None,
        );
        assert!(done_of(root, "100").is_some());
        // The person says more: it's back.
        go(&Scripted::default(), root, "100", Some(&email), None);
        assert_eq!(done_of(root, "100"), None);

        // Not when the answer that said so failed.
        let failed = Scripted {
            result: Some(Err("No connection".into())),
            ..finishing(tasks::conversation_done())
        };
        go(&failed, root, "200", Some(&email), None);
        assert_eq!(done_of(root, "200"), None);

        // A step that's finished is the task's, not the conversation's.
        go(&finishing(json!({ "ok": true })), root, "300", Some(&email), None);
        assert_eq!(done_of(root, "300"), None);
    }

    #[test]
    fn a_chat_on_a_task_is_done_when_the_task_is() {
        let dir = workspace();
        let root = dir.path();
        let ws = Workspace::new(root);
        let email = ws.create_agent("Email", "").unwrap();
        let provider = Scripted::default();
        go(&provider, root, "100", Some(&email), None);
        set(root, "100", true).unwrap();

        // Joining a task, its own done is gone, and can't be set.
        let on = join::join(&ws, "100", None, None).unwrap();
        assert_eq!(done_of(root, "100"), None);
        assert!(set(root, "100", true).is_err());

        // Carrying on in a task that was marked done opens it again.
        tasks::finish(&ws, &on.task, Some(By::Person("me".into()))).unwrap();
        assert!(ws.read_task(&on.task).unwrap().done.is_some());
        go(&provider, root, "100", Some(&email), None);
        let task = ws.read_task(&on.task).unwrap();
        assert!(task.done.is_none() && !task.all_done());
    }

    #[test]
    fn carrying_on_opens_a_task_whose_steps_were_all_done_not_one_still_open() {
        let dir = workspace();
        let root = dir.path();
        let ws = Workspace::new(root);
        let email = ws.create_agent("Email", "").unwrap();
        let step = || NewStep {
            agent: Some(email.clone()),
            ..NewStep::default()
        };
        let task = ws.create_task("Sponsors", None, &[step(), step()], 1).unwrap();
        let on = |i: usize| OnTask {
            task: task.id.clone(),
            step: task.steps[i].id.clone(),
        };
        let finish = |i: usize| {
            let done = Done {
                at: 1,
                by: None,
                result: "Done".into(),
                pages: vec![],
            };
            ws.finish_step(&task.id, &task.steps[i].id, &done).unwrap();
        };
        let provider = Scripted::default();
        go(&provider, root, "100", Some(&email), Some(on(0)));

        // Its step is done and another is open: saying more leaves it done.
        finish(0);
        go(&provider, root, "100", Some(&email), None);
        assert!(ws.read_task(&task.id).unwrap().steps[0].done.is_some());

        // Every step done: saying more opens the conversation's step again.
        finish(1);
        go(&provider, root, "100", Some(&email), None);
        let now = ws.read_task(&task.id).unwrap();
        assert!(now.steps[0].done.is_none() && now.steps[1].done.is_some());
    }
}
