//! The tools an agent has for the task its conversation works on
//! (`docs/tasks-design.md`, "What an agent gets"): it plans and ticks the
//! checklist, and says the task is done. Only a server started for an agent
//! has them; in a conversation without a task, a plan makes the task, in
//! the agent's project.

use docsync::tasks::{By, Planned, Said};
use serde_json::{Value, json};

use super::{For, Tools, optional, required};
use crate::commands::{CmdResult, text};
use crate::tasks::item_title;
use crate::util::now_secs;

/// As many items as a checklist holds.
const MAX_ITEMS: usize = 30;

pub fn definitions(who: &For) -> Vec<Value> {
    if !matches!(who, For::Agent(_)) {
        return Vec::new();
    }
    vec![
        json!({
            "name": "plan",
            "description": "Set the checklist of the task this conversation works on: all of it, as \
                            it should show. The checklist says which parts of the work are \
                            completed and nothing more: its items need no order, and a task needs \
                            none. An item with an “id” is one the task has, and keeps its tick; \
                            one without is new; an item you leave out is removed. In a \
                            conversation without a task this makes one, named “title”, in your \
                            project, and the conversation works on it from then on. Make a task \
                            when the work has several parts or won't end in this conversation, \
                            and say in your answer that you did.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "The task's title, when this makes one: “Ep. 42: Git worktrees explained”." },
                    "items": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string", "description": "The item's id, for one the task has already." },
                                "title": { "type": "string", "description": "The part of the work, in a few words: “Record”, “Edit”." },
                            },
                            "required": ["title"],
                        },
                    },
                },
                "required": ["items"],
            },
        }),
        json!({
            "name": "tick",
            "description": "Tick items of the checklist of the task this conversation works on, \
                            when those parts are completed, whoever did them. With “done”: false, \
                            take their ticks back. Ticking says nothing about the task: it's \
                            done only when you or the person says so, with finish.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "items": { "type": "array", "items": { "type": "string" }, "description": "The ids of the items, from the top of the question or from plan." },
                    "done": { "type": "boolean", "description": "false takes the ticks back. Ticks when left out." },
                },
                "required": ["items"],
            },
        }),
        json!({
            "name": "finish",
            "description": "Say the task this conversation works on is done, with a line on what \
                            came of it. Only when the work is: nothing you reported for it waits \
                            in the Inbox, and nothing failed. Until you or the person says so \
                            the task is open, whatever its checklist says and however the \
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
            "plan" => Some(self.plan(args)),
            "tick" => Some(self.tick(args)),
            "finish" => Some(self.finish(args)),
            _ => None,
        }
    }

    /// The task the conversation works on, while the workspace has it.
    fn own_task(&self) -> Option<String> {
        let ws = self.ws();
        self.task.clone().filter(|task| crate::tasks::exists(&ws, task))
    }

    fn plan(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let items = args["items"]
            .as_array()
            .ok_or("“items” is the whole checklist, each item with a “title”; an empty list for none.")?;
        if items.len() > MAX_ITEMS {
            return Err(format!("A checklist holds at most {MAX_ITEMS} items."));
        }
        let mut plan = Vec::new();
        for item in items {
            plan.push(Planned {
                id: optional(item, "id").map(String::from),
                title: item_title(required(item, "title")?)?,
            });
        }
        let Some(on) = self.own_task() else {
            return self.plan_new(&agent, args, plan);
        };
        let title = self.ws().read_task(&on).map_err(text)?.title;
        let ids = self.edit(&format!("Plan “{title}”"), |edit| {
            edit.workspace().plan_checklist(&on, &plan).map_err(|e| {
                format!("The plan doesn't fit the task: {e}. Its items and their ids are at the top of the question.")
            })
        })?;
        Ok(planned(&on, &ids, &plan))
    }

    /// A task made from a plan, in a conversation that worked on none: in
    /// the agent's project, and the conversation works on it from now on.
    fn plan_new(&mut self, agent: &str, args: &Value, plan: Vec<Planned>) -> CmdResult<Value> {
        let title = optional(args, "title")
            .ok_or("This conversation works on no task yet: give the new task's “title”.")
            .and_then(|title| {
                item_title(title).map_err(|_| "The task's “title” is one line of at most 80 characters.")
            })?;
        if plan.iter().any(|item| item.id.is_some()) {
            return Err("This conversation works on no task yet: leave “id” out of every item.".into());
        }
        let titles: Vec<String> = plan.iter().map(|item| item.title.clone()).collect();
        let by = By::Agent(agent.to_string());
        let task = self.edit(&format!("Plan “{title}”"), |edit| {
            edit.workspace()
                .create_task(&title, Some(&by), Some(agent), &titles, now_secs())
                .map_err(text)
        })?;
        self.task = Some(task.id.clone());
        let ids: Vec<String> = task.checklist.into_iter().map(|item| item.id).collect();
        Ok(planned(&task.id, &ids, &plan))
    }

    fn tick(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let on = self
            .own_task()
            .ok_or("This conversation works on no task: plan makes one, with its checklist.")?;
        let mut items = Vec::new();
        for item in args["items"].as_array().into_iter().flatten() {
            items.push(item.as_str().ok_or("“items” is a list of item ids.")?.to_string());
        }
        if items.is_empty() {
            return Err("“items” is the list of the ids of the items to tick.".into());
        }
        let task = self.ws().read_task(&on).map_err(text)?;
        if let Some(missing) = items.iter().find(|item| task.item(item).is_none()) {
            return Err(format!(
                "The checklist has no item “{missing}”. Its items and their ids are at the top of the question."
            ));
        }
        let done = args["done"] != false;
        let said = Said {
            at: now_secs(),
            by: Some(By::Agent(agent)),
        };
        self.edit(&format!("Tick “{}”", task.title), |edit| {
            let ws = edit.workspace();
            for item in &items {
                if done {
                    ws.tick_item(&on, item, &said).map_err(text)?;
                } else {
                    ws.untick_item(&on, item).map_err(text)?;
                }
            }
            Ok(())
        })?;
        Ok(json!({ "ok": true }))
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

/// What `plan` answers: the task the conversation works on, which the app
/// takes from here, and the checklist's items with their ids.
fn planned(task: &str, ids: &[String], plan: &[Planned]) -> Value {
    let items: Vec<Value> = ids
        .iter()
        .zip(plan)
        .map(|(id, item)| json!({ "id": id, "title": item.title }))
        .collect();
    json!({ "task": task, "items": items })
}
