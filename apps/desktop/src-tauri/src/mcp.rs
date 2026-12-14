//! The app as an MCP server, so an AI agent (Claude Code, for now) can read
//! and change a workspace through tools rather than by editing its files:
//!
//! ```text
//! sawmill mcp [workspace folder] [--agent <agent id>|new] [--task <task id> --step <step id>]
//! ```
//!
//! Without a folder it serves the first workspace in the app's list. Started
//! for an agent, it also has the tools for that agent to change itself, or
//! with `new` to make one (`tools/itself.rs`). It
//! speaks the Model Context Protocol over stdin and stdout (one JSON-RPC
//! message per line), so nothing else may print to stdout here.
//!
//! It runs beside the app, as a process of its own on the same folder:
//! every change takes the sync lock, is committed in the agent's name
//! (`docsync::SyncEngine::edit`) and shows up in the window through the
//! file watcher, like an edit from another device. It never syncs; the app
//! does. The tools are in `tools.rs`. One of them reaches the app itself:
//! showing a page in its window, which goes by a note the app picks up
//! (`show.rs`).

mod tools;

use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use docsync::{Person, SyncEngine, SystemClock, Workspace, layout};
use serde_json::{Value, json};

use crate::commands::text;
use crate::tasks::OnTask;
use crate::workspaces::{AppSettings, folder_label};
use crate::{git, person, session};
pub use tools::{For, NEW_AGENT};

/// The protocol versions this speaks, newest first. For a server with only
/// tools they're all the same.
const PROTOCOL_VERSIONS: &[&str] = &["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

/// Who the changes are by until the client says what it's called.
const UNNAMED_AGENT: &str = "AI";

/// What `sawmill mcp` was started with.
#[derive(Debug, PartialEq)]
pub struct Requested {
    workspace: Option<PathBuf>,
    who: For,
    /// The task and step the conversation works on (`--task <id> --step <id>`).
    task: Option<OnTask>,
}

/// Whether the program was started as `sawmill mcp [workspace] [--agent
/// <id>]`, and with what.
pub fn requested() -> Option<Requested> {
    parse(
        std::env::args_os()
            .skip(1)
            .map(|arg| arg.to_string_lossy().into_owned()),
    )
}

fn parse(mut args: impl Iterator<Item = String>) -> Option<Requested> {
    if args.next()? != "mcp" {
        return None;
    }
    let (mut workspace, mut agent, mut task, mut step) = (None, None, None, None);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--agent" => agent = args.next(),
            "--task" => task = args.next(),
            "--step" => step = args.next(),
            _ => workspace = Some(PathBuf::from(arg)),
        }
    }
    Some(Requested {
        workspace,
        who: For::from_arg(agent.as_deref()),
        task: task.zip(step).map(|(task, step)| OnTask { task, step }),
    })
}

/// Serve until stdin closes. `identifier` is the app's, which names its
/// settings folder.
pub fn run(identifier: &str, requested: Requested) -> Result<(), String> {
    // The same device as the app is, so its commits are made on this one.
    let config_dir = dirs::config_dir().map(|dir| dir.join(identifier));
    let settings = config_dir
        .as_ref()
        .map(|dir| AppSettings::load(&dir.join("settings.json")))
        .unwrap_or_default();
    if let Some(dir) = &config_dir {
        session::init_install_id(dir);
    }
    session::set_device_name(settings.device_name.as_deref());
    let root = requested
        .workspace
        .or_else(|| settings.workspaces.first().map(|w| w.path.clone()))
        .ok_or("Which workspace? Give its folder (sawmill mcp <folder>), or open one in the app first.")?;
    let mut server = Server::open(&root, requested.who)?;
    server.work_on(requested.task);
    server
        .serve(std::io::stdin().lock(), std::io::stdout().lock())
        .map_err(text)
}

pub struct Server {
    tools: tools::Tools,
}

