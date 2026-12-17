//! The agents of a workspace, as the agent panel shows them and talks to them
//! (`docs/agents-design.md`). Their files are the docsync crate's
//! (`docsync::agent`); this is what the window needs of them.

use std::path::PathBuf;
use std::sync::LazyLock;

use docsync::Workspace;
use docsync::agent::AGENT_ICON;
use docsync::keep::Keep;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::ai::skills;
use crate::commands::{self, AppState, CmdResult, text};
use crate::pages::{self, Conflict};
use crate::{ai, devlog};

pub mod connections;
pub mod device;
pub mod files;
pub mod schedule;
pub mod summary;

/// An agent in the sidebar and the panel's picker.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AgentSummary {
    pub id: String,
    pub name: String,
    /// One line on what it does.
    pub description: String,
    /// An emoji, `fluent:<name>`, or `assets/<file>` in the agent's folder.
    pub icon: Option<String>,
    /// When its skills start by themselves.
    pub schedules: Vec<schedule::ScheduleInfo>,
    /// How long what it finished is kept: `7d`, `30d`, `90d`, `1y` or
    /// `always` (`docsync::keep`).
    pub keep: &'static str,
}

/// An agent as its page shows it: who it is and its notes. Its skills are
/// pages (`docsync::skills`), listed with the others.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AgentDetails {
    #[serde(flatten)]
    pub summary: AgentSummary,
    /// What people told it about its work, as Markdown.
    pub notes: String,
}

/// What a person changes on an agent's page. The line on what it does
/// isn't one: the AI writes it (`summary.rs`).
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Field {
    Name,
    Icon,
    Keep,
}

/// What saving the notes did, as `write_page`
/// says it for a page: written as given, merged with a change on disk
/// (`page` is what's there now), or not written, as they're gone.
#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "camelCase")]
pub enum TextWrite {
    Written { conflicts: Vec<Conflict> },
    Merged { page: Text },
    Gone,
}

/// A text as it's on disk now, with the conflict blocks in it.
#[derive(Debug, Serialize)]
pub struct Text {
    pub body: String,
    pub conflicts: Vec<Conflict>,
}

impl TextWrite {
    fn from(write: docsync::PageWrite, body: &str) -> Self {
        match write {
            docsync::PageWrite::Written => Self::Written {
                conflicts: pages::conflicts_in(body),
            },
            docsync::PageWrite::Merged { body, .. } => Self::Merged {
                page: Text {
                    conflicts: pages::conflicts_in(&body),
                    body,
                },
            },
            docsync::PageWrite::PageGone => Self::Gone,
        }
    }
}

/// The name an agent goes by, also when its manifest has none.
fn name(agent: &docsync::agent::Agent) -> String {
    if agent.name.is_empty() {
        "Untitled agent".into()
    } else {
        agent.name.clone()
    }
}

/// The workspace's agents, by name. One whose manifest can't be read is left
/// out: there's nothing to say about it.
pub fn list(ws: &Workspace) -> Vec<AgentSummary> {
    let mut agents: Vec<AgentSummary> = ws
        .list_agents()
        .unwrap_or_default()
        .iter()
        .filter_map(|id| ws.read_agent(id).ok())
        .map(|agent| summary(ws, agent))
        .collect();
    agents.sort_by_key(|agent| agent.name.to_lowercase());
    agents
}

fn summary(ws: &Workspace, agent: docsync::agent::Agent) -> AgentSummary {
    let schedules = ws.schedules(&agent.id).unwrap_or_default();
    AgentSummary {
        schedules: schedules.into_iter().map(Into::into).collect(),
        keep: ws.agent_keep(&agent.id).as_str(),
        name: name(&agent),
        id: agent.id,
        description: agent.description,
        icon: agent.icon,
    }
}

/// The agent `id`, if the workspace has it. The id comes from the window, so it
/// must be one of the workspace's before it names a folder.
pub(crate) fn read(ws: &Workspace, id: &str) -> Option<docsync::agent::Agent> {
    if !ws.list_agents().ok()?.iter().any(|agent| agent == id) {
        return None;
    }
    ws.read_agent(id).ok()
}

