//! Claude, through the user's own Claude Code: the `claude` program on this
//! device, with their sign-in and their plan. The app starts it for each
//! question and reads its answer from stdout as JSON lines, the way the
//! Agent SDK does, so no Node runtime is needed.
//!
//! Claude reaches the workspace only through the app's own MCP server
//! (`mcp.rs`). Its built-in tools (files, shell, web) are off, but for a
//! chat, with what was allowed on this device ([`OnDevice`]): what it
//! does with those may need the person's yes, which Claude Code asks for
//! on stdout and the app answers on stdin, as the Agent SDK does. The user's
//! own Claude Code settings, plugins and MCP servers are off too, so an
//! answer here doesn't depend on how they set Claude Code up for coding.
//! Checked against Claude Code 2.1.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Deserialize;
use serde_json::{Value, json};

use super::device::{Allow, OnDevice};
use super::models::{Choosable, Offer};
use super::process::{self, Finished, Reply};
use super::{About, Answer, Conversation, Event, Provider, Request, Status, Stop, Use};

pub struct ClaudeCode {
    /// The program to use, instead of looking for it (tests).
    program: Option<PathBuf>,
}

pub static CLAUDE: ClaudeCode = ClaudeCode { program: None };

const NAME: &str = if cfg!(windows) { "claude.exe" } else { "claude" };

/// What the app's MCP server is called in a session, and so the start of
/// its tools' names: `mcp__sawmill__list_pages`.
const SERVER: &str = "sawmill";

const NOT_FOUND: &str = "Claude Code isn't on this device any more.";
const SIGNED_OUT: &str = "Claude Code isn't signed in any more. Sign in again in Settings › AI.";

const fn one(id: &'static str, name: &'static str) -> Choosable {
    Choosable {
        id,
        name,
        fast: false,
    }
}

/// A model with fast mode, which is paid from usage credits, not from what
/// a plan includes.
const fn fast(id: &'static str, name: &'static str) -> Choosable {
    Choosable { id, name, fast: true }
}

const FABLE: &str = "claude-fable-5-2";
const OPUS: &str = "claude-opus-5-6";
const SONNET: &str = "claude-sonnet-5-6";
const HAIKU: &str = "claude-haiku-5-5";

/// By their full names, as Claude Code takes them: an alias ("opus") would
/// move on to a newer model than the name shown. The 5.5 models stay: Opus
/// 5.6 has no fast mode on a plan, and an Enterprise plan has the 5.6 ones
/// off until an admin turns them on.
const MODELS: [Choosable; 6] = [
    fast(FABLE, "Fable 5.2"),
    one(OPUS, "Opus 5.6"),
    fast("claude-opus-5-5", "Opus 5.5"),
    one(SONNET, "Sonnet 5.6"),
    one("claude-sonnet-5-5", "Sonnet 5.5"),
    one(HAIKU, "Haiku 5.5"),
];

/// How hard it thinks before it answers (`--effort`). Every model in
/// [`MODELS`] takes each.
const EFFORTS: [Choosable; 5] = [
    one("low", "Low"),
    one("medium", "Medium"),
    one("high", "High"),
    one("xhigh", "Extra high"),
    one("max", "Max"),
];

/// Where Claude Code may be. An app started from the Finder or the Start
/// menu doesn't get the shell's `PATH`, so the usual places are listed too:
/// Anthropic's installer, older installs, Homebrew and npm's defaults.
fn places() -> Vec<PathBuf> {
    let mut places = vec![PathBuf::from(NAME)];
    if let Some(home) = dirs::home_dir() {
        places.push(home.join(".local").join("bin").join(NAME));
        places.push(home.join(".claude").join("local").join(NAME));
    }
    if cfg!(target_os = "macos") {
        places.extend(["/opt/homebrew/bin/claude", "/usr/local/bin/claude"].map(PathBuf::from));
    } else if !cfg!(windows) {
        places.extend(["/usr/local/bin/claude", "/usr/bin/claude"].map(PathBuf::from));
    }
    places
}

