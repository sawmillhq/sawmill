//! The tools an agent has for changing itself: its name and what it does,
//! a new skill, and its notes (`docs/agents-design.md`). A skill is a page
//! of its project's, so it's read, changed and deleted with the page tools,
//! which refuse another project's (`Tools::may_change`). Only a server
//! started for an agent has these, and only for that agent; one started to
//! make a new project can make one, and then has them for its agent.

use serde_json::{Value, json};

use super::{Tools, optional, required};
use crate::ai::skills;
use crate::commands::{CmdResult, text};

/// Whom the server works for besides the person: nobody, an agent of the
/// workspace, or an agent still to be made.
#[derive(Debug, Clone, PartialEq)]
pub enum For {
    Anyone,
    Agent(String),
    NewProject,
}

/// How `sawmill mcp <folder> --agent <id>` names an agent still to be made.
/// A project's id is twelve letters and digits, so never this.
pub const NEW_PROJECT: &str = "new";

impl For {
    /// From the `--agent` argument.
    pub fn from_arg(agent: Option<&str>) -> Self {
        match agent {
            None => Self::Anyone,
            Some(NEW_PROJECT) => Self::NewProject,
            Some(id) => Self::Agent(id.to_string()),
        }
    }
}

/// The tools for `who`, as `tools/list` gives them.
pub fn definitions(who: &For) -> Vec<Value> {
    let mut tools = Vec::new();
    if *who == For::Anyone {
        return tools;
    }
    if *who == For::NewProject {
        tools.push(json!({
            "name": "create_project",
            "description": "Make the new project, once you know what its agent should do. Then give it its \
                            skills with make_skill. Can be done once.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string", "description": "A short name, such as “Script coach”." },
                    "description": { "type": "string", "description": "One line on what its agent does." },
                },
                "required": ["name", "description"],
            },
        }));
    }
    tools.extend([
        json!({
            "name": "update_project",
            "description": "Change the project's name, the line on what its agent does, or both.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "description": { "type": "string" },
                },
            },
        }),
        json!({
            "name": "make_skill",
            "description": "Add a skill to the project: a job its agent does, with the steps it follows. \
                            A skill is a page of yours: read and change it with read_page and \
                            update_page, put what its steps point to in pages under it \
                            (create_page with the skill as parent) and link to them, and move it \
                            to the Trash with delete_page when the user asks. Returns its id.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string", "description": "What the person sees, such as “Check the hook”." },
                    "text": { "type": "string", "description": "The steps, as Markdown, written to the agent." },
                },
                "required": ["title", "text"],
            },
        }),
        json!({
            "name": "read_skill",
            "description": "Read one of the skills you were told you can read, by its id \
                            (“sawmill/…”). Your own skills are pages: read them with read_page.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": { "type": "string", "description": "The skill's id." },
                },
                "required": ["id"],
            },
        }),
        json!({
            "name": "add_secret",
            "description": "Say that your scripts need a secret (an API key, a token, a \
                            password): the person then fills it in on your page, on each device, \
                            and it stays in that device's keychain. Your commands get it as an \
                            environment variable named “env”. Never ask for its value in \
                            the conversation, and never write one in a file or a page. Giving one \
                            you have again changes its name.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "env": { "type": "string", "description": "The variable your scripts read it from, such as MONEYBIRD_TOKEN." },
                    "name": { "type": "string", "description": "What it is, for the person, such as “Moneybird API token”." },
                },
                "required": ["env", "name"],
            },
        }),
        json!({
            "name": "update_notes",
            "description": "The project's notes: feedback on how its agent works, which it reads before \
                            everything it does. Give “add” for one more note, or “text” for all \
                            of them again (to change or remove one).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "add": { "type": "string", "description": "A note, in a line." },
                    "text": { "type": "string", "description": "All the notes, as a Markdown list." },
                },
            },
        }),
    ]);
    tools
}