/// The agent `id`, for its page; `None` when the workspace has no such agent.
pub fn details(ws: &Workspace, id: &str) -> Option<AgentDetails> {
    let agent = read(ws, id)?;
    Some(AgentDetails {
        summary: summary(ws, agent),
        notes: ws.read_notes(id).unwrap_or_default(),
    })
}

/// Who Sawyer is in a chat that makes a new agent ("New agent" in the
/// panel's picker). Once it's made, the chat is with the agent.
pub static MAKING: LazyLock<String> = LazyLock::new(|| {
    format!(
        "You are Sawyer, the built-in assistant in Sawmill, an app where a team keeps its pages and \
         databases. {}\n\n{}\n\n{}",
        skills::MAKING_AGENTS.instructions(),
        skills::WORKING.instructions(),
        skills::listed(&["sawmill/skills", "sawmill/scripts"])
    )
});

/// Who the agent `id` is, as the AI gets it: its name and what it does,
/// its skills and its notes, with the rules every agent answers by, how it
/// changes itself and how it reports. `None` when the workspace has no such
/// agent. It changes only when the agent does, so a conversation's prompt
/// cache holds between questions: what changes more often (its open Inbox
/// items, the open page) goes with each question.
pub fn instructions(ws: &Workspace, id: &str) -> Option<String> {
    let agent = read(ws, id)?;
    let mut text = format!(
        "You are “{}”, an agent in Sawmill, an app where a team keeps its pages and databases.",
        name(&agent)
    );
    if !agent.description.is_empty() {
        text.push_str(&format!(" What you do: {}", agent.description));
    }
    for skill in [skills::WORKING, skills::SKILLS, skills::INBOX, skills::TASKS] {
        text.push_str(&format!("\n\n{}", skill.instructions()));
    }
    let on_device = device::on_device(ws, id);
    text.push_str(&format!("\n\n{}", ai::device::instructions(&on_device)));
    let connected = connections::instructions(ws, id, on_device.access.commands != ai::device::Allow::Off);
    if !connected.is_empty() {
        text.push_str(&format!("\n\n{connected}"));
    }
    text.push_str(&format!(
        "\n\n{}",
        skills::listed(&["sawmill/scripts", "sawmill/tidy"])
    ));
    let own = ws.list_skills(id).unwrap_or_default();
    if !own.is_empty() {
        text.push_str(
            "\n\nYour skills, the jobs you do. When you're asked for one, or the request fits \
             one, follow its instructions.",
        );
        for skill in own {
            text.push_str(&format!(
                "\n\n<skill id=\"{}\" title=\"{}\">\n",
                skill.id, skill.title
            ));
            text.push_str(skill.instructions.trim());
            let pages = ws.skill_pages(&skill.id).unwrap_or_default();
            if !pages.is_empty() {
                text.push_str("\n\nPages under it, to read with read_page when the steps need them:");
                for page in pages {
                    text.push_str(&format!("\n- {} (id {})", page.title, page.id));
                }
            }
            text.push_str("\n</skill>");
        }
    }
    let notes = ws.read_notes(id).unwrap_or_default();
    if !notes.trim().is_empty() {
        text.push_str(&format!(
            "\n\nWhat people told you about your work before. Keep to it.\n\n<notes>\n{}\n</notes>",
            notes.trim()
        ));
    }
    Some(text)
}

/// The agents of the workspace, for the agent panel's picker.
#[tauri::command]
pub async fn agent_list(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<Vec<AgentSummary>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("agent_list", move || Ok(list(&Workspace::new(&root)))).await
}

/// The agent `id` of the workspace, for its page.
#[tauri::command]
pub async fn agent_read(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<AgentDetails> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("agent_read", move || {
        details(&Workspace::new(&root), &id)
            .ok_or_else(|| "This agent isn't in the workspace any more.".into())
    })
    .await
}

