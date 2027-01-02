//! What the AI did with one of the workspace's tools (`mcp/tools.rs`), in
//! words for the chat: "Read “Roadmap”", "Added 3 rows to “Tasks”". Made
//! when the tool has answered, so a page it created is there to link to.

use std::cell::LazyCell;
use std::fs;
use std::path::{Path, PathBuf};

use docsync::Workspace;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::ai::device::{self, OnDevice};
use crate::tree;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Step {
    /// What it did, read before `what`: "Read", "Created", "Searched for".
    pub did: String,
    /// What it did that to, as it was called then: a page's title, a
    /// database's name, the words it searched for.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub what: Option<String>,
    /// The page to open for it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub page: Option<String>,
    /// It made or changed something.
    #[serde(default)]
    pub changed: bool,
    /// The tool refused: nothing was read or changed.
    #[serde(default)]
    pub failed: bool,
    /// How much of the answer was written by then, in UTF-16 code units,
    /// as the window counts: what came before it was said on the way.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub after: Option<usize>,
}

/// Something the AI asks to do on this device, in words for the chat:
/// "Run the command “ls”", with why it wants to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Asking {
    /// What the answer goes to (`chat_answer`).
    pub id: String,
    /// What it wants to do, read before `what`: "Run the command".
    pub does: String,
    /// What to, whole: the command, the file, the address.
    pub what: Option<String>,
    /// Why, as it says it.
    pub why: Option<String>,
    /// The folder to allow for good instead, when it asks to read: the
    /// project the file is in.
    pub folder: Option<PathBuf>,
}

/// One of the harness's own tools on the device (`ai::DeviceTool`): what
/// asking for it says, what was done with it, and what to, as given. The
/// window groups steps by what was done (`ON_DEVICE`, chat.ts): change
/// the words there too.
fn on_device(tool: &str, input: &Value) -> Option<(&'static str, &'static str, Option<String>)> {
    let field = |name: &str| input[name].as_str().map(str::to_string);
    Some(match tool {
        "Bash" => ("Run the command", "Ran the command", field("command")),
        "Read" => ("Read the file", "Read the file", field("file_path")),
        "Write" => ("Write the file", "Wrote the file", field("file_path")),
        "Edit" => ("Change the file", "Changed the file", field("file_path")),
        // By the folder, not the pattern ("**/*.md"), which few can read.
        "Glob" => match field("path") {
            Some(folder) => (
                "Look through the files in",
                "Looked through the files in",
                Some(folder),
            ),
            None => ("Look through its files", "Looked through its files", None),
        },
        "Grep" => ("Search the files for", "Searched the files for", field("pattern")),
        "WebFetch" => ("Read the web page", "Read the web page", field("url")),
        "WebSearch" => ("Search the web for", "Searched the web for", field("query")),
        _ => return None,
    })
}

/// How much of a command a step shows; asking shows all of it.
const STEP_WHAT: usize = 120;

/// What asking to use `tool` with `input` says, in the workspace at
/// `workspace`.
pub fn asking(id: String, tool: &str, input: &Value, why: Option<String>, workspace: &Path) -> Asking {
    let (does, what) = match on_device(tool, input) {
        // A file or folder whole, but from the home folder ("~/…").
        Some((does, _, what)) if matches!(tool, "Read" | "Write" | "Edit" | "Glob") => (
            does.to_string(),
            what.map(|path| shown_path(&path, None, device::home_folder().as_deref())),
        ),
        Some((does, _, what)) => (does.to_string(), what),
        None => (format!("Use {tool}"), None),
    };
    // Only a reason of its own: for a file search Claude Code gives the
    // pattern again ("*/*").
    let repeats = |why: &String| {
        input
            .as_object()
            .is_some_and(|fields| fields.values().any(|value| value.as_str() == Some(why.trim())))
    };
    let why = why.filter(|why| !why.trim().is_empty() && !repeats(why));
    let reading = reading(tool, input);
    // A workspace's pages change through the app, never as files.
    let workspace = fs::canonicalize(workspace).unwrap_or_else(|_| workspace.to_path_buf());
    let folder = reading
        .and_then(|path| device::folder_to_give(Path::new(path), device::home_folder().as_deref()))
        .filter(|folder| !folder.starts_with(&workspace) && !workspace.starts_with(folder));
    Asking {
        id,
        does,
        what,
        why,
        folder,
    }
}