impl Tools {
    /// Run one of these tools; `None` when it's none of them.
    pub(super) fn call_itself(&mut self, name: &str, args: &Value) -> Option<CmdResult<Value>> {
        if self.who == For::Anyone {
            return None;
        }
        Some(match name {
            "create_project" if self.who == For::NewProject => self.create_project(args),
            "create_project" => Err("The project is made already: change it with update_project.".into()),
            "update_project" => self.update_project(args),
            "make_skill" => self.make_skill(args),
            "read_skill" => self.read_skill(args),
            "update_notes" => self.update_notes(args),
            "add_secret" => self.add_secret(args),
            _ => return None,
        })
    }

    /// The agent these tools are for, once there is one.
    pub(super) fn agent(&self) -> CmdResult<String> {
        match &self.who {
            For::Agent(id) => Ok(id.clone()),
            _ => Err("Make the project first, with create_project.".into()),
        }
    }

    fn create_project(&mut self, args: &Value) -> CmdResult<Value> {
        let name = required(args, "name")?.trim();
        if name.is_empty() {
            return Err("Give the project a name.".into());
        }
        let description = required(args, "description")?.trim();
        let id = self.edit(&format!("Create project “{name}”"), |edit| {
            edit.workspace().create_project(name, description).map_err(text)
        })?;
        self.who = For::Agent(id.clone());
        // Its edits from now on are its own.
        self.sign();
        Ok(json!({ "id": id }))
    }

    fn update_project(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let name = optional(args, "name").map(str::trim);
        let description = optional(args, "description").map(str::trim);
        if name.is_some_and(str::is_empty) {
            return Err("The project needs a name.".into());
        }
        if name.is_none() && description.is_none() {
            return Err("Give a new “name”, “description” or both.".into());
        }
        self.edit("Change project", |edit| {
            let ws = edit.workspace();
            for (key, value) in [("name", name), ("description", description)] {
                if let Some(value) = value {
                    ws.set_project_field(&agent, key, Some(value.into()))
                        .map_err(text)?;
                }
            }
            Ok(())
        })?;
        Ok(json!({ "ok": true }))
    }

    fn make_skill(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let title = required(args, "title")?.trim();
        if title.is_empty() {
            return Err("Give the skill a title.".into());
        }
        let steps = format!("{}\n", required(args, "text")?.trim());
        let id = self.edit(&format!("Add skill “{title}”"), |edit| {
            edit.workspace().create_skill(&agent, title, &steps).map_err(text)
        })?;
        self.saw(&id);
        Ok(json!({ "id": id }))
    }

    fn read_skill(&mut self, args: &Value) -> CmdResult<Value> {
        let id = required(args, "id")?.trim();
        match skills::on_demand(id) {
            Some(builtin) => Ok(json!({ "id": id, "instructions": builtin.instructions() })),
            None => Err(format!(
                "There's no skill “{id}” to read here. Your own skills are pages: read them with read_page."
            )),
        }
    }

    fn add_secret(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let env = required(args, "env")?.trim();
        let name = required(args, "name")?.trim();
        docsync::secrets::check_env(env)?;
        if name.is_empty() {
            return Err("Say what it is in “name”, such as “Moneybird API token”.".into());
        }
        self.edit(&format!("Add secret {env}"), |edit| {
            edit.workspace()
                .set_project_secret(&agent, env, name)
                .map_err(text)
        })?;
        Ok(json!({
            "ok": true,
            "next": "Ask the person to fill it in on your page, under Secrets; it isn't there until they do."
        }))
    }

    fn update_notes(&mut self, args: &Value) -> CmdResult<Value> {
        let agent = self.agent()?;
        let (add, whole) = (optional(args, "add"), optional(args, "text"));
        if add.is_some() == whole.is_some() {
            return Err("Give one of “add” or “text”.".into());
        }
        self.edit("Change project notes", |edit| {
            let ws = edit.workspace();
            match add {
                Some(note) => ws.add_note(&agent, note),
                None => ws.write_notes(&agent, whole.unwrap_or_default()),
            }
            .map_err(text)
        })?;
        Ok(json!({ "ok": true }))
    }
}