/// Set by a Claude Code session for the programs it starts. In development
/// the app is often started from one, and a Claude Code started by the app
/// must not take itself for a part of that session.
const SESSION_VARIABLES: &[&str] = &[
    "CLAUDECODE",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_CHILD_NOTES_DIR",
    "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_MESSAGING_SOCKET",
    "CLAUDE_CODE_MESSAGING_TOKEN",
    "CLAUDE_CODE_EXECPATH",
    "CLAUDE_CODE_TASK_LIST_ID",
    "CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS",
    "CLAUDE_CODE_STARTUP_FAILURE_RESULTS",
    "CLAUDE_AGENT_SDK_VERSION",
    "CLAUDE_PID",
    "CLAUDE_EFFORT",
];

fn command(program: &Path) -> Command {
    let mut command = Command::new(program);
    for name in SESSION_VARIABLES {
        command.env_remove(name);
    }
    command
}

struct Found {
    program: PathBuf,
    version: String,
}

impl Found {
    /// Whether it's version `wanted` or newer. One that can't be read isn't.
    fn at_least(&self, wanted: [u32; 3]) -> bool {
        let parts: Result<Vec<u32>, _> = self.version.split('.').map(str::parse).collect();
        parts.is_ok_and(|parts| parts.as_slice() >= wanted.as_slice())
    }
}

/// The first version that takes `--system-prompt-snapshot`.
const TAKES_SNAPSHOT: [u32; 3] = [2, 1, 257];

/// What `claude auth status --json` says, as far as the app shows it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Auth {
    logged_in: bool,
    email: Option<String>,
    /// "pro", "max", "team", ...; none for an API key.
    subscription_type: Option<String>,
}

fn status_from(version: String, auth_status: &str) -> Status {
    match serde_json::from_str::<Auth>(auth_status) {
        Ok(auth) if auth.logged_in => Status::Ready {
            version,
            account: auth.email.filter(|email| !email.is_empty()),
            plan: auth
                .subscription_type
                .as_deref()
                .and_then(capitalized)
                .map(|plan| format!("Claude {plan}")),
        },
        Ok(_) => Status::SignedOut { version },
        Err(_) => Status::Broken {
            problem: format!(
                "Claude Code {version} doesn't say whether it's signed in. Update Claude Code, then check again."
            ),
        },
    }
}

fn capitalized(word: &str) -> Option<String> {
    let mut letters = word.chars();
    let first = letters.next()?;
    Some(first.to_uppercase().chain(letters).collect())
}

impl ClaudeCode {
    fn find(&self) -> Option<Found> {
        let places = match &self.program {
            Some(program) => vec![program.clone()],
            None => places(),
        };
        places.into_iter().find_map(|program| {
            // "2.1.332 (Claude Code)"
            let output = command(&program).arg("--version").output().ok()?;
            let text = String::from_utf8_lossy(&output.stdout);
            (output.status.success() && text.contains("Claude Code")).then(|| Found {
                version: text.split_whitespace().next().unwrap_or_default().to_string(),
                program,
            })
        })
    }
}

impl Provider for ClaudeCode {
    fn about(&self) -> About {
        About {
            id: "claude",
            name: "Claude",
            description: "Anthropic's Claude, through Claude Code on this device, with your own Claude account.",
            uses: &[Use::Text],
            get_url: "https://claude.com/claude-code",
        }
    }

    fn status(&self) -> Status {
        let Some(found) = self.find() else {
            return Status::Missing;
        };
        // Signed out, it says so and fails: the answer is in what it prints.
        match command(&found.program)
            .args(["auth", "status", "--json"])
            .output()
        {
            Ok(output) => status_from(found.version, &String::from_utf8_lossy(&output.stdout)),
            Err(e) => Status::Broken {
                problem: format!("Couldn't start Claude Code: {e}"),
            },
        }
    }

    /// Claude Code opens the browser on its sign-in page and waits there
    /// for it to come back.
    fn sign_in(&self, stop: &Stop) -> Result<(), String> {
        let found = self.find().ok_or(NOT_FOUND)?;
        let mut command = command(&found.program);
        command.args(["auth", "login"]);
        let finished = process::run(command, None, stop, |_, _| {})?;
        if finished.success || stop.asked() {
            return Ok(());
        }
        Err(match last_line(&finished.stderr) {
            Some(reason) => format!("Signing in to Claude didn't work: {reason}"),
            None => "Signing in to Claude didn't work. Try again.".to_string(),
        })
    }