/// The file or folder that using `tool` with `input` reads on this device.
pub fn reading<'a>(tool: &str, input: &'a Value) -> Option<&'a str> {
    match tool {
        "Read" => input["file_path"].as_str(),
        "Glob" | "Grep" => input["path"].as_str(),
        _ => None,
    }
}

/// `path` as a step shows it: from the folder it's in when that's the
/// AI's own or one it was given (`rules/auto.yaml`, `email/rules/auto.yaml`),
/// else whole, with `~` for the home folder.
fn shown_path(path: &str, device: Option<&OnDevice>, home: Option<&Path>) -> String {
    let path = Path::new(path);
    let slashed = |path: &Path| path.display().to_string().replace('\\', "/");
    if let Some(device) = device {
        let own = fs::canonicalize(&device.home).unwrap_or_else(|_| device.home.clone());
        for own in [&device.home, &own] {
            if let Ok(inside) = path.strip_prefix(own)
                && !inside.as_os_str().is_empty()
            {
                return slashed(inside);
            }
        }
        // Its code in the workspace (`projects/<id>/scripts/`).
        if let Some(scripts) = &device.scripts {
            let real = fs::canonicalize(scripts).unwrap_or_else(|_| scripts.clone());
            for scripts in [scripts, &real] {
                if let Ok(inside) = path.strip_prefix(scripts) {
                    return slashed(&Path::new("scripts").join(inside))
                        .trim_end_matches('/')
                        .to_string();
                }
            }
        }
        for folder in &device.access.folders {
            if let (Ok(inside), Some(name)) = (path.strip_prefix(&folder.path), folder.path.file_name()) {
                return slashed(&Path::new(name).join(inside))
                    .trim_end_matches('/')
                    .to_string();
            }
        }
    }
    match home.and_then(|home| path.strip_prefix(home).ok()) {
        Some(inside) => format!("~/{}", slashed(inside)),
        None => slashed(path),
    }
}

