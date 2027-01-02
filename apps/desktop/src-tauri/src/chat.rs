//! Chats with the AI about the open workspace: ask about what's in it, or
//! have pages, databases and rows made or changed.
//!
//! Each chat is a file on this device, `.docsync/chats/<id>.json`, which
//! never syncs: the questions, the answers and what the AI did for each
//! (`steps.rs`). The window shows one at a time and lists the earlier ones.
//! A chat is with Sawyer or with one of the workspace's agents
//! (`projects.rs`), and several can be answering at once. A chat with an
//! agent can also change its project, and one that starts as "New project"
//! makes a project and is with its agent from then on.
//! The provider keeps each conversation itself, so a question continues
//! its chat's, also after a restart. What the AI changes goes straight into
//! the pages, through the app's MCP server, like an edit from another
//! device.
//!
//! Everything a provider printed for a question is kept beside them, in
//! `.docsync/ai-runs/`, the last few only: for whoever looks into an answer
//! that went wrong. Like the chats, it holds page text and stays here.

pub mod done;
pub mod join;
pub mod name;
mod steps;
pub mod trash;

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use docsync::Workspace;
use docsync::layout::DEVICE_DIR;
use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::{AppHandle, State};

use crate::ai::device::{self, OnDevice};
use crate::ai::models::{self, Asked, Choice};
use crate::ai::{self, AiState, Conversation, Ended, Event, Provider, Reply, Request, Stop, Use};
use crate::commands::{self, AppState, CmdResult, text};
use crate::inbox;
use crate::mcp::NEW_PROJECT;
use crate::projects;
use crate::tasks;
use crate::tree;
use crate::util::now_ms;

pub use steps::{Asking, Step};

const CHATS_DIR: &str = "chats";
const RUNS_DIR: &str = "ai-runs";
/// How many questions' output is kept.
const RUNS_KEPT: usize = 20;

/// A chat as it's kept. Its id, which is also its file's name, is when it
/// started.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Chat {
    /// The agent it's with, by id; Sawyer without one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    agent: Option<String>,
    /// The provider it's with, and what that calls the conversation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    provider: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    conversation: Option<String>,
    /// The model and effort it was last asked with (`ai::models`), and
    /// whether fast; without them, the chats' in Settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    effort: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    fast: Option<bool>,
    /// A short name the AI gave it (`name.rs`); without one, its first
    /// question names it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    title: Option<String>,
    /// The task it works on (`tasks.rs`), by id, if any.
    #[serde(
        default,
        deserialize_with = "task_id",
        skip_serializing_if = "Option::is_none"
    )]
    task: Option<String>,
    /// The Inbox item of its agent it was started about, by id, if any:
    /// "Chat" on that item opens it again.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    item: Option<String>,
    /// The Inbox items its agent reported in it, by id: answers to them
    /// carry on here.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    reported: Vec<String>,
    /// When it was said to be done, in milliseconds since the Unix epoch:
    /// by the person, or by its agent with `finish` (`done.rs`). Asked in
    /// again, it isn't any more. A task's conversation has none: the task
    /// says when that is done.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    done: Option<u64>,
    #[serde(default)]
    turns: Vec<Turn>,
}

/// A question and what came of it.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Turn {
    pub question: String,
    /// Milliseconds since the Unix epoch.
    pub asked: u64,
    /// When the answer ended, in the same: done, stopped or failed. None in
    /// chats kept before it was.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answered: Option<u64>,
    /// As Markdown; as far as it got, when it was stopped or failed.
    #[serde(default)]
    pub answer: String,
    #[serde(default)]
    pub steps: Vec<Step>,
    /// What the person said while it answered, to steer it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub said: Vec<Said>,
    /// Why there's no whole answer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub problem: Option<String>,
    /// The person stopped it.
    #[serde(default)]
    pub stopped: bool,
    /// Something to know about how it answered ([`Event::Notice`]).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notice: Option<String>,
}

/// Something the person said while the answer was written.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Said {
    pub text: String,
    /// How much of the answer was written by then, in UTF-16 code units,
    /// as the window counts.
    pub after: usize,
    /// It took it in; until then it waits for its next step.
    #[serde(default)]
    pub heard: bool,
}

impl Chat {
    fn dir(root: &Path) -> PathBuf {
        root.join(DEVICE_DIR).join(CHATS_DIR)
    }