/// Change agent `id`'s name, icon or Keep time by hand. A name can't be
/// emptied; an empty icon is removed.
pub fn set(ws: &Workspace, id: &str, field: Field, value: Option<&str>) -> CmdResult<()> {
    read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    let value = value.map(str::trim).filter(|v| !v.is_empty());
    let (key, value) = match field {
        Field::Name => ("name", Some(value.ok_or("The agent needs a name.")?)),
        Field::Icon => {
            if let Some(icon) = value {
                pages::check_icon(icon)?;
            }
            (AGENT_ICON, value)
        }
        Field::Keep => {
            let keep = value
                .and_then(Keep::parse)
                .ok_or("That's not a time to keep things for.")?;
            return ws.set_agent_keep(id, keep).map_err(text);
        }
    };
    ws.set_agent_field(id, key, value.map(Value::from)).map_err(text)
}

/// Change the agent `id`'s name, icon or Keep time; null removes the icon.
#[tauri::command]
pub async fn agent_set(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    field: Field,
    value: Option<String>,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_set", move || {
        set(&Workspace::new(engine.root()), &id, field, value.as_deref())?;
        devlog::debug("app", format!("Agent {id}: changed its {field:?}"));
        edited();
        Ok(())
    })
    .await
}

/// Save agent `id`'s notes, edited by hand from `base`.
#[tauri::command]
pub async fn agent_write_notes(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    base: String,
    body: String,
) -> CmdResult<TextWrite> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_write_notes", move || {
        let write = engine.write_agent_notes(&id, &base, &body).map_err(text)?;
        devlog::debug(
            "save",
            format!("Agent {id}: wrote its notes ({} chars)", body.len()),
        );
        edited();
        Ok(TextWrite::from(write, &body))
    })
    .await
}

/// Make a skill for agent `id`, untitled and with no steps yet, as a new
/// page is; returns its id.
pub fn new_skill(ws: &Workspace, id: &str) -> CmdResult<String> {
    read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    ws.create_skill(id, "", "").map_err(text)
}

/// A new skill for agent `id` ("+" beside it in the sidebar), to be titled
/// on its page.
#[tauri::command]
pub async fn agent_new_skill(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<String> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_new_skill", move || {
        let skill = new_skill(&Workspace::new(engine.root()), &id)?;
        devlog::debug("app", format!("Agent {id}: made skill {skill}"));
        edited();
        Ok(skill)
    })
    .await
}