impl Server {
    /// A server for the workspace in `root`, which must exist already,
    /// working for `who`.
    pub fn open(root: &Path, who: For) -> Result<Self, String> {
        if !root.join(".git").exists() || !root.join(layout::WORKSPACE_FILE).is_file() {
            return Err(format!("{} isn't a workspace.", root.display()));
        }
        // The id names a folder: only one of the workspace's own will do.
        if let For::Agent(id) = &who
            && !Workspace::new(root)
                .list_agents()
                .unwrap_or_default()
                .contains(id)
        {
            return Err(format!("The workspace has no agent “{id}”."));
        }
        let git = Arc::new(git::local_git());
        let engine =
            SyncEngine::open(git, root, session::sync_config(), Arc::new(SystemClock)).map_err(text)?;
        engine.set_person(Some(Person::agent(UNNAMED_AGENT)));
        Ok(Self {
            tools: tools::Tools::new(engine, who),
        })
    }

    /// Work on `task`: reports go to it, and `finish` finishes its step.
    pub fn work_on(&mut self, task: Option<OnTask>) {
        self.tools.work_on(task);
    }

    /// Answer the messages on `input`, one per line, until it ends.
    pub fn serve(&mut self, input: impl BufRead, mut output: impl Write) -> std::io::Result<()> {
        for line in input.lines() {
            let line = line?;
            if line.trim().is_empty() {
                continue;
            }
            if let Some(reply) = self.handle(&line) {
                writeln!(output, "{reply}")?;
                output.flush()?;
            }
        }
        Ok(())
    }

    /// The reply to one message, if it gets one: a notification doesn't.
    pub fn handle(&mut self, line: &str) -> Option<Value> {
        let message: Value = match serde_json::from_str(line) {
            Ok(message) => message,
            Err(e) => return Some(failure(Value::Null, -32700, format!("That isn't JSON: {e}"))),
        };
        // Without a method it's a reply, and this server asks nothing.
        let method = message["method"].as_str()?;
        let id = message.get("id").filter(|id| !id.is_null())?.clone();
        let result = match method {
            "initialize" => Ok(self.initialize(&message["params"])),
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tools::definitions(self.tools.who()) })),
            "tools/call" => self.call(&message["params"]),
            _ => Err((-32601, format!("There's no method “{method}”."))),
        };
        Some(match result {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err((code, message)) => failure(id, code, message),
        })
    }

    /// The client says who it is: its changes are by that name from now on.
    fn initialize(&mut self, params: &Value) -> Value {
        let client = &params["clientInfo"];
        let name = client["title"]
            .as_str()
            .or_else(|| client["name"].as_str())
            .map(person::clean_name)
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| UNNAMED_AGENT.to_string());
        let engine = self.tools.engine();
        engine.set_person(Some(Person::agent(&name)));
        let wanted = params["protocolVersion"].as_str().unwrap_or_default();
        let version = PROTOCOL_VERSIONS
            .iter()
            .find(|version| **version == wanted)
            .unwrap_or(&PROTOCOL_VERSIONS[0]);
        let root = engine.root();
        let workspace = Workspace::new(root).name().unwrap_or_else(|| folder_label(root));
        json!({
            "protocolVersion": version,
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "sawmill", "title": "Sawmill", "version": env!("CARGO_PKG_VERSION") },
            "instructions": instructions(&workspace),
        })
    }

    /// A tool's failure is a result the agent reads and acts on; only a
    /// tool that doesn't exist is an error of the protocol.
    fn call(&mut self, params: &Value) -> Result<Value, (i64, String)> {
        let name = params["name"].as_str().unwrap_or_default();
        let none = json!({});
        let arguments = params.get("arguments").filter(|a| a.is_object()).unwrap_or(&none);
        let (blocks, failed) = match self.tools.call(name, arguments) {
            None => return Err((-32602, format!("There's no tool “{name}”."))),
            Some(Ok(blocks)) => (blocks, false),
            Some(Err(message)) => (vec![message], true),
        };
        let content: Vec<Value> = blocks
            .into_iter()
            .map(|text| json!({ "type": "text", "text": text }))
            .collect();
        Ok(json!({ "content": content, "isError": failed }))
    }
}

fn failure(id: Value, code: i64, message: String) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

/// What an agent needs to know before its first tool call. Sent with every
/// session, so only what it would otherwise get wrong: the full rules for a
/// page's text are in docs/markdown.md.
fn instructions(workspace: &str) -> String {
    format!(
        "This is the Sawmill workspace “{workspace}”. {}",
        crate::ai::skills::SAWMILL.instructions()
    )
}

#[cfg(test)]
mod tests;