    fn path(root: &Path, id: &str) -> PathBuf {
        Self::dir(root).join(format!("{id}.json"))
    }

    /// A file that isn't there or can't be read is a chat that hasn't
    /// started.
    fn load(root: &Path, id: &str) -> Self {
        fs::read(Self::path(root, id))
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default()
    }

    /// Change the chat as it's kept: read, changed and written while no
    /// other change does the same, so neither is lost (an answer ending
    /// while the chat is named).
    fn change(root: &Path, id: &str, change: impl FnOnce(&mut Self)) -> std::io::Result<()> {
        static CHANGING: Mutex<()> = Mutex::new(());
        let _changing = CHANGING.lock().unwrap_or_else(|e| e.into_inner());
        let mut chat = Self::load(root, id);
        change(&mut chat);
        chat.save(root, id)
    }

    /// What it's about: the name the AI gave it, or else its first
    /// question, shortened. None before anything was asked.
    fn name(&self) -> Option<String> {
        match &self.title {
            Some(title) => Some(title.clone()),
            None => Some(title(&self.turns.first()?.question)),
        }
    }

    fn save(&self, root: &Path, id: &str) -> std::io::Result<()> {
        fs::create_dir_all(Self::dir(root))?;
        fs::write(
            Self::path(root, id),
            serde_json::to_vec_pretty(self).expect("serializable"),
        )
    }
}

/// Ids come from the window, which names a new chat by when it started,
/// and name files: digits only.
pub(crate) fn check_id(id: &str) -> CmdResult<()> {
    if !id.is_empty() && id.len() <= 20 && id.bytes().all(|b| b.is_ascii_digit()) {
        Ok(())
    } else {
        Err("There's no such chat.".into())
    }
}

/// A chat in the list of earlier ones.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatSummary {
    id: String,
    /// What it's about: the name the AI gave it, or else its first
    /// question, shortened.
    title: String,
    /// The agent it's with; Sawyer without one.
    agent: Option<String>,
    /// When its last question was asked, in milliseconds since the Unix
    /// epoch.
    asked: u64,
    /// When the last answer ended, in the same; None in chats kept before
    /// that was.
    answered: Option<u64>,
    /// The model and effort it was last asked with, and whether fast;
    /// None: the chats'.
    model: Option<String>,
    effort: Option<String>,
    fast: Option<bool>,
    /// The task it works on, by id.
    task: Option<String>,
    /// The Inbox item it was started about, by id.
    item: Option<String>,
    /// The Inbox items reported in it, by id.
    reported: Vec<String>,
    /// When it was said to be done, in milliseconds since the Unix epoch.
    done: Option<u64>,
    /// Its last answer failed or was stopped.
    failed: bool,
}

/// How much of a chat's first question names it.
const TITLE_LENGTH: usize = 80;

fn title(question: &str) -> String {
    let line = question.lines().next().unwrap_or_default().trim();
    match line.char_indices().nth(TITLE_LENGTH) {
        Some((end, _)) => format!("{}…", line[..end].trim_end()),
        None => line.to_string(),
    }
}

/// Every chat, the one asked in last first.
fn list(root: &Path) -> Vec<ChatSummary> {
    let mut chats: Vec<ChatSummary> = fs::read_dir(Chat::dir(root))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let id = name.strip_suffix(".json")?;
            check_id(id).ok()?;
            let chat = Chat::load(root, id);
            Some(ChatSummary {
                id: id.to_string(),
                title: chat.name()?,
                asked: chat.turns.last()?.asked,
                answered: chat.turns.last()?.answered,
                failed: chat
                    .turns
                    .last()
                    .is_some_and(|turn| turn.problem.is_some() || turn.stopped),
                task: chat.task,
                item: chat.item,
                reported: chat.reported,
                done: chat.done,
                agent: chat.agent,
                model: chat.model,
                effort: chat.effort,
                fast: chat.fast,
            })
        })
        .collect();
    chats.sort_by(|a, b| b.asked.cmp(&a.asked).then_with(|| b.id.cmp(&a.id)));
    chats
}