/// Delete agent `id`, to the Trash, with its skills, notes, runs, Inbox
/// items and its own databases.
#[tauri::command]
pub async fn agent_delete(state: State<'_, AppState>, workspace: PathBuf, id: String) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_delete", move || {
        crate::trash::move_to_trash(&engine, "Move an agent to the Trash", |ws| {
            ws.delete_agent(&id).map_err(text)
        })?;
        devlog::info("app", format!("Moved agent {id} to the Trash"));
        edited();
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agents_are_listed_by_name() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        assert!(list(&ws).is_empty());
        let email = ws.create_agent("email", "Does the email").unwrap();
        let coach = ws.create_agent("Script coach", "").unwrap();
        let nameless = ws.create_agent("", "").unwrap();
        let agents = list(&ws);
        let found: Vec<(&str, &str)> = agents.iter().map(|a| (a.id.as_str(), a.name.as_str())).collect();
        assert_eq!(
            found,
            [
                (email.as_str(), "email"),
                (coach.as_str(), "Script coach"),
                (nameless.as_str(), "Untitled agent"),
            ]
        );
        assert_eq!(agents[0].description, "Does the email");
    }

    #[test]
    fn an_agent_answers_as_itself_with_its_skills_and_notes() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws
            .create_agent("Script coach", "Helps write video scripts.")
            .unwrap();
        let plain = instructions(&ws, &id).unwrap();
        assert!(plain.starts_with("You are “Script coach”, an agent in Sawmill"));
        assert!(plain.contains("What you do: Helps write video scripts."));
        for skill in [skills::WORKING, skills::SKILLS, skills::INBOX, skills::TASKS] {
            assert!(plain.contains(skill.instructions()));
        }
        // Read when the work calls for them.
        assert!(plain.contains("\n- sawmill/scripts: ") && plain.contains("\n- sawmill/tidy: "));
        assert!(!plain.contains(skills::SCRIPTS.instructions()));
        assert!(plain.contains(&format!("agents/{id}/scripts, which is part of the workspace")));
        assert!(!plain.contains("<skill") && !plain.contains("<notes>") && !plain.contains("<item"));

        let skill = ws
            .create_skill(&id, "Check the hook", "\nRead the first lines.\n")
            .unwrap();
        ws.add_note(&id, "Keep it short.").unwrap();
        let openings = ws.create_page("Openings", Some(&skill)).unwrap();
        let full = instructions(&ws, &id).unwrap();
        assert!(full.contains(&format!(
            "<skill id=\"{skill}\" title=\"Check the hook\">\nRead the first lines.\n\nPages under it, to read with read_page when the steps need them:\n- Openings (id {openings})\n</skill>"
        )));
        assert!(full.contains("<notes>\n- Keep it short.\n</notes>"));

        let report = docsync::inbox::Report {
            name: "hook".into(),
            title: "Which hook?".into(),
            ..Default::default()
        };
        ws.report(&id, &report, 100).unwrap();
        // Its open items go with each question instead (chat.rs).
        assert_eq!(instructions(&ws, &id).unwrap(), full);
    }

    #[test]
    fn an_agents_page_has_its_notes() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("", "Helps write video scripts.").unwrap();
        ws.add_note(&id, "Keep it short.").unwrap();
        let agent = details(&ws, &id).unwrap();
        assert_eq!(agent.summary.name, "Untitled agent");
        assert_eq!(agent.summary.description, "Helps write video scripts.");
        assert_eq!(agent.notes, "- Keep it short.\n");
    }

    #[test]
    fn only_the_workspaces_own_agents_answer() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        for id in ["nobody", "../..", ""] {
            assert_eq!(instructions(&ws, id), None, "{id}");
            assert_eq!(details(&ws, id), None, "{id}");
        }
    }

    #[test]
    fn an_agent_is_changed_by_hand() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Email", "Does the email").unwrap();
        set(&ws, &id, Field::Name, Some(" Inbox ")).unwrap();
        set(&ws, &id, Field::Icon, Some("fluent:mail")).unwrap();
        let agent = &list(&ws)[0];
        assert_eq!(agent.name, "Inbox");
        assert_eq!(agent.icon.as_deref(), Some("fluent:mail"));
        assert_eq!(agent.description, "Does the email");

        assert!(set(&ws, &id, Field::Name, Some("  ")).is_err());
        assert!(set(&ws, &id, Field::Icon, Some("assets/../x.png")).is_err());
        assert!(set(&ws, "nobody", Field::Name, Some("X")).is_err());
        set(&ws, &id, Field::Icon, None).unwrap();
        assert_eq!(list(&ws)[0].icon, None);
        assert_eq!(list(&ws)[0].name, "Inbox");

        assert_eq!(list(&ws)[0].keep, "90d");
        set(&ws, &id, Field::Keep, Some("7d")).unwrap();
        assert_eq!(list(&ws)[0].keep, "7d");
        assert!(set(&ws, &id, Field::Keep, Some("5d")).is_err());
        assert!(set(&ws, &id, Field::Keep, None).is_err());
    }

    #[test]
    fn a_new_skill_is_an_untitled_page_of_its_agent() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Coach", "").unwrap();
        let made = new_skill(&ws, &id).unwrap();
        let skill = ws.read_skill(&id, &made).unwrap();
        assert_eq!((skill.title.as_str(), skill.instructions.as_str()), ("", ""));
        assert_ne!(new_skill(&ws, &id).unwrap(), made);
        assert!(new_skill(&ws, "nobody").is_err());
    }
}