/// The step for a call of `tool` with `input`, which gave `result`, by
/// an AI with `device` on this device.
pub fn step(
    ws: &Workspace,
    tool: &str,
    input: &Value,
    result: &str,
    failed: bool,
    device: Option<&OnDevice>,
) -> Step {
    // Only the steps about a page need the pages: not a command or a file.
    let pages = LazyCell::new(|| tree::list_pages(ws).unwrap_or_default());
    let result: Value = serde_json::from_str(result).unwrap_or_default();
    let page = |id: &Value| pages.iter().find(|page| Some(page.id.as_str()) == id.as_str());
    let link = |id: &Value| page(id).map(|page| page.id.clone());
    let titled = |title: &str| Some(if title.is_empty() { "Untitled" } else { title }.to_string());
    let database = |id: &Value| {
        id.as_str()
            .and_then(|id| ws.read_schema(id).ok())
            .map(|schema| schema.name)
    };
    // The first page that shows a database is where its rows are seen.
    let shown_on = |db: &Value| {
        pages
            .iter()
            .find(|page| page.kind == "database" && page.database.as_deref() == db.as_str())
            .map(|page| page.id.clone())
    };
    let about_page = |did: &str, id: &Value, changed: bool| Step {
        did: did.to_string(),
        what: page(id).and_then(|page| titled(&page.title)),
        page: link(id),
        changed,
        ..Step::default()
    };
    let about_database = |did: String, db: &Value, changed: bool| Step {
        did,
        what: database(db),
        page: shown_on(db),
        changed,
        ..Step::default()
    };
    let only = |did: &str| Step {
        did: did.to_string(),
        ..Step::default()
    };
    let mut step = match tool {
        "list_pages" => only("Looked through the pages"),
        "search" => Step {
            what: input["query"].as_str().map(str::to_string),
            ..only("Searched for")
        },
        "read_page" => about_page("Read", &input["id"], false),
        "create_page" => Step {
            // Before it exists (or when it couldn't be made) there's only
            // the title that was asked for.
            what: input["title"].as_str().and_then(titled),
            ..about_page("Created", &result["id"], true)
        },
        "update_page" => about_page("Changed", &input["id"], true),
        "show_page" => about_page("Opened", &input["id"], false),
        "move_page" => about_page("Moved", &input["id"], true),
        // Gone by now: its title is in the result.
        "delete_page" => Step {
            what: result["title"].as_str().and_then(titled),
            changed: true,
            ..only("Moved to the Trash")
        },
        "list_trash" => only("Looked in the Trash"),
        "restore_from_trash" => Step {
            what: result["title"].as_str().and_then(titled),
            // A page (or a row) to open once it's back.
            page: link(&result["id"]),
            changed: true,
            ..only("Restored")
        },
        "add_file" => about_page("Added a file to", &input["page"], true),
        // Chats from before the rename still hold `update_space` steps.
        "update_workspace" | "update_space" => Step {
            what: input["name"].as_str().map(str::to_string),
            changed: true,
            ..only(if input["name"].is_string() {
                "Renamed the workspace to"
            } else {
                "Changed the workspace's icon"
            })
        },
        "list_backlinks" => about_page("Looked for links to", &input["id"], false),
        "list_databases" => only("Looked through the databases"),
        "create_database" => Step {
            what: input["name"].as_str().map(str::to_string),
            page: link(&result["page"]),
            changed: true,
            ..only("Created the database")
        },
        "add_rows" => {
            let did = match input["rows"].as_array().map_or(0, Vec::len) {
                1 => "Added a row to".to_string(),
                n => format!("Added {n} rows to"),
            };
            about_database(did, &input["database"], true)
        }
        "update_row" => about_page("Changed the row", &input["row"], true),
        "add_column" => about_database("Added a column to".to_string(), &input["database"], true),
        "update_column" => about_database("Changed a column of".to_string(), &input["database"], true),
        "rename_database" => about_database("Renamed the database to".to_string(), &input["database"], true),
        "set_view" => about_page("Set up a view of", &input["page"], true),
        "move_row" => about_page("Moved the card", &input["row"], true),
        "query_database" => about_database("Read the database".to_string(), &input["database"], false),
        // The agent itself, which has no page to open (yet).
        "create_project" => Step {
            what: input["name"].as_str().map(str::to_string),
            changed: true,
            ..only("Made the project")
        },
        "update_project" => Step {
            changed: true,
            ..only(match input["name"].as_str() {
                Some(_) => "Renamed itself",
                None => "Changed what it does",
            })
        },
        "make_skill" => Step {
            what: input["title"].as_str().and_then(titled),
            page: link(&result["id"]),
            changed: true,
            ..only("Added the skill")
        },
        "update_notes" => Step {
            changed: true,
            ..only(if input["add"].is_string() {
                "Added a note"
            } else {
                "Changed its notes"
            })
        },
        // What it has for the person, which the Inbox shows.
        "report" => Step {
            what: input["title"].as_str().map(str::to_string),
            changed: true,
            ..only(if result["did"] == "made" {
                "Put in the Inbox"
            } else {
                "Updated in the Inbox"
            })
        },
        "list_reports" => only("Looked through its Inbox items"),
        // A built-in skill is how Sawmill works, which the person never
        // sees by name.
        "read_skill" => match input["id"].as_str().unwrap_or_default() {
            "sawmill/scripts" => only("Looked up how to write scripts"),
            "sawmill/tidy" => only("Looked up how to tidy up"),
            "sawmill/skills" => only("Looked up how skills work"),
            _ => only("Looked up how to work"),
        },
        "withdraw" => Step {
            changed: true,
            ..only("Took an item out of the Inbox")
        },
        // Its task: the checklist it planned and ticked, and the task
        // said to be done, or without a task the conversation.
        "plan" => Step {
            what: input["title"].as_str().map(str::to_string),
            changed: true,
            ..only(if input["title"].is_string() {
                "Made a task"
            } else {
                "Changed the checklist"
            })
        },
        "tick" => Step {
            changed: true,
            ..only(if input["done"] == false {
                "Took a tick back"
            } else {
                "Ticked the checklist"
            })
        },
        "finish" if result["done"] == "conversation" => Step {
            what: input["result"].as_str().map(shortened),
            ..only("Marked this conversation as done")
        },
        "finish" => Step {
            what: input["result"].as_str().map(shortened),
            changed: true,
            ..only("Marked the task as done")
        },
        other => match on_device(other, input) {
            Some((_, did, what)) => {
                let home = device::home_folder();
                let shown = |path: &str| shown_path(path, device, home.as_deref());
                Step {
                    // A file or folder from the folder it's in, so two of
                    // the same name tell apart.
                    what: what.map(|what| match other {
                        "Read" | "Write" | "Edit" | "Glob" => shown(&what),
                        _ => shortened(&what),
                    }),
                    ..only(did)
                }
            }
            // Never a tool's own name, which means nothing to the person.
            None => only("Used a tool"),
        },
    };
    if failed {
        step.failed = true;
        step.changed = false;
    }
    step
}