/// What the window shows of an answer while it's written.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Progress {
    Text {
        text: String,
    },
    /// Something it did in the workspace, once that's done.
    Step {
        step: Step,
    },
    /// It took in what the person said meanwhile (`chat_steer`): the first
    /// one with this text that it hadn't yet.
    Heard {
        text: String,
    },
    /// It asks to do something on this device, and waits for the person's
    /// answer (`chat_answer`).
    Asking {
        asking: Asking,
    },
}

/// What a question is asked with, besides its words.
pub(crate) enum With<'a> {
    /// The page the person has open, by id.
    Page(Option<&'a str>),
    /// The whole prompt, made elsewhere (an answer given in the Inbox): the
    /// question is then only what the chat shows.
    Prompt(String),
}

/// The question as the AI gets it: with the page the person has open, so
/// "this page" means something.
fn prompt(question: &str, open: Option<&tree::PageSummary>) -> String {
    match open {
        Some(page) => {
            let title = if page.title.is_empty() {
                "Untitled"
            } else {
                &page.title
            };
            format!(
                "[The person has the page “{title}” open (id {}). “This page” means that one.]\n\n{question}",
                page.id
            )
        }
        None => question.to_string(),
    }
}

/// Where the output for the question asked at `asked` is kept, after
/// removing the oldest ones.
fn record_for(root: &Path, asked: u64) -> PathBuf {
    let dir = root.join(DEVICE_DIR).join(RUNS_DIR);
    let mut kept: Vec<PathBuf> = fs::read_dir(&dir)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| path.extension().is_some_and(|extension| extension == "jsonl"))
        .collect();
    // Named by when they were asked, so by age.
    kept.sort();
    let too_many = (kept.len() + 1).saturating_sub(RUNS_KEPT);
    for old in kept.iter().take(too_many) {
        let _ = fs::remove_file(old);
    }
    dir.join(format!("{asked:013}.jsonl"))
}