    fn steering(&self, text: &str) -> Option<String> {
        Some(user_message(text))
    }

    fn models(&self) -> Offer {
        Offer {
            models: &MODELS,
            efforts: &EFFORTS,
            chat: (OPUS, "medium"),
            writing: (SONNET, "medium"),
            small: (HAIKU, "low"),
            favorites: &[FABLE, OPUS],
        }
    }

    fn ask(&self, request: &Request, stop: &Stop, on_event: &mut dyn FnMut(Event)) -> Result<Answer, String> {
        let found = self.find().ok_or(NOT_FOUND)?;
        let mut run = self.run(&found, request, &request.conversation, stop, on_event)?;
        // A conversation Claude Code no longer has (its own files were
        // cleared, say) starts again, rather than failing every question
        // from now on.
        if run.stream.lost && !stop.asked() {
            run = self.run(&found, request, &Conversation::New, stop, on_event)?;
        }
        if stop.asked() {
            return Err("Stopped.".to_string());
        }
        run.stream.finish(&run.finished)
    }
}

struct Run {
    finished: Finished,
    stream: Stream,
}

impl ClaudeCode {
    /// Start Claude Code for one question and read what it prints.
    fn run(
        &self,
        found: &Found,
        request: &Request,
        conversation: &Conversation,
        stop: &Stop,
        on_event: &mut dyn FnMut(Event),
    ) -> Result<Run, String> {
        let mut command = command(&found.program);
        command.args([
            // The question comes on stdin and the answer leaves on stdout,
            // both as JSON lines, with the text in pieces as it's written.
            "--print",
            "--input-format",
            "stream-json",
            "--output-format",
            "stream-json",
            "--verbose",
            "--include-partial-messages",
            // Each message from the person back, once it's taken in, so the
            // window can show that what was said meanwhile was read.
            "--replay-user-messages",
            // No servers but the ones given here.
            "--strict-mcp-config",
            // Nothing of the user's own Claude Code setup.
            "--setting-sources",
            "",
            "--disable-slash-commands",
            "--system-prompt",
            &request.instructions,
        ]);
        // The instructions as they are now: without this a conversation
        // keeps those it began with, whatever changed in the agent since.
        if found.at_least(TAKES_SNAPSHOT) {
            command.args(["--system-prompt-snapshot", "off"]);
        }
        if let Some(model) = &request.model.model {
            command.args(["--model", model]);
        }
        if let Some(effort) = &request.model.effort {
            command.args(["--effort", effort]);
        }
        // Fast mode is a setting of Claude Code's, not an option.
        if request.model.fast {
            command.args(["--settings", r#"{"fastMode":true}"#]);
        }
        // What it may do without asking, as Claude Code's permission rules.
        let mut allowed = Vec::new();
        match &request.device {
            Some(device) => allowed = on_device(&mut command, device)?,
            // None of its own tools, and nothing that would ask.
            None => {
                command
                    .current_dir(&request.workspace)
                    .args(["--tools", "", "--permission-mode", "dontAsk"]);
            }
        }
        // The workspace's tools, and those without asking.
        if request.tools {
            let server = std::env::current_exe().map_err(|e| e.to_string())?;
            let mut args = vec![json!("mcp"), json!(request.workspace)];
            if let Some(agent) = &request.agent {
                args.extend([json!("--agent"), json!(agent)]);
            }
            if let Some(on) = &request.task {
                args.extend([json!("--task"), json!(on.task), json!("--step"), json!(on.step)]);
            }
            let servers = json!({ "mcpServers": { SERVER: { "command": server, "args": args } } });
            command.args(["--mcp-config", &servers.to_string()]);
            allowed.push(format!("mcp__{SERVER}"));
        }
        // One rule an argument: a folder's name may hold a space.
        if !allowed.is_empty() {
            command.arg("--allowedTools").args(&allowed);
        }
        // Claude Code keeps a conversation itself, as a session.
        match conversation {
            Conversation::Once => command.arg("--no-session-persistence"),
            Conversation::New => &mut command,
            Conversation::Continue(session) => command.args(["--resume", session]),
        };
        let mut record = request.record.as_deref().and_then(open_record);
        let mut stream = Stream {
            fast: request.model.fast,
            ..Stream::default()
        };
        let question = user_message(&request.prompt);
        let finished = process::run(command, Some(&question), stop, |line, input| {
            if let Some(record) = &mut record {
                let _ = writeln!(record, "{line}");
            }
            match stream.line(line, on_event) {
                Some(Said::Asks { id, request }) => input.send(&reply(&id, &request, stop, on_event)),
                // It waits for another question until there's none.
                Some(Said::Done) => input.close(),
                None => {}
            }
        })?;
        stream.lost |= finished.stderr.contains(LOST);
        Ok(Run { finished, stream })
    }
}

/// Claude Code's own tools for files, which a chat always has: where it
/// may change files without asking is its own folder and the folders
/// allowed always.
const FILE_TOOLS: [&str; 5] = ["Read", "Write", "Edit", "Glob", "Grep"];
const COMMAND_TOOLS: [&str; 1] = ["Bash"];
const WEB_TOOLS: [&str; 2] = ["WebFetch", "WebSearch"];

/// What may be used on this device: it works in its own folder, with the
/// folders it was given, and reads in those without asking. What it may
/// do without asking besides comes back as permission rules; for the rest
/// Claude Code asks, and that comes to the app ([`reply`]).
fn on_device(command: &mut Command, device: &OnDevice) -> Result<Vec<String>, String> {
    std::fs::create_dir_all(&device.home).map_err(|e| format!("Couldn't make the AI's own folder: {e}"))?;
    // The rules match where a file really is.
    let home = std::fs::canonicalize(&device.home).map_err(|e| e.to_string())?;
    let access = &device.access;
    let mut tools = FILE_TOOLS.to_vec();
    let mut allowed = vec![changing_files_in(&home)];
    // An agent's code, in the workspace: it syncs like any file there.
    if let Some(scripts) = &device.scripts {
        std::fs::create_dir_all(scripts)
            .map_err(|e| format!("Couldn't make the project's scripts folder: {e}"))?;
        let scripts = std::fs::canonicalize(scripts).map_err(|e| e.to_string())?;
        command.arg(format!("--add-dir={}", scripts.display()));
        allowed.push(changing_files_in(&scripts));
    }
    for (allow, kind) in [
        (access.commands, &COMMAND_TOOLS[..]),
        (access.web, &WEB_TOOLS[..]),
    ] {
        if allow != Allow::Off {
            tools.extend(kind);
        }
        if allow == Allow::Always {
            allowed.extend(kind.iter().map(|tool| tool.to_string()));
        }
    }
    command.current_dir(&home).args([
        "--tools",
        &tools.join(","),
        "--permission-mode",
        "default",
        "--permission-prompt-tool",
        "stdio",
    ]);
    // What its scripts read their credentials from.
    if access.commands != Allow::Off {
        for (env, secret) in &device.secrets {
            command.env(env, secret.expose());
        }
    }
    for folder in &access.folders {
        command.arg(format!("--add-dir={}", folder.path.display()));
        if folder.always {
            allowed.push(changing_files_in(&folder.path));
        }
    }
    Ok(allowed)
}

/// The rule that lets Claude Code change files in `folder` without asking:
/// `//` starts an absolute path in its rules.
fn changing_files_in(folder: &Path) -> String {
    let path = folder.display().to_string().replace('\\', "/");
    format!("Edit(//{}/**)", path.trim_start_matches('/'))
}

/// The answer to Claude Code's request `id`: for its permission to use a
/// tool, the person's (no, when it's stopped meanwhile). Nothing else is
/// asked of the app.
fn reply(id: &str, request: &Value, stop: &Stop, on_event: &mut dyn FnMut(Event)) -> String {
    if request["subtype"] != "can_use_tool" {
        return response(
            json!({ "subtype": "error", "request_id": id, "error": "The app doesn't answer this." }),
        );
    }
    on_event(Event::Permission {
        id: id.to_string(),
        tool: request["tool_name"].as_str().unwrap_or_default().to_string(),
        input: request["input"].clone(),
        description: request["description"].as_str().map(str::to_string),
    });
    let updates = match stop.wait_for(id) {
        Some(Reply::Yes) => reading_in(&request["permission_suggestions"]),
        // The folder, for the rest of this conversation; from the next
        // one on it's among the folders given.
        Some(Reply::Folder(folder)) => vec![json!({
            "type": "addDirectories",
            "directories": [folder],
            "destination": "session",
        })],
        Some(Reply::No) | None => {
            let denied = json!({ "behavior": "deny", "message": "The person didn't allow it." });
            return response(json!({ "subtype": "success", "request_id": id, "response": denied }));
        }
    };
    let mut allowed = json!({ "behavior": "allow", "updatedInput": request["input"] });
    if !updates.is_empty() {
        allowed["updatedPermissions"] = Value::Array(updates);
    }
    response(json!({ "subtype": "success", "request_id": id, "response": allowed }))
}

fn response(response: Value) -> String {
    format!(
        "{}\n",
        json!({ "type": "control_response", "response": response })
    )
}

/// Of what Claude Code suggests allowing with a yes, the rules for reading
/// (such as "Read(//Users/ada/notes/**)"), for this conversation only: a
/// yes to reading one file there covers the others. Commands and the web
/// set to "Ask first" ask each time, and nothing is kept in a settings
/// file.
fn reading_in(suggestions: &Value) -> Vec<Value> {
    let suggestions = suggestions.as_array().into_iter().flatten();
    suggestions
        .filter(|update| update["type"] == "addRules" && update["behavior"] == "allow")
        .filter_map(|update| {
            let rules = update["rules"].as_array()?;
            if rules.is_empty() || rules.iter().any(|rule| rule["toolName"] != "Read") {
                return None;
            }
            Some(json!({
                "type": "addRules",
                "rules": rules,
                "behavior": "allow",
                "destination": "session",
            }))
        })
        .collect()
}

/// A message from the person, as a line on Claude Code's stdin. One sent
/// while it answers is read at its next step.
fn user_message(text: &str) -> String {
    let message = json!({ "type": "user", "message": { "role": "user", "content": text } });
    format!("{message}\n")
}

/// The text of a message from the person: a string, or blocks of text.
fn user_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        blocks => blocks
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|block| block["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n"),
    }
}

