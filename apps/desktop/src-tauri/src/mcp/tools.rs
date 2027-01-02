//! The tools an agent has, one module per kind: pages (`pages.rs`),
//! databases and their rows (`databases.rs`), folders, moving pages and
//! naming the workspace (`arrange.rs`), the Trash (`trash.rs`), adding
//! files to pages (`files.rs`), changing columns (`columns.rs`) and views
//! (`views.rs`). A
//! server started for an agent also has the tools to change that agent
//! itself (`itself.rs`), for its Inbox items (`inbox.rs`) and for its task:
//! making one, and saying it's done (`tasks.rs`). What they share
//! is here: the arguments, and finding a page by its id.
//!
//! Each change runs in one `SyncEngine::edit`, so it's committed whole, in
//! the agent's name. Columns are named as the user sees them, never by id,
//! and values are checked against their column's type, as the window's are.

mod arrange;
mod cells;
mod columns;
mod databases;
mod files;
mod inbox;
mod itself;
mod pages;
mod tasks;
mod trash;
mod views;

use std::collections::HashMap;

use docsync::{Editing, Person, SyncEngine, Workspace};
use serde_json::{Value, json};

use crate::commands::{CmdResult, text};
use crate::page_properties::{self, Kind};
use crate::tree::PageSummary;

use cells::{cells_for, column_in, column_list, column_named, schema_of};
pub use itself::{For, NEW_PROJECT};

pub struct Tools {
    engine: SyncEngine,
    /// Each page's text as the agent last saw it. When it writes a page's
    /// whole text again, this is what it started from, so what a person
    /// changed in between is merged in rather than lost.
    seen: HashMap<String, String>,
    /// Whom it works for: an agent can change itself.
    who: For,
    /// The task its conversation works on, by id: given when it starts, or
    /// made by its first report or by `make_task`.
    task: Option<String>,
    /// What the client calls itself: who changes are by when they work for
    /// no agent.
    client: String,
}

/// The tools as `tools/list` gives them, for `who`.
pub fn definitions(who: &For) -> Value {
    let mut tools = pages::definitions();
    tools.extend(databases::definitions());
    tools.extend(arrange::definitions());
    tools.extend(trash::definitions());
    tools.extend(files::definitions());
    tools.extend(columns::definitions());
    tools.extend(views::definitions());
    tools.extend(itself::definitions(who));
    tools.extend(inbox::definitions(who));
    tools.extend(tasks::definitions(who));
    tools.into()
}

impl Tools {
    pub fn new(engine: SyncEngine, who: For) -> Self {
        Self {
            engine,
            seen: HashMap::new(),
            who,
            task: None,
            client: String::new(),
        }
    }

    pub fn work_on(&mut self, task: Option<String>) {
        self.task = task;
    }

    pub fn who(&self) -> &For {
        &self.who
    }

    /// Commit as `client` (Claude Code) from now on; as the agent these
    /// tools work for, by its name and id, once there is one, so its edits
    /// show like anyone's.
    pub fn sign_as(&mut self, client: &str) {
        self.client = client.to_string();
        self.sign();
    }

    fn sign(&self) {
        let project = match &self.who {
            For::Agent(id) => self.ws().read_project(id).ok().filter(|a| !a.name.is_empty()),
            _ => None,
        };
        self.engine.set_person(Some(match project {
            Some(project) => Person::workspace_agent(&project.name, &project.id),
            None => Person::agent(&self.client),
        }));
    }

    pub fn engine(&self) -> &SyncEngine {
        &self.engine
    }

    /// Run a tool: the blocks of text it answers with, or why it couldn't.
    /// `None` when there's no such tool.
    pub fn call(&mut self, name: &str, args: &Value) -> Option<CmdResult<Vec<String>>> {
        if let Some(result) = self.call_pages(name, args) {
            return Some(result);
        }
        let own = self.call_databases(name, args);
        let own = own.or_else(|| self.call_arrange(name, args));
        let own = own.or_else(|| self.call_trash(name, args));
        let own = own.or_else(|| self.call_files(name, args));
        let own = own.or_else(|| self.call_columns(name, args));
        let own = own.or_else(|| self.call_views(name, args));
        let own = own.or_else(|| self.call_itself(name, args));
        let own = own.or_else(|| self.call_inbox(name, args));
        let own = own.or_else(|| self.call_tasks(name, args));
        own.map(|result| result.map(|value| vec![value.to_string()]))
    }

    fn ws(&self) -> Workspace {
        Workspace::new(self.engine.root())
    }

    /// Change the workspace as the agent: one commit, described by `message`.
    fn edit<T>(&self, message: &str, change: impl FnOnce(&Editing) -> CmdResult<T>) -> CmdResult<T> {
        self.engine.edit(message, |edit| Ok(change(edit))).map_err(text)?
    }