/// Ask `provider` the next question of `chat`, or the first of a new one
/// with `agent` (`None`: Sawyer), and keep what came of it. A chat
/// stays with the agent it started with; one that's gone from the
/// workspace isn't asked. `sawyer` is what Sawyer may use on this device,
/// for a chat with Sawyer or one making a project; an agent's is beside it
/// in the workspace.
/// `task`: the task a new chat works on; one that has started
/// keeps its own, or the one its first report made.
// Each is something else the question needs.
#[allow(clippy::too_many_arguments)]
pub(crate) fn ask(
    provider: &dyn Provider,
    root: &Path,
    chat_id: &str,
    agent: Option<&str>,
    task: Option<String>,
    sawyer: Option<OnDevice>,
    question: String,
    with: With,
    model: Option<Choice>,
    stop: &Stop,
    on_progress: &mut dyn FnMut(Progress),
) -> CmdResult<Turn> {
    let ws = Workspace::new(root);
    let id = provider.about().id;
    let asked = now_ms();
    let chat = Chat::load(root, chat_id);
    let (agent, mut on) = if chat.turns.is_empty() {
        (agent.map(str::to_string), task)
    } else {
        (chat.agent, chat.task)
    };
    // Only an agent works on a task, and only on one of the workspace's.
    if agent.as_deref().is_none_or(|agent| agent == NEW_PROJECT)
        || on.as_ref().is_some_and(|on| !tasks::exists(&ws, on))
    {
        on = None;
    }
    // A conversation that starts or goes on in a task that was done opens
    // it again.
    if let Some(on) = &on {
        tasks::carry_on(&ws, on);
    }
    // Asked in again, a conversation that was done isn't any more.
    if chat.done.is_some()
        && let Err(e) = Chat::change(root, chat_id, |chat| chat.done = None)
    {
        crate::devlog::warn("ai", format!("Couldn't open the chat again: {e}"));
    }
    // Making a project is Sawyer's work, with what Sawyer may use.
    let device = match agent.as_deref() {
        None | Some(NEW_PROJECT) => sawyer,
        Some(agent) => Some(projects::device::on_device(&ws, agent).map_err(text)?),
    };
    // What the steps show files from.
    let places = device.clone();
    let with_device = |text: &str| match &device {
        Some(device) => format!("{text}\n\n{}", device::instructions(device)),
        None => text.to_string(),
    };
    let instructions = match agent.as_deref() {
        None => with_device(&ai::INSTRUCTIONS).into(),
        Some(NEW_PROJECT) => with_device(&projects::MAKING).into(),
        Some(agent) => projects::instructions(&ws, agent)
            .ok_or("This project isn't in the workspace any more.")?
            .into(),
    };
    let mut turn = Turn {
        question,
        asked,
        ..Turn::default()
    };
    let prompt = match with {
        With::Page(page) => {
            let open = page.and_then(|id| {
                tree::list_pages(&ws)
                    .unwrap_or_default()
                    .into_iter()
                    .find(|page| page.id == id)
            });
            prompt(&turn.question, open.as_ref())
        }
        With::Prompt(prompt) => prompt,
    };
    // An agent's open Inbox items go with the question, not in its
    // instructions, which then stay the same between questions.
    let prompt = match agent.as_deref() {
        Some(agent) if agent != NEW_PROJECT => match inbox::open_items(&ws, agent) {
            Some(items) => format!("[{items}]\n\n{prompt}"),
            None => prompt,
        },
        _ => prompt,
    };
    // So does what the person skipped, until an answer shows it got there.
    let skipped = agent.as_deref().and_then(|agent| inbox::skipped(&ws, agent));
    let prompt = match &skipped {
        Some((told, _)) => format!("[{told}]\n\n{prompt}"),
        None => prompt,
    };
    // The item it's about, while it's open: the agent updates or withdraws
    // that one as it's settled here.
    let about = chat
        .item
        .as_deref()
        .zip(agent.as_deref())
        .and_then(|(item, agent)| ws.read_item(agent, item).ok())
        .filter(docsync::inbox::Item::is_open);
    let prompt = match about {
        Some(item) => format!(
            "[This conversation is about your Inbox item named “{}”.]\n\n{prompt}",
            item.name
        ),
        None => prompt,
    };
    let prompt = match on.as_ref().and_then(|on| tasks::told(&ws, on)) {
        Some(told) => format!("[{told}]\n\n{prompt}"),
        None => prompt,
    };
    let request = Request {
        prompt,
        instructions,
        tools: true,
        agent: agent.clone(),
        workspace: root.to_path_buf(),
        device,
        // Another provider knows nothing of what was said to this one.
        conversation: match chat.conversation {
            Some(conversation) if chat.provider.as_deref() == Some(id) => {
                Conversation::Continue(conversation)
            }
            _ => Conversation::New,
        },
        record: Some(record_for(root, asked)),
        model: model.as_ref().map(Asked::with).unwrap_or_default(),
        task: on.clone(),
    };
    let mut conversation = None;
    // The project this chat made, if it made one.
    let mut made = None;
    // The Inbox items it reported.
    let mut reported = Vec::new();
    // It said the conversation is done (`finish`, working on no task).
    let mut finished = false;
    // Tool calls that haven't answered yet, by id.
    let mut calls = HashMap::new();
    // What it read on this device: the files, and the folders looked through.
    let mut read = Vec::new();
    let heard = |turn: &mut Turn| {
        for text in stop.told() {
            let after = turn.answer.encode_utf16().count();
            turn.said.push(Said {
                text,
                after,
                heard: false,
            });
        }
    };
    let ended = ai::ask(provider, &request, stop, &mut |event| {
        heard(&mut turn);
        match event {
            Event::Conversation { id } => conversation = Some(id),
            Event::Heard { text } => {
                if let Some(said) = turn
                    .said
                    .iter_mut()
                    .find(|said| !said.heard && said.text == text.trim())
                {
                    said.heard = true;
                    on_progress(Progress::Heard {
                        text: said.text.clone(),
                    });
                }
            }
            Event::Text { text } => {
                turn.answer.push_str(&text);
                on_progress(Progress::Text { text });
            }
            Event::Tool { id, name, input } => {
                if let Some(path) = steps::reading(&name, &input) {
                    read.push(PathBuf::from(path));
                }
                calls.insert(id, (name, input));
            }
            Event::ToolDone { id, failed, result } => {
                if let Some((name, input)) = calls.remove(&id) {
                    if name == "create_project" && !failed {
                        made = result_id(&result);
                    }
                    if name == "report" && !failed {
                        reported.extend(result_id(&result));
                    }
                    // Its first report, or `make_task`, made the task it works on from then on.
                    if (name == "report" || name == "make_task") && !failed && on.is_none() {
                        on = reported_in(&result).filter(|on| tasks::exists(&ws, on));
                    }
                    if name == "finish" && !failed {
                        finished = tasks::ends_conversation(&result);
                    }
                    let step = steps::Step {
                        after: Some(turn.answer.encode_utf16().count()),
                        ..steps::step(&ws, &name, &input, &result, failed, places.as_ref())
                    };
                    turn.steps.push(step.clone());
                    on_progress(Progress::Step { step });
                }
            }
            Event::Permission {
                id,
                tool,
                input,
                description,
            } => on_progress(Progress::Asking {
                asking: steps::asking(id, &tool, &input, description, root),
            }),
            Event::Notice { text } => turn.notice = Some(text),
        }
    });
    heard(&mut turn);
    if let (Ended::Answered(_), Some(agent), Some((_, items))) = (&ended, agent.as_deref(), &skipped) {
        inbox::told_skipped(&ws, agent, items);
    }
    match ended {
        // A provider that didn't write its answer in pieces.
        Ended::Answered(answer) if turn.answer.trim().is_empty() => turn.answer = answer.text,
        Ended::Answered(_) => {}
        Ended::Stopped => turn.stopped = true,
        Ended::Failed(problem) => turn.problem = Some(problem),
    }
    turn.answered = Some(now_ms());
    if let (Some(made), Some(NEW_PROJECT)) = (&made, agent.as_deref()) {
        let mut folders = places.map(|device| device.access.folders).unwrap_or_default();
        folders.extend(
            stop.given()
                .into_iter()
                .map(|path| device::Folder { path, always: false }),
        );
        give_what_it_read(root, made, folders, &read);
    }
    // Read again: it may have been named meanwhile.
    let kept = Chat::change(root, chat_id, |chat| {
        chat.agent = made.or(agent);
        if conversation.is_some() {
            chat.conversation = conversation;
            chat.provider = Some(id.to_string());
        }
        chat.turns.push(turn.clone());
        for id in reported {
            if !chat.reported.contains(&id) {
                chat.reported.push(id);
            }
        }
        if on.is_some() {
            chat.task = on;
        }
        // Done only when the answer that said so ended well, and the
        // conversation still works on no task.
        let whole = turn.problem.is_none() && !turn.stopped;
        if finished && whole && chat.task.is_none() {
            chat.done = turn.answered;
        }
        if let Some(model) = model {
            chat.model = Some(model.model);
            chat.effort = Some(model.effort);
            chat.fast = Some(model.fast);
        }
    });
    if let Err(e) = kept {
        crate::devlog::warn("ai", format!("Couldn't keep the chat: {e}"));
    }
    Ok(turn)
}