/// `text` on one line, cut at [`STEP_WHAT`] characters.
fn shortened(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    match line.char_indices().nth(STEP_WHAT) {
        Some((end, _)) => format!("{}…", &line[..end]),
        None => line,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mcp::{For, Server};
    use serde_json::json;
    use std::sync::Arc;

    /// A workspace, changed through the tools themselves, so the steps are
    /// made from what the tools really take and give.
    struct TestWorkspace {
        server: Server,
        dir: tempfile::TempDir,
    }

    impl TestWorkspace {
        fn new() -> Self {
            Self::working_for(For::Anyone)
        }

        fn working_for(who: For) -> Self {
            let dir = tempfile::tempdir().unwrap();
            let git = Arc::new(crate::git::git());
            docsync::SyncEngine::init(
                git,
                dir.path(),
                docsync::SyncConfig::new("laptop"),
                Arc::new(docsync::SystemClock),
            )
            .unwrap();
            Self {
                server: Server::open(dir.path(), who).unwrap(),
                dir,
            }
        }

        /// Call a tool, as an agent would, and make the step for it.
        fn call(&mut self, tool: &str, input: Value) -> (Step, Value) {
            let message = json!({
                "jsonrpc": "2.0", "id": 1, "method": "tools/call",
                "params": { "name": tool, "arguments": input },
            });
            let reply = self.server.handle(&message.to_string()).unwrap();
            let result = &reply["result"];
            let text: Vec<&str> = result["content"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(|block| block["text"].as_str())
                .collect();
            let text = text.join("\n");
            let failed = result["isError"] == true;
            let ws = Workspace::new(self.dir.path());
            (
                step(&ws, tool, &input, &text, failed, None),
                serde_json::from_str(&text).unwrap_or_default(),
            )
        }
    }

    fn did(did: &str, what: Option<&str>) -> Step {
        Step {
            did: did.into(),
            what: what.map(str::to_string),
            ..Step::default()
        }
    }

    #[test]
    fn pages_read_made_and_changed() {
        let mut workspace = TestWorkspace::new();
        let (created, result) = workspace.call("create_page", json!({"title": "Roadmap", "text": "Soon."}));
        let id = result["id"].as_str().unwrap().to_string();
        assert_eq!(
            created,
            Step {
                page: Some(id.clone()),
                changed: true,
                ..did("Created", Some("Roadmap"))
            }
        );

        let (read, _) = workspace.call("read_page", json!({"id": id}));
        assert_eq!(
            read,
            Step {
                page: Some(id.clone()),
                ..did("Read", Some("Roadmap"))
            }
        );

        // Renamed in the same call: the step has the new title.
        let (changed, _) = workspace.call(
            "update_page",
            json!({"id": id, "title": "Plan", "append": "Later."}),
        );
        assert_eq!(
            changed,
            Step {
                page: Some(id.clone()),
                changed: true,
                ..did("Changed", Some("Plan"))
            }
        );

        // Shown in the window: nothing changed. (Here nobody has the
        // workspace open, which is for the tool to say, not the step.)
        let ws = Workspace::new(workspace.dir.path());
        assert_eq!(
            step(&ws, "show_page", &json!({"id": id}), "{}", false, None),
            Step {
                page: Some(id.clone()),
                ..did("Opened", Some("Plan"))
            }
        );

        let (links, _) = workspace.call("list_backlinks", json!({"id": id}));
        assert_eq!(links.did, "Looked for links to");
        assert_eq!(links.page, Some(id));

        assert_eq!(
            workspace.call("list_pages", json!({})).0,
            did("Looked through the pages", None)
        );
        assert_eq!(
            workspace.call("search", json!({"query": "later"})).0,
            did("Searched for", Some("later"))
        );
        let (untitled, _) = workspace.call("create_page", json!({"title": ""}));
        assert_eq!(untitled.what.as_deref(), Some("Untitled"));
    }

    #[test]
    fn databases_and_their_rows() {
        let mut workspace = TestWorkspace::new();
        let (created, result) = workspace.call(
            "create_database",
            json!({"name": "Tasks", "columns": [{"name": "Done", "type": "checkbox"}]}),
        );
        let db = result["database"].as_str().unwrap().to_string();
        let page = result["page"].as_str().unwrap().to_string();
        assert_eq!(
            created,
            Step {
                page: Some(page.clone()),
                changed: true,
                ..did("Created the database", Some("Tasks"))
            }
        );

        let (added, result) = workspace.call(
            "add_rows",
            json!({"database": db, "rows": [{"Name": "Write"}, {"Name": "Review"}]}),
        );
        assert_eq!(
            added,
            Step {
                page: Some(page.clone()),
                changed: true,
                ..did("Added 2 rows to", Some("Tasks"))
            }
        );
        let (one, _) = workspace.call("add_rows", json!({"database": db, "rows": [{"Name": "Ship"}]}));
        assert_eq!(one.did, "Added a row to");

        let row = result["rows"][0].as_str().unwrap().to_string();
        let (changed, _) = workspace.call("update_row", json!({"row": row, "cells": {"Done": true}}));
        assert_eq!(
            changed,
            Step {
                page: Some(row),
                changed: true,
                ..did("Changed the row", Some("Write"))
            }
        );

        let (read, _) = workspace.call("query_database", json!({"database": db}));
        assert_eq!(
            read,
            Step {
                page: Some(page),
                ..did("Read the database", Some("Tasks"))
            }
        );
        assert_eq!(
            workspace.call("list_databases", json!({})).0,
            did("Looked through the databases", None)
        );
    }

    #[test]
    fn a_refused_call_changed_nothing() {
        let mut workspace = TestWorkspace::new();
        let (read, _) = workspace.call("read_page", json!({"id": "nosuchpage00"}));
        assert_eq!(
            read,
            Step {
                failed: true,
                ..did("Read", None)
            }
        );
        let (created, _) = workspace.call(
            "create_page",
            json!({"title": "Under nothing", "parent": "nosuchpage00"}),
        );
        assert_eq!(
            created,
            Step {
                failed: true,
                ..did("Created", Some("Under nothing"))
            }
        );
    }

    #[test]
    fn a_tool_this_build_does_not_know_never_shows_its_name() {
        let workspace = TestWorkspace::new();
        let ws = Workspace::new(workspace.dir.path());
        assert_eq!(
            step(&ws, "delete_everything", &json!({}), "", false, None),
            did("Used a tool", None)
        );
    }

    #[test]
    fn what_it_did_on_the_device() {
        let workspace = TestWorkspace::new();
        let ws = Workspace::new(workspace.dir.path());
        let long = format!("ffmpeg -i in.mov\n  {} out.mp4", "-vf scale=1280:-2 ".repeat(10));
        let ran = step(&ws, "Bash", &json!({ "command": long }), "", false, None);
        assert_eq!(ran.did, "Ran the command");
        let what = ran.what.unwrap();
        assert!(
            what.starts_with("ffmpeg -i in.mov -vf") && what.ends_with('…'),
            "{what}"
        );
        assert_eq!(what.chars().count(), STEP_WHAT + 1);
        // A file from the folder it's in: its own, its code's, or one it
        // was given.
        let device = OnDevice {
            access: device::Access::default().with_folder("/Users/ada/Videos".into()),
            home: "/work".into(),
            scripts: Some("/workspace/projects/coach/scripts".into()),
            secrets: Vec::new(),
        };
        let shown =
            |tool: &str, input: Value| step(&ws, tool, &input, "", false, Some(&device)).what.unwrap();
        assert_eq!(shown("Write", json!({ "file_path": "/work/cut.txt" })), "cut.txt");
        assert_eq!(
            shown(
                "Write",
                json!({ "file_path": "/workspace/projects/coach/scripts/cut.py" })
            ),
            "scripts/cut.py"
        );
        assert_eq!(
            shown("Read", json!({ "file_path": "/Users/ada/Videos/a/notes.md" })),
            "Videos/a/notes.md"
        );
        assert_eq!(
            shown("Read", json!({ "file_path": "/elsewhere/notes.md" })),
            "/elsewhere/notes.md"
        );
        assert_eq!(
            shown(
                "Glob",
                json!({ "pattern": "**/*.mov", "path": "/Users/ada/Videos/" })
            ),
            "Videos"
        );
        let looked = step(
            &ws,
            "Glob",
            &json!({ "pattern": "*.md" }),
            "",
            false,
            Some(&device),
        );
        assert_eq!(looked, did("Looked through its files", None));
        assert_eq!(
            step(
                &ws,
                "WebSearch",
                &json!({ "query": "ffmpeg crop" }),
                "",
                true,
                None
            ),
            Step {
                failed: true,
                ..did("Searched the web for", Some("ffmpeg crop"))
            }
        );
    }

    #[test]
    fn asking_to_look_through_files_names_the_folder_not_the_pattern() {
        let input = json!({ "pattern": "*/*", "path": "/elsewhere/email" });
        let asked = asking(
            "r1".into(),
            "Glob",
            &input,
            Some("*/*".into()),
            Path::new("/workspace"),
        );
        assert_eq!(asked.does, "Look through the files in");
        assert_eq!(asked.what.as_deref(), Some("/elsewhere/email"));
        // Its "why" only said the pattern again.
        assert_eq!(asked.why, None);
    }

    #[test]
    fn asking_to_read_offers_the_project_folder_but_never_a_workspace() {
        let dir = tempfile::tempdir().unwrap();
        let project = fs::canonicalize(dir.path()).unwrap().join("email");
        fs::create_dir_all(project.join(".git")).unwrap();
        fs::create_dir_all(project.join("rules")).unwrap();
        fs::write(project.join("rules/auto.yaml"), "").unwrap();
        let read = |path: &Path, workspace: &Path| {
            asking(
                "r1".into(),
                "Read",
                &json!({ "file_path": path }),
                None,
                workspace,
            )
            .folder
        };
        assert_eq!(
            read(&project.join("rules/auto.yaml"), Path::new("/workspace")),
            Some(project.clone())
        );
        assert_eq!(read(&project.join("rules/auto.yaml"), &project), None);
        let run = asking(
            "r2".into(),
            "Bash",
            &json!({ "command": "ls" }),
            None,
            Path::new("/workspace"),
        );
        assert_eq!(run.folder, None);
    }

    #[test]
    fn asking_says_all_of_what_it_wants() {
        let command = "rm -rf ~/Videos/old && echo done";
        assert_eq!(
            asking(
                "r1".into(),
                "Bash",
                &json!({ "command": command }),
                Some("Tidy up".into()),
                Path::new("/workspace")
            ),
            Asking {
                id: "r1".into(),
                does: "Run the command".into(),
                what: Some(command.into()),
                why: Some("Tidy up".into()),
                folder: None,
            }
        );
        assert_eq!(
            asking("r2".into(), "Odd", &json!({}), None, Path::new("/workspace")).does,
            "Use Odd"
        );
    }

    #[test]
    fn an_agent_made_and_changed() {
        let mut workspace = TestWorkspace::working_for(For::NewProject);
        let changed = |what_it_did: &str, what: Option<&str>| Step {
            changed: true,
            ..did(what_it_did, what)
        };
        let (made, _) = workspace.call(
            "create_project",
            json!({"name": "Script coach", "description": "Helps with scripts."}),
        );
        assert_eq!(made, changed("Made the project", Some("Script coach")));
        let (made, skill) = workspace.call(
            "make_skill",
            json!({"title": "Check the hook", "text": "Read it."}),
        );
        // Its own skill is a page, made, changed and opened from the chat as one.
        let id = skill["id"].as_str().map(str::to_string);
        let at_it = |step: Step| Step {
            page: id.clone(),
            ..step
        };
        assert_eq!(
            made,
            Step {
                page: id.clone(),
                ..changed("Added the skill", Some("Check the hook"))
            }
        );
        assert_eq!(
            workspace
                .call("update_page", json!({"id": skill["id"], "append": "Then cut."}))
                .0,
            at_it(changed("Changed", Some("Check the hook")))
        );
        assert_eq!(
            workspace.call("delete_page", json!({"id": skill["id"]})).0,
            changed("Moved to the Trash", Some("Check the hook"))
        );
        assert_eq!(
            workspace.call("list_trash", json!({})).0,
            did("Looked in the Trash", None)
        );
        let (_, trash) = workspace.call("list_trash", json!({}));
        let key = trash["items"][0]["key"].clone();
        assert_eq!(
            workspace.call("restore_from_trash", json!({"key": key})).0,
            at_it(changed("Restored", Some("Check the hook")))
        );
        // A built-in skill never by its name.
        assert_eq!(
            workspace.call("read_skill", json!({"id": "sawmill/scripts"})).0,
            did("Looked up how to write scripts", None)
        );
        assert_eq!(
            workspace.call("update_project", json!({"name": "Coach"})).0,
            changed("Renamed itself", None)
        );
        assert_eq!(
            workspace
                .call("update_project", json!({"description": "Coaches."}))
                .0,
            changed("Changed what it does", None)
        );
        assert_eq!(
            workspace.call("update_notes", json!({"add": "Be brief."})).0,
            changed("Added a note", None)
        );
        assert_eq!(
            workspace.call("update_notes", json!({"text": ""})).0,
            changed("Changed its notes", None)
        );

        // What it leaves in the Inbox.
        let report = json!({"name": "hook", "title": "Which hook?", "needs": "Pick one"});
        assert_eq!(
            workspace.call("report", report.clone()).0,
            changed("Put in the Inbox", Some("Which hook?"))
        );
        let later = json!({"name": "hook", "title": "Which hook, of three?", "needs": "Pick one"});
        assert_eq!(
            workspace.call("report", later).0,
            changed("Updated in the Inbox", Some("Which hook, of three?"))
        );
        assert_eq!(
            workspace
                .call("withdraw", json!({"name": "hook", "why": "Settled."}))
                .0,
            changed("Took an item out of the Inbox", None)
        );

        // Its task, which the report made: its checklist, a tick, and done.
        workspace.call("report", report);
        let plan = json!({"items": [{"title": "Pick the hook"}, {"title": "Record"}]});
        let (did, planned) = workspace.call("plan", plan);
        assert_eq!(did, changed("Changed the checklist", None));
        let pick = planned["items"][0]["id"].clone();
        assert_eq!(
            workspace.call("tick", json!({"items": [pick.clone()]})).0,
            changed("Ticked the checklist", None)
        );
        assert_eq!(
            workspace.call("tick", json!({"items": [pick], "done": false})).0,
            changed("Took a tick back", None)
        );
        assert_eq!(
            workspace.call("finish", json!({"result": "The second hook"})).0,
            changed("Marked the task as done", Some("The second hook"))
        );
    }

    #[test]
    fn pages_moved_and_databases_reshaped() {
        let mut workspace = TestWorkspace::new();
        let (_, result) = workspace.call("create_page", json!({"title": "Plan"}));
        let plan = result["id"].as_str().unwrap().to_string();
        let (_, result) = workspace.call("create_page", json!({"title": "Notes"}));
        let notes = result["id"].as_str().unwrap().to_string();
        let on_page = |done: &str, what: &str, page: &str| Step {
            page: Some(page.to_string()),
            changed: true,
            ..did(done, Some(what))
        };
        assert_eq!(
            workspace
                .call("move_page", json!({"id": notes, "parent": plan}))
                .0,
            on_page("Moved", "Notes", &notes)
        );
        let old = workspace.call("create_page", json!({"title": "Old"})).1["id"].clone();
        assert_eq!(
            workspace.call("delete_page", json!({"id": old})).0,
            Step {
                changed: true,
                ..did("Moved to the Trash", Some("Old"))
            }
        );
        let (_, trash) = workspace.call("list_trash", json!({}));
        let key = trash["items"][0]["key"].clone();
        assert_eq!(
            workspace.call("restore_from_trash", json!({"key": key})).0,
            on_page("Restored", "Old", old.as_str().unwrap())
        );

        let (_, result) = workspace.call(
            "create_database",
            json!({"name": "Tasks", "columns": [{"name": "Status", "type": "select"}]}),
        );
        let db = result["database"].as_str().unwrap().to_string();
        let page = result["page"].as_str().unwrap().to_string();
        assert_eq!(
            workspace
                .call(
                    "add_column",
                    json!({"database": db, "name": "Due", "type": "date"})
                )
                .0,
            on_page("Added a column to", "Tasks", &page)
        );
        assert_eq!(
            workspace
                .call("set_view", json!({"page": page, "type": "board"}))
                .0,
            on_page("Set up a view of", "Tasks", &page)
        );
        assert_eq!(
            workspace
                .call("rename_database", json!({"database": db, "name": "Work"}))
                .0,
            on_page("Renamed the database to", "Work", &page)
        );
        assert_eq!(
            workspace.call("update_workspace", json!({"name": "Studio"})).0,
            Step {
                changed: true,
                ..did("Renamed the workspace to", Some("Studio"))
            }
        );
    }

    #[test]
    fn an_old_chat_still_shows_its_update_space_step() {
        let workspace = TestWorkspace::new();
        let ws = Workspace::new(workspace.dir.path());
        let input = json!({"name": "Studio"});
        assert_eq!(
            step(&ws, "update_space", &input, "{}", false, None),
            Step {
                changed: true,
                ..did("Renamed the workspace to", Some("Studio"))
            }
        );
    }
}