    /// Refuse page `id` when it's a project's skill, or under one, and that
    /// project's agent isn't the one these tools work for: only its own
    /// agent and people change a skill (`docs/agents-design.md`, "Skills").
    fn may_change(&self, ws: &Workspace, id: &str) -> CmdResult<()> {
        let Some((project, _)) = ws.skill_of(id).map_err(text)? else {
            return Ok(());
        };
        if self.who == For::Agent(project.clone()) {
            return Ok(());
        }
        let name = ws.read_project(&project).map(|p| p.name).unwrap_or_default();
        Err(format!(
            "This page is a skill of the project “{name}”, or part of one: only that project's agent changes it, when the user asks it to."
        ))
    }

    /// Remember a page's text as it is now, as what the agent last saw.
    fn saw(&mut self, id: &str) {
        let body = self.ws().read_body(id).unwrap_or_default();
        self.seen.insert(id.to_string(), body);
    }
}

// ---- arguments -------------------------------------------------------------

fn required<'a>(args: &'a Value, key: &str) -> CmdResult<&'a str> {
    args[key]
        .as_str()
        .ok_or_else(|| format!("“{key}” is needed, as text."))
}

fn optional<'a>(args: &'a Value, key: &str) -> Option<&'a str> {
    args[key].as_str()
}

/// How many results at most: “limit”, or `default` without one.
fn limit(args: &Value, default: usize) -> usize {
    args["limit"].as_u64().map_or(default, |n| n.max(1) as usize)
}

/// What create_page, create_database and move_page say to both a page to
/// go under and a folder.
const PARENT_OR_FOLDER: &str =
    "Give “parent” or “folder”, not both: a page under another page is in that page's folder.";

/// The folder “folder” names, if it's given; an id that isn't a folder's
/// says how to find one.
fn folder_arg<'a>(ws: &Workspace, args: &'a Value) -> CmdResult<Option<&'a str>> {
    match optional(args, "folder") {
        Some(id) if !ws.folder_exists(id) => Err(format!(
            "No folder has the id “{id}”. Find folders with list_folders."
        )),
        folder => Ok(folder),
    }
}

/// The folder a new page goes in: “folder”, which only a page at the top
/// level takes. `None` leaves it in the first folder, where it's made.
fn new_page_folder<'a>(ws: &Workspace, args: &'a Value, parent: Option<&str>) -> CmdResult<Option<&'a str>> {
    let folder = folder_arg(ws, args)?;
    if folder.is_some() && parent.is_some() {
        return Err(PARENT_OR_FOLDER.into());
    }
    Ok(folder)
}

// ---- pages -------------------------------------------------------------------

/// What a page is; an id that isn't a page's says how to find one.
fn page_kind(ws: &Workspace, id: &str) -> CmdResult<Kind> {
    if !ws.page_exists(id) {
        return Err(format!(
            "No page has the id “{id}”. Find pages with search or list_pages."
        ));
    }
    page_properties::kind(ws, id)
}

/// Refuse a parent that isn't a page. Any page can hold pages, a database
/// row too, as in the window (`folders::check_new_page`).
fn check_parent(ws: &Workspace, parent: &str) -> CmdResult<()> {
    page_kind(ws, parent).map(drop)
}

fn page_json(page: &PageSummary) -> Value {
    let mut entry = json!({ "id": page.id, "title": page.title, "kind": page.kind });
    if let Some(project) = &page.project {
        entry["project"] = project.as_str().into();
    }
    if let Some(icon) = &page.icon {
        entry["icon"] = icon.as_str().into();
    }
    match (&page.parent, &page.folder) {
        (Some(parent), _) => entry["parent"] = parent.as_str().into(),
        (None, Some(folder)) => entry["folder"] = folder.as_str().into(),
        (None, None) => {}
    }
    if let Some(database) = &page.database {
        entry["database"] = database.as_str().into();
    }
    entry
}

/// A title for a commit message.
fn shown(title: &str) -> &str {
    if title.is_empty() { "Untitled" } else { title }
}

/// Text ends with a line break, as the editor writes it.
fn with_newline(body: &str) -> String {
    if body.is_empty() || body.ends_with('\n') {
        body.to_string()
    } else {
        format!("{body}\n")
    }
}

/// `body` with `more` after it, as a block of its own.
fn appended(body: &str, more: &str) -> String {
    let (body, more) = (body.trim_end(), more.trim_start_matches('\n'));
    if body.is_empty() {
        with_newline(more)
    } else {
        format!("{body}\n\n{}", with_newline(more))
    }
}
