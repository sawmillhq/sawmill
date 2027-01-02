//! The tools an agent has for the task its conversation works on
//! (`docs/tasks-design.md`, "What an agent gets"): it makes one of a
//! conversation that works on none, and says the task is done. Only a
//! server started for an agent has them. The task's page, with its to-do
//! items, it changes as any page (`pages.rs`).

use docsync::tasks::{By, Said};
use serde_json::{Value, json};

use super::{For, Tools, optional, required, with_newline};
use crate::commands::{CmdResult, text};
use crate::tasks::task_title;
use crate::util::now_secs;

pub fn definitions(who: &For) -> Vec<Value> {
    if !matches!(who, For::Agent(_)) {
        return Vec::new();
    }
    vec![
        json!({
            "name": "make_task",
            "description": "Make a task of this conversation, which works on none: a page in your \
                            project, named “title”, that the conversation works on from then on. \
                            Its “text” is what the page starts with, usually a to-do list of the \
                            parts of the work (“- [ ] Script”), which the person and you tick in \
                            the page as they're completed. Make a task when the work has several \
                            parts or won't end in this conversation, and say in your answer that \
                            you did. The answer has the page's id: change the page with \
                            update_page from then on. In a conversation that works on a task \
                            already this changes nothing.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "The task's title, in one line: “Ep. 42: Git worktrees explained”." },
                    "text": { "type": "string", "description": "The Markdown its page starts with: a to-do list of the parts, and what the next conversation needs to know under it. Nothing when left out." },
                },
                "required": ["title"],
            },
        }),
        json!({
            "name": "finish",
            "description": "Say the task this conversation works on is done, with a line on what \
                            came of it. Only when the work is: nothing you reported for it waits \
                            in the Inbox, and nothing failed. Until you or the person says so \
                            the task is open, whatever is ticked in its page and however the \
                            conversation ends. In a conversation that works on no task, this \
                            says the conversation itself is done. Either way it leaves the \
                            person's list of ongoing work, and comes back when they say more.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "result": { "type": "string", "description": "What came of it, in a line: “14 archived, 5 sent, 1 skipped”." },
                },
                "required": ["result"],
            },
        }),
    ]
}

impl Tools {
    pub(super) fn call_tasks(&mut self, name: &str, args: &Value) -> Option<CmdResult<Value>> {
        if !matches!(self.who(), For::Agent(_)) {
            return None;
        }
        match name {
            "make_task" => Some(self.make_task(args)),
            "finish" => Some(self.finish(args)),
            _ => None,
        }
    }

    /// The task the conversation works on, while the workspace has it.
    fn own_task(&self) -> Option<String> {
        let ws = self.ws();
        self.task.clone().filter(|task| crate::tasks::exists(&ws, task))
    }

    /// A task made of a conversation that worked on none: in the agent's
    /// project, and the conversation works on it from now on, which the
    /// app takes from the answer.
    fn make_task(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let title = task_title(required(args, "title")?)?;
        if let Some(on) = self.own_task() {
            let name = self.ws().read_task(&on).map_err(text)?.title;
            return Ok(json!({
                "task": on,
                "did": "nothing",
                "why": format!("This conversation works on the task “{name}” already: change its page with update_page."),
            }));
        }
        let body = with_newline(optional(args, "text").unwrap_or_default());
        let by = By::Agent(agent.clone());
        let task = self.edit(&format!("Make task “{title}”"), |edit| {
            edit.workspace()
                .create_task(&title, Some(&by), Some(&agent), &body, now_secs())
                .map_err(text)
        })?;
        self.task = Some(task.id.clone());
        self.saw(&task.id);
        Ok(json!({ "task": task.id, "did": "made" }))
    }

    fn finish(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let result = args["result"].as_str().unwrap_or_default();
        if result.split_whitespace().next().is_none() {
            return Err("Say in “result” what came of it, in a line.".into());
        }
        // No task: the conversation itself is done, which the app keeps
        // with it on this device. Nothing changes in the workspace.
        let Some(on) = self.task.clone() else {
            return Ok(crate::tasks::conversation_done());
        };
        let task = self
            .ws()
            .read_task(&on)
            .map_err(|_| "The task this conversation worked on isn't in the workspace any more.")?;
        let said = Said {
            at: now_secs(),
            by: Some(By::Agent(agent)),
        };
        self.edit(&format!("Finish “{}”", task.title), |edit| {
            edit.workspace().finish_task(&on, &said).map_err(text)
        })?;
        Ok(json!({ "ok": true, "done": "task" }))
    }
}
