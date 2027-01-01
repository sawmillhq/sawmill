//! The tools an agent plans the steps of a task with and finishes its own
//! step (`docs/tasks-design.md`, "What an agent gets"). Only a server
//! started for an agent has them, for the task its conversation works on;
//! in a conversation without one, a plan makes the task.

use docsync::Workspace;
use docsync::tasks::{By, Done, NewStep, Planned};
use serde_json::{Value, json};

use super::{For, Tools, optional, page_kind, required};
use crate::commands::{CmdResult, text};
use crate::tasks::{OnTask, step_title};
use crate::util::now_secs;

/// As many steps as a plan holds.
const MAX_STEPS: usize = 30;

/// The longest the line on what came of a step is, in characters.
const MAX_RESULT: usize = 200;

pub fn definitions(who: &For) -> Vec<Value> {
    if !matches!(who, For::Agent(_)) {
        return Vec::new();
    }
    vec![
        json!({
            "name": "plan",
            "description": "Set the steps that aren't done yet of the task this conversation works \
                            on: all of them, in their order. A step with an “id” is one the task \
                            has, as it should be from now on; one without is new; an open step you \
                            leave out is removed. Leave out the steps that are done or skipped: \
                            they stay as they are. Keep your own step in while it's open. In a \
                            conversation without a task this makes one, named “title”, and the \
                            conversation works on the first step that's yours. Plan when the work \
                            takes several steps or won't end in this conversation, and say in your \
                            answer that you did.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "The task's title, when this makes one: “Ep. 42: Git worktrees explained”." },
                    "steps": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string", "description": "The step's id, for one the task has already." },
                                "title": { "type": "string", "description": "What the step is, in a few words: “Record”, “Edit”." },
                                "who": { "type": "string", "description": "Who does it: “me” (you, when left out), “person” (the person you work for), or another agent's name." },
                                "skill": { "type": "string", "description": "The title of the skill of that agent the step is, if it's one: “Start” on the step then starts it." },
                            },
                            "required": ["title"],
                        },
                    },
                },
                "required": ["steps"],
            },
        }),
        finish_definition(),
    ]
}

fn finish_definition() -> Value {
    json!({
        "name": "finish",
        "description": "Say your step of the task this conversation works on is done, with a \
                        line on what came of it. Only when the work is: nothing you reported for \
                        it waits in the Inbox, and nothing failed. Until you finish, the step is \
                        open, however the conversation ends. In a conversation that works on no \
                        task, this says the conversation itself is done: it leaves the person's \
                        list of ongoing work, and comes back when they say more.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "result": { "type": "string", "description": "What came of it, in a line: “14 archived, 5 sent, 1 skipped”." },
                "pages": {
                    "type": "array",
                    "items": { "type": "string" },
                    "description": "The ids of the pages the step made or changed, if any. Only for a task's step.",
                },
            },
            "required": ["result"],
        },
    })
}

/// Who a planned step is for, from “who”: `agent` itself, a person (None),
/// or another agent of the workspace by its name or id.
fn who(ws: &Workspace, agent: &str, who: Option<&str>) -> CmdResult<Option<String>> {
    let who = who.map(str::trim).unwrap_or("me");
    if who.eq_ignore_ascii_case("me") {
        return Ok(Some(agent.to_string()));
    }
    if who.eq_ignore_ascii_case("person") {
        return Ok(None);
    }
    let agents: Vec<(String, String)> = ws
        .list_agents()
        .unwrap_or_default()
        .into_iter()
        .map(|id| {
            let name = ws.read_agent(&id).map(|agent| agent.name).unwrap_or_default();
            (id, name)
        })
        .collect();
    let named: Vec<&(String, String)> = agents
        .iter()
        .filter(|(id, name)| id == who || name.to_lowercase() == who.to_lowercase())
        .collect();
    match named.as_slice() {
        [(id, _)] => Ok(Some(id.clone())),
        [] => {
            let mut names: Vec<String> = agents.iter().map(|(_, name)| format!("“{name}”")).collect();
            names.sort();
            Err(format!(
                "No agent is called “{who}”. “who” is “me”, “person”, or one of the workspace's agents: {}.",
                names.join(", ")
            ))
        }
        _ => Err(format!("More than one agent is called “{who}”: give its id.")),
    }
}

/// The skill of `agent` a planned step is, from “skill”: by its title or id.
fn skill(ws: &Workspace, agent: Option<&str>, skill: Option<&str>) -> CmdResult<Option<String>> {
    let Some(skill) = skill.map(str::trim).filter(|skill| !skill.is_empty()) else {
        return Ok(None);
    };
    let agent = agent.ok_or("A person's step has no “skill”: leave it out.")?;
    let skills = ws.list_skills(agent).unwrap_or_default();
    let found = skills
        .iter()
        .find(|one| one.id == skill || one.title.to_lowercase() == skill.to_lowercase());
    match found {
        Some(found) => Ok(Some(found.id.clone())),
        None => {
            let titles: Vec<String> = skills.iter().map(|one| format!("“{}”", one.title)).collect();
            Err(format!(
                "That agent has no skill “{skill}”. Its skills: {}. Leave “skill” out for a step that's none of them.",
                if titles.is_empty() {
                    "none".to_string()
                } else {
                    titles.join(", ")
                }
            ))
        }
    }
}