/// What Claude Code says of a session it's asked to resume and doesn't have.
const LOST: &str = "No conversation found";

/// The file a run is kept in. Not being able to keep it stops nothing.
fn open_record(path: &Path) -> Option<File> {
    std::fs::create_dir_all(path.parent()?).ok()?;
    OpenOptions::new().create(true).append(true).open(path).ok()
}

fn last_line(text: &str) -> Option<&str> {
    text.lines().map(str::trim).rfind(|line| !line.is_empty())
}

/// A line that needs something done about it besides reading it.
enum Said {
    /// It asks the app something (`request`), and waits for the reply.
    Asks { id: String, request: Value },
    /// The answer is complete.
    Done,
}

/// Claude Code's output for one question, read line by line.
#[derive(Default)]
struct Stream {
    /// Some of the answer went out already.
    wrote: bool,
    signed_out: bool,
    /// The conversation to continue wasn't there.
    lost: bool,
    /// The question came back already ([`Event::Heard`] is for the rest).
    replayed: bool,
    /// The last line: the whole answer, or why there is none.
    result: Option<Result<String, String>>,
    /// Fast mode was asked for.
    fast: bool,
}

impl Stream {
    fn line(&mut self, line: &str, on_event: &mut dyn FnMut(Event)) -> Option<Said> {
        // Anything that isn't a message (a warning, say) is skipped.
        let Ok(message) = serde_json::from_str::<Value>(line) else {
            self.lost |= line.contains(LOST);
            return None;
        };
        let blocks = || message["message"]["content"].as_array().into_iter().flatten();
        match message["type"].as_str() {
            Some("system") if message["subtype"] == "init" => {
                if let Some(session) = message["session_id"].as_str() {
                    on_event(Event::Conversation {
                        id: session.to_string(),
                    });
                }
            }
            Some("stream_event") => self.piece(&message["event"], on_event),
            Some("assistant") if message["error"] == "authentication_failed" => self.signed_out = true,
            // A whole message: the tool calls in it are complete now.
            Some("assistant") => {
                for block in blocks().filter(|block| block["type"] == "tool_use") {
                    let name = block["name"].as_str().unwrap_or_default();
                    let name = name.strip_prefix(&format!("mcp__{SERVER}__")).unwrap_or(name);
                    on_event(Event::Tool {
                        id: block["id"].as_str().unwrap_or_default().to_string(),
                        name: name.to_string(),
                        input: block["input"].clone(),
                    });
                }
            }
            // The person's messages, as it takes them in: the question
            // first, then each one sent meanwhile, at the step it reads it.
            Some("user") if message["isReplay"] == true => {
                if self.replayed {
                    on_event(Event::Heard {
                        text: user_text(&message["message"]["content"]),
                    });
                }
                self.replayed = true;
            }
            // What the tools answered.
            Some("user") => {
                for block in blocks().filter(|block| block["type"] == "tool_result") {
                    on_event(Event::ToolDone {
                        id: block["tool_use_id"].as_str().unwrap_or_default().to_string(),
                        failed: block["is_error"] == true,
                        result: result_text(&block["content"]),
                    });
                }
            }
            Some("control_request") => {
                return Some(Said::Asks {
                    id: message["request_id"].as_str().unwrap_or_default().to_string(),
                    request: message["request"].clone(),
                });
            }
            Some("result") => {
                if self.fast && message["fast_mode_state"] == "off" {
                    on_event(Event::Notice {
                        text: fast_mode_off(message["fast_mode_disabled_reason"].as_str()),
                    });
                }
                let text = message["result"].as_str().unwrap_or_default().to_string();
                self.result = Some(if message["is_error"] == true {
                    Err(text)
                } else {
                    Ok(text)
                });
                return Some(Said::Done);
            }
            _ => {}
        }
        None
    }