/// Give the agent `made` the ones of Sawyer's `folders` it was made from:
/// those it `read` in. It reads there from then on without asking, as
/// Sawyer did.
fn give_what_it_read(root: &Path, made: &str, folders: Vec<device::Folder>, read: &[PathBuf]) {
    let read: Vec<PathBuf> = read
        .iter()
        .filter_map(|path| fs::canonicalize(path).ok())
        .collect();
    let ws = Workspace::new(root);
    let mut access = projects::device::read(&ws, made);
    let mut more = false;
    for folder in folders {
        if read.iter().any(|path| path.starts_with(&folder.path)) {
            access = access.with_folder(folder.path);
            more = true;
        }
    }
    if more && let Err(e) = projects::device::set(root, made, access) {
        crate::devlog::warn("agents", format!("Couldn't give the new agent its folders: {e}"));
    }
}

/// The task a report went to, or the one `make_task` made, from what the
/// tool answered.
fn reported_in(result: &str) -> Option<String> {
    let result: serde_json::Value = serde_json::from_str(result).ok()?;
    Some(result["task"].as_str()?.to_string())
}

/// A chat's task as it's kept: its id. One kept while tasks had steps named
/// its step too (`{"task", "step"}`), which is left out.
fn task_id<'de, D: serde::Deserializer<'de>>(from: D) -> Result<Option<String>, D::Error> {
    Ok(match Option::<serde_json::Value>::deserialize(from)? {
        Some(serde_json::Value::String(task)) => Some(task),
        Some(kept) => kept["task"].as_str().map(String::from),
        None => None,
    })
}