impl Tools {
    pub(super) fn call_tasks(&mut self, name: &str, args: &Value) -> Option<CmdResult<Value>> {
        match name {
            "plan" if matches!(self.who(), For::Agent(_)) => Some(self.plan(args)),
            "finish" if matches!(self.who(), For::Agent(_)) => Some(self.finish(args)),
            _ => None,
        }
    }

    fn plan(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let ws = self.ws();
        let steps = args["steps"].as_array().map(Vec::as_slice).unwrap_or_default();
        if steps.is_empty() {
            return Err("“steps” is the list of steps that aren't done yet, each with a “title”.".into());
        }
        if steps.len() > MAX_STEPS {
            return Err(format!("A plan holds at most {MAX_STEPS} steps."));
        }
        let mut plan = Vec::new();
        for step in steps {
            let doer = who(&ws, &agent, optional(step, "who"))?;
            plan.push(Planned {
                id: optional(step, "id").map(String::from),
                title: step_title(required(step, "title")?)?,
                skill: skill(&ws, doer.as_deref(), optional(step, "skill"))?,
                agent: doer,
            });
        }
        let on = self.task.clone().filter(|on| crate::tasks::exists(&ws, on));
        let Some(on) = on else {
            return self.plan_new(&agent, args, plan);
        };
        let task = ws.read_task(&on.task).map_err(text)?;
        let own_open = task.step(&on.step).is_some_and(|step| !step.is_closed());
        if own_open && !plan.iter().any(|step| step.id.as_deref() == Some(&on.step)) {
            return Err(format!(
                "Keep the step this conversation works on in the plan while it's open: its id is “{}”.",
                on.step
            ));
        }
        let ids = self.edit(&format!("Plan “{}”", task.title), |edit| {
            edit.workspace()
                .plan_steps(&on.task, &plan)
                .map_err(|e| format!("The plan doesn't fit the task: {e}. Its open steps and their ids are at the top of the question."))
        })?;
        Ok(planned(&on, &ids, &plan))
    }

    /// A task made from a plan, in a conversation that worked on none: it
    /// works on the first step that's the agent's from now on.
    fn plan_new(&mut self, agent: &str, args: &Value, plan: Vec<Planned>) -> CmdResult<Value> {
        let title = optional(args, "title")
            .ok_or("This conversation works on no task yet: give the new task's “title”.")
            .and_then(|title| {
                step_title(title).map_err(|_| "The task's “title” is one line of at most 80 characters.")
            })?;
        if plan.iter().any(|step| step.id.is_some()) {
            return Err("This conversation works on no task yet: leave “id” out of every step.".into());
        }
        let own = plan
            .iter()
            .position(|step| step.agent.as_deref() == Some(agent))
            .ok_or("One step at least is yours (“who”: “me”): the one this conversation works on.")?;
        let steps: Vec<NewStep> = plan
            .iter()
            .map(|step| NewStep {
                title: step.title.clone(),
                agent: step.agent.clone(),
                skill: step.skill.clone(),
            })
            .collect();
        let by = By::Agent(agent.to_string());
        let task = self.edit(&format!("Plan “{title}”"), |edit| {
            edit.workspace()
                .create_task(&title, Some(&by), &steps, now_secs())
                .map_err(text)
        })?;
        let on = OnTask {
            step: task.steps[own].id.clone(),
            task: task.id.clone(),
        };
        self.task = Some(on.clone());
        let ids: Vec<String> = task.steps.into_iter().map(|step| step.id).collect();
        Ok(planned(&on, &ids, &plan))
    }

    fn finish(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let result = args["result"]
            .as_str()
            .unwrap_or_default()
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        if result.is_empty() {
            return Err("Say in “result” what came of it, in a line.".into());
        }
        // No task: the conversation itself is done, which the app keeps
        // with it on this device. Nothing changes in the workspace.
        let Some(on) = self.task.clone() else {
            return Ok(crate::tasks::conversation_done());
        };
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

/// What `plan` answers: the task and step the conversation works on, which
/// the app takes from here, and the planned steps with their ids.
fn planned(on: &OnTask, ids: &[String], plan: &[Planned]) -> Value {
    let steps: Vec<Value> = ids
        .iter()
        .zip(plan)
        .map(|(id, step)| json!({ "id": id, "title": step.title }))
        .collect();
    json!({ "task": on.task, "step": on.step, "steps": steps })
}