    /// A piece of a message while Claude writes it.
    fn piece(&mut self, event: &Value, on_event: &mut dyn FnMut(Event)) {
        match event["type"].as_str() {
            // What it says before using a tool and what it says after are
            // messages of their own: keep them apart as paragraphs.
            Some("message_start") if self.wrote => on_event(Event::Text { text: "\n\n".into() }),
            Some("content_block_delta") if event["delta"]["type"] == "text_delta" => {
                if let Some(text) = event["delta"]["text"].as_str().filter(|text| !text.is_empty()) {
                    self.wrote = true;
                    on_event(Event::Text {
                        text: text.to_string(),
                    });
                }
            }
            _ => {}
        }
    }

    fn finish(self, finished: &Finished) -> Result<Answer, String> {
        if self.signed_out {
            return Err(SIGNED_OUT.to_string());
        }
        match self.result {
            Some(Ok(text)) => Ok(Answer { text }),
            Some(Err(problem)) if !problem.is_empty() => Err(problem),
            _ => Err(match last_line(&finished.stderr) {
                Some(reason) => format!("Claude Code stopped without an answer: {reason}"),
                None => "Claude Code stopped without an answer.".to_string(),
            }),
        }
    }
}

/// Why Claude Code answered at its usual speed though fast mode was asked
/// for.
fn fast_mode_off(reason: Option<&str>) -> String {
    let why = match reason {
        Some("extra_usage_disabled") => {
            ": it's paid from usage credits, which are off for this Claude account. Turn them on in Claude's settings under Usage."
        }
        _ => ".",
    };
    format!("Answered at the usual speed. Claude Code didn't use fast mode{why}")
}

/// A tool's result as text: it's given as text, or as blocks of it.
fn result_text(content: &Value) -> String {
    match content {
        Value::String(text) => text.clone(),
        Value::Array(blocks) => blocks
            .iter()
            .filter_map(|block| block["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n"),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests;