/// The id of what a tool made: the new project, from what `create_project`
/// answered, or the item `report` made or updated.
fn result_id(result: &str) -> Option<String> {
    let result: serde_json::Value = serde_json::from_str(result).ok()?;
    result["id"].as_str().map(str::to_string)
}

/// The place in [`AiState`] for an answer in `chat` of the workspace at `root`.
pub(crate) fn answering(root: &Path, chat: &str) -> String {
    format!("chat {chat} in {}", root.display())
}

/// The chats on this device, for the window.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatList {
    chats: Vec<ChatSummary>,
    /// The connected AI's name and id; without one there's nobody to ask.
    ai: Option<&'static str>,
    provider: Option<&'static str>,
    /// Every model and effort it offers, and the models the chat offers to
    /// switch to.
    models: Vec<models::Choosable>,
    efforts: Vec<models::Choosable>,
    favorites: Vec<String>,
    /// What a new chat is asked with.
    choice: Option<Choice>,
}

#[tauri::command]
pub async fn chat_list(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: PathBuf,
) -> CmdResult<ChatList> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("chat_list", move || {
        let settings = commands::load_settings(&app);
        let provider = ai::connected(&settings, Use::Text);
        let chosen = provider.map(|provider| models::in_use(&settings, provider));
        Ok(ChatList {
            chats: list(&root),
            ai: provider.map(|provider| provider.about().name),
            provider: provider.map(|provider| provider.about().id),
            models: provider.map(models::models).unwrap_or_default(),
            efforts: provider.map(models::efforts).unwrap_or_default(),
            favorites: chosen
                .as_ref()
                .map(|chosen| chosen.favorites.clone())
                .unwrap_or_default(),
            choice: chosen.map(|chosen| chosen.chat),
        })
    })
    .await
}

/// A chat's questions and answers.
#[tauri::command]
pub async fn chat_read(state: State<'_, AppState>, workspace: PathBuf, chat: String) -> CmdResult<Vec<Turn>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    check_id(&chat)?;
    commands::blocking("chat_read", move || Ok(Chat::load(&root, &chat).turns)).await
}

