//! The tool an agent finishes its step of a task with
//! (`docs/tasks-design.md`, "What an agent gets"). Only a server started
//! for an agent has it, and only for the step its conversation works on.

use docsync::tasks::{By, Done};
use serde_json::{Value, json};

use super::{For, Tools, page_kind};
use crate::commands::{CmdResult, text};
use crate::util::now_secs;

/// The longest the line on what came of a step is, in characters.
const MAX_RESULT: usize = 200;

pub fn definitions(who: &For) -> Vec<Value> {
    if !matches!(who, For::Agent(_)) {
        return Vec::new();
    }
    vec![json!({
        "name": "finish",
        "description": "Say your step of the task this conversation works on is done, with a \
                        line on what came of it. Only when the work is: nothing you reported for \
                        it waits in the Inbox, and nothing failed. Until you finish, the step is \
                        open, however the conversation ends.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "result": { "type": "string", "description": "What came of it, in a line: “14 archived, 5 sent, 1 skipped”." },
                "pages": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "The ids of the pages the step made or changed, if any.",
                },
            },
            "required": ["result"],
        },
    })]
}

impl Tools {
    pub(super) fn call_tasks(&mut self, name: &str, args: &Value) -> Option<CmdResult<Value>> {
        match name {
            "finish" if matches!(self.who(), For::Agent(_)) => Some(self.finish(args)),
            _ => None,
        }
    }

    fn finish(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let on = self
            .task
            .clone()
            .ok_or("This conversation works on no task: there's nothing to finish.")?;
        let result = args["result"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if result.is_empty() {
            return Err("Say in “result” what came of the step, in a line.".into());
        }
        if result.chars().count() > MAX_RESULT {
            return Err(format!(
                "“result” is one line of at most {MAX_RESULT} characters: put the rest in the task's page."
            ));
        }
        let ws = self.ws();
        let mut pages = Vec::new();
        for page in args["pages"].as_array().into_iter().flatten() {
            let id = page.as_str().ok_or("“pages” is a list of page ids.")?;
            page_kind(&ws, id)?;
            pages.push(id.to_string());
        }
        let task = ws
            .read_task(&on.task)
            .map_err(|_| "The task this conversation worked on isn't in the workspace any more.")?;
        let step = task
            .step(&on.step)
            .ok_or("The step this conversation worked on isn't in its task any more.")?;
        let done = Done {
            at: now_secs(),
            by: Some(By::Agent(agent)),
            result,
            pages,
        };
        self.edit(&format!("Finish “{}”", step.title), |edit| {
            edit.workspace()
                .finish_step(&on.task, &on.step, &done)
                .map_err(text)
        })?;
        Ok(json!({ "ok": true }))
    }
}