/// Ask the next question of `chat`, or the first of a new chat with
/// `agent` (`None`: Sawyer), about its Inbox item `item` if it's given.
/// `on_progress` gets the answer as it's written; the turn comes back at
/// the end, also when the answer failed or was stopped (`chat_stop`): it
/// says so itself. Other chats can be asked meanwhile.
// A command takes its arguments one by one, as the window sends them.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn chat_ask(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: PathBuf,
    ai: State<'_, AiState>,
    chat: String,
    agent: Option<String>,
    task: Option<String>,
    item: Option<String>,
    question: String,
    page: Option<String>,
    model: Option<String>,
    effort: Option<String>,
    fast: Option<bool>,
    on_progress: Channel<Progress>,
) -> CmdResult<Turn> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    check_id(&chat)?;
    let question = question.trim().to_string();
    if question.is_empty() {
        return Err("Type a question first.".into());
    }
    let settings = commands::load_settings(&app);
    let provider = ai::connected(&settings, Use::Text).ok_or(ai::NOT_CONNECTED)?;
    // Each the one picked for this question, or else the one the chat was
    // asked with, or else the chats'. Only one the provider offers.
    let kept = Chat::load(&root, &chat);
    let chats = models::in_use(&settings, provider).chat;
    let model = [model, kept.model]
        .into_iter()
        .flatten()
        .find_map(|id| models::known_model(provider, &id))
        .unwrap_or(chats.model);
    let model = Choice {
        effort: [effort, kept.effort]
            .into_iter()
            .flatten()
            .find_map(|id| models::known_effort(provider, &id))
            .unwrap_or(chats.effort),
        fast: fast.or(kept.fast).unwrap_or(chats.fast) && models::can_be_fast(provider, &model),
        model,
    };
    let answering = ai.begin(&answering(&root, &chat))?;
    if let (Some(item), Some(agent)) = (item, agent.as_deref()) {
        about_item(&root, &chat, agent, &item);
    }
    tauri::async_runtime::spawn_blocking(move || {
        ask(
            provider,
            &root,
            &chat,
            agent.as_deref(),
            task,
            device::sawyer(&app),
            question,
            With::Page(page.as_deref()),
            Some(model),
            &answering.stop,
            // The window may have gone; the answer still finishes.
            &mut |progress| drop(on_progress.send(progress)),
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Whether an answer from the Inbox to `agent` can go in `chat`: a new
/// chat, or one with that agent.
pub(crate) fn is_with(root: &Path, chat: &str, agent: &str) -> bool {
    let chat = Chat::load(root, chat);
    chat.turns.is_empty() || chat.agent.as_deref() == Some(agent)
}

/// Mark the new chat `chat` as being about item `item` of `agent`, before
/// its first question: one that has started keeps what it's about.
fn about_item(root: &Path, chat: &str, agent: &str, item: &str) {
    if !Chat::load(root, chat).turns.is_empty() || Workspace::new(root).read_item(agent, item).is_err() {
        return;
    }
    if let Err(e) = Chat::change(root, chat, |chat| chat.item = Some(item.to_string())) {
        crate::devlog::warn("ai", format!("Couldn't keep what the chat is about: {e}"));
    }
}

/// Stop the answer being written in `chat`, if there is one.
#[tauri::command]
pub async fn chat_stop(
    state: State<'_, AppState>,
    workspace: PathBuf,
    ai: State<'_, AiState>,
    chat: String,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    ai.stop(&answering(&root, &chat));
    Ok(())
}

/// Tell the answer being written in `chat` `text` from the person, to steer
/// it: it reads it at its next step, and the turn keeps it (`Turn::said`).
/// False when that answer was done by then: then it's a new question.
#[tauri::command]
pub async fn chat_steer(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: PathBuf,
    ai: State<'_, AiState>,
    chat: String,
    text: String,
) -> CmdResult<bool> {
    check_id(&chat)?;
    let text = text.trim();
    if text.is_empty() {
        return Err("Type something first.".into());
    }
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    let provider = ai::connected(&commands::load_settings(&app), Use::Text).ok_or(ai::NOT_CONNECTED)?;
    let line = provider
        .steering(text)
        .ok_or_else(|| format!("{} can't be told more while it answers.", provider.about().name))?;
    Ok(ai.tell(&answering(&root, &chat), &line, text))
}

/// The person's answer to what the answer being written in `chat` asked
/// (`Progress::Asking`): whether it may, and with `folder`, that the chat's
/// `agent` (none: Sawyer) may read in that folder from now on.
// Each is part of the answer.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn chat_answer(
    app: AppHandle,
    state: State<'_, AppState>,
    workspace: PathBuf,
    ai: State<'_, AiState>,
    chat: String,
    asking: String,
    yes: bool,
    agent: Option<String>,
    folder: Option<PathBuf>,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    let reply = match folder {
        _ if !yes => Reply::No,
        None => Reply::Yes,
        Some(folder) => {
            let given = root.clone();
            commands::blocking("chat_answer", move || {
                give_folder(&app, &given, agent.as_deref(), folder)
            })
            .await?
        }
    };
    ai.answer(&answering(&root, &chat), &asking, reply);
    Ok(())
}

/// Give `folder` to `agent` in the workspace at `root`, or to Sawyer, for
/// good: the answer that allows it, with the folder where it really is.
fn give_folder(app: &AppHandle, root: &Path, agent: Option<&str>, folder: PathBuf) -> CmdResult<Reply> {
    match agent {
        None | Some(NEW_PROJECT) => device::set_sawyer(
            app,
            commands::load_settings(app).sawyer.with_folder(folder.clone()),
        )?,
        Some(agent) => {
            let ws = Workspace::new(root);
            projects::device::set(
                root,
                agent,
                projects::device::read(&ws, agent).with_folder(folder.clone()),
            )?
        }
    };
    // As kept: where it really is.
    let folder =
        fs::canonicalize(&folder).map_err(|_| format!("There's no folder “{}”.", folder.display()))?;
    Ok(Reply::Folder(folder))
}

/// Move a chat to the Trash (`trash.rs`). What it changed in the pages
/// stays.
#[tauri::command]
pub async fn chat_delete(
    state: State<'_, AppState>,
    workspace: PathBuf,
    ai: State<'_, AiState>,
    chat: String,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    check_id(&chat)?;
    // Held while the file goes, so no answer is added to it meanwhile.
    let _answering = ai.begin(&answering(&root, &chat))?;
    trash::move_to_trash(&root, &chat).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests;
