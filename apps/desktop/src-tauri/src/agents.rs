//! The agents of a space, as the agent panel shows them and talks to them
//! (`docs/agents-design.md`). Their files are the docsync crate's
//! (`docsync::agent`); this is what the window needs of them.

use std::path::PathBuf;
use std::sync::LazyLock;

use docsync::Workspace;
use docsync::agent::AGENT_ICON;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::State;

use crate::ai::skills;
use crate::commands::{self, AppState, CmdResult, Conflict, text};
use crate::{ai, devlog, inbox};

pub mod device;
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
    /// Its skills by title, as the sidebar lists them under it.
    pub skills: Vec<SkillSummary>,
}

/// A skill as the sidebar lists it under its agent, with the pages under
/// it. Its id is its page's.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SkillSummary {
    pub id: String,
    pub title: String,
    pub pages: Vec<SkillPage>,
}

/// A page under a skill (`docsync::skills`), for what its steps point to.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SkillPage {
    pub id: String,
    pub title: String,
}

/// An agent as its page shows it: who it is, its skills and its notes.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AgentDetails {
    #[serde(flatten)]
    pub summary: AgentSummary,
    pub skills: Vec<SkillDetails>,
    /// What people told it about its work, as Markdown.
    pub notes: String,
}

/// One of an agent's skills, whole: its label, its steps, the pages under
/// it and its page's files.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SkillDetails {
    pub id: String,
    pub title: String,
    /// Its page's text, as Markdown, as written.
    pub instructions: String,
    /// The pages under it, with their text.
    pub pages: Vec<SkillPageText>,
    /// Its page's files: templates, pictures.
    pub files: Vec<SkillFile>,
}

/// A page under a skill, whole.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SkillPageText {
    #[serde(flatten)]
    pub page: SkillPage,
    pub text: String,
}

/// A file of a skill's page, by its name in the page's `assets/`; `text` is
/// null when it isn't text, or too long to show.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SkillFile {
    pub path: String,
    pub text: Option<String>,
}

/// What a person changes on an agent's page. The line on what it does
/// isn't one: the AI writes it (`summary.rs`).
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Field {
    Name,
    Icon,
}

/// What saving a skill's instructions or the notes did, as `write_page`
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
                conflicts: commands::conflicts_in(body),
            },
            docsync::PageWrite::Merged { body, .. } => Self::Merged {
                page: Text {
                    conflicts: commands::conflicts_in(&body),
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

/// The space's agents, by name. One whose manifest can't be read is left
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
    let mut skills: Vec<SkillSummary> = ws
        .list_skills(&agent.id)
        .unwrap_or_default()
        .into_iter()
        .map(|skill| SkillSummary {
            pages: pages(ws, &skill.id),
            id: skill.id,
            title: skill.title,
        })
        .collect();
    skills.sort_by_key(|skill| skill.title.to_lowercase());
    AgentSummary {
        skills,
        name: name(&agent),
        id: agent.id,
        description: agent.description,
        icon: agent.icon,
    }
}

/// The pages under skill `skill`.
fn pages(ws: &Workspace, skill: &str) -> Vec<SkillPage> {
    ws.skill_pages(skill)
        .unwrap_or_default()
        .into_iter()
        .map(|page| SkillPage {
            id: page.id,
            title: page.title,
        })
        .collect()
}

/// A skill's file longer than this isn't read for showing.
const SHOWN_FILE_LIMIT: u64 = 256 * 1024;

/// The files of skill `skill`'s page, by name, with the text of those
/// that are text.
fn files(ws: &Workspace, skill: &str) -> Vec<SkillFile> {
    let Ok(entries) = std::fs::read_dir(ws.page_assets_dir(skill)) else {
        return Vec::new();
    };
    let mut files: Vec<SkillFile> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|entry| {
            let path = entry.file_name().into_string().ok()?;
            let small = entry.metadata().is_ok_and(|m| m.len() <= SHOWN_FILE_LIMIT);
            let text = small
                .then(|| std::fs::read(entry.path()).ok())
                .flatten()
                .and_then(|bytes| String::from_utf8(bytes).ok())
                .filter(|text| !text.contains('\0'));
            Some(SkillFile { path, text })
        })
        .collect();
    files.sort_by(|a, b| a.path.cmp(&b.path));
    files
}

/// The agent `id`, if the space has it. The id comes from the window, so it
/// must be one of the space's before it names a folder.
pub(crate) fn read(ws: &Workspace, id: &str) -> Option<docsync::agent::Agent> {
    if !ws.list_agents().ok()?.iter().any(|agent| agent == id) {
        return None;
    }
    ws.read_agent(id).ok()
}

/// The agent `id`, for its page; `None` when the space has no such agent.
pub fn details(ws: &Workspace, id: &str) -> Option<AgentDetails> {
    let agent = read(ws, id)?;
    let skills = ws
        .list_skills(id)
        .unwrap_or_default()
        .into_iter()
        .map(|skill| {
            let pages = pages(ws, &skill.id);
            let files = files(ws, &skill.id);
            SkillDetails {
                pages: pages
                    .into_iter()
                    .filter_map(|page| {
                        let text = ws.read_body(&page.id).ok()?;
                        Some(SkillPageText { page, text })
                    })
                    .collect(),
                files,
                instructions: skill.instructions,
                id: skill.id,
                title: skill.title,
            }
        })
        .collect();
    Some(AgentDetails {
        summary: summary(ws, agent),
        skills,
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
/// its skills, its notes and its items in the Inbox, with the rules every
/// agent answers by, how it changes itself and how it reports. `None` when
/// the space has no such agent.
pub fn instructions(ws: &Workspace, id: &str) -> Option<String> {
    let agent = read(ws, id)?;
    let mut text = format!(
        "You are “{}”, an agent in Sawmill, an app where a team keeps its pages and databases.",
        name(&agent)
    );
    if !agent.description.is_empty() {
        text.push_str(&format!(" What you do: {}", agent.description));
    }
    for skill in [skills::WORKING, skills::SKILLS, skills::INBOX] {
        text.push_str(&format!("\n\n{}", skill.instructions()));
    }
    text.push_str(&format!(
        "\n\n{}",
        ai::device::instructions(&device::on_device(ws, id))
    ));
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
            let pages = pages(ws, &skill.id);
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
    if let Some(items) = inbox::open_items(ws, id) {
        text.push_str(&format!("\n\n{items}"));
    }
    Some(text)
}

/// The agents of the space, for the agent panel's picker.
#[tauri::command]
pub async fn agent_list(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<Vec<AgentSummary>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("agent_list", move || Ok(list(&Workspace::new(&root)))).await
}

/// The agent `id` of the space, for its page.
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

/// Change agent `id`'s name or icon by hand. A name can't be emptied; an
/// empty icon is removed.
pub fn set(ws: &Workspace, id: &str, field: Field, value: Option<&str>) -> CmdResult<()> {
    read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    let value = value.map(str::trim).filter(|v| !v.is_empty());
    let (key, value) = match field {
        Field::Name => ("name", Some(value.ok_or("The agent needs a name.")?)),
        Field::Icon => {
            if let Some(icon) = value {
                commands::check_icon(icon)?;
            }
            (AGENT_ICON, value)
        }
    };
    ws.set_agent_field(id, key, value.map(Value::from)).map_err(text)
}

/// Change the agent `id`'s name or icon; null removes the icon.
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

/// Save the steps of skill `skill` of agent `id`, edited by hand from
/// `base`; merged with what changed on disk meanwhile, as a page is.
#[tauri::command]
pub async fn agent_write_skill(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
    base: String,
    body: String,
) -> CmdResult<TextWrite> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_write_skill", move || {
        let write = write_skill_text(&engine, &id, &skill, &skill, &base, &body)?;
        devlog::debug(
            "save",
            format!("Agent {id}: wrote skill {skill} ({} chars)", body.len()),
        );
        edited();
        Ok(write)
    })
    .await
}

/// Write the text of `page`, skill `skill` of agent `id` or a page under
/// it, as a page's is written; `Gone` when it's no longer that.
fn write_skill_text(
    engine: &docsync::SyncEngine,
    id: &str,
    skill: &str,
    page: &str,
    base: &str,
    body: &str,
) -> CmdResult<TextWrite> {
    let ws = Workspace::new(engine.root());
    if ws.skill_of(page).map_err(text)? != Some((id.to_string(), skill.to_string())) {
        return Ok(TextWrite::Gone);
    }
    let write = engine.write_page_body(page, base, body).map_err(text)?;
    Ok(TextWrite::from(write, body))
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

/// Save the page `page` under skill `skill` of agent `id`, edited by hand
/// from `base`; merged with what changed on disk meanwhile, as a page is.
#[tauri::command]
pub async fn agent_write_skill_page(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
    page: String,
    base: String,
    body: String,
) -> CmdResult<TextWrite> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_write_skill_page", move || {
        let write = write_skill_text(&engine, &id, &skill, &page, &base, &body)?;
        devlog::debug(
            "save",
            format!(
                "Agent {id}: wrote page {page} of skill {skill} ({} chars)",
                body.len()
            ),
        );
        edited();
        Ok(write)
    })
    .await
}

/// Give skill `skill` of agent `id` a new title, as its button says it.
pub fn set_skill_title(ws: &Workspace, id: &str, skill: &str, title: &str) -> CmdResult<()> {
    read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    let title = title.trim();
    if title.is_empty() {
        return Err("The skill needs a title.".into());
    }
    ws.read_skill(id, skill).map_err(text)?;
    ws.set_title(skill, title).map_err(text)
}

#[tauri::command]
pub async fn agent_set_skill_title(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
    title: String,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_set_skill_title", move || {
        set_skill_title(&Workspace::new(engine.root()), &id, &skill, &title)?;
        edited();
        Ok(())
    })
    .await
}

/// Make a skill for agent `id`, titled `title`, with no steps yet; returns
/// its id.
pub fn new_skill(ws: &Workspace, id: &str, title: &str) -> CmdResult<String> {
    read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    let title = title.trim();
    if title.is_empty() {
        return Err("The skill needs a title.".into());
    }
    ws.create_skill(id, title, "").map_err(text)
}

/// Make a page under skill `skill` of agent `id`, titled `title`, with no
/// text yet; returns its id.
pub fn new_skill_page(ws: &Workspace, id: &str, skill: &str, title: &str) -> CmdResult<String> {
    read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    let title = title.trim();
    if title.is_empty() {
        return Err("The page needs a title.".into());
    }
    ws.read_skill(id, skill)
        .map_err(|_| "This skill isn't in the workspace any more.")?;
    ws.create_page(title, Some(skill)).map_err(text)
}

/// A new page under skill `skill` of agent `id` ("+" beside the skill in
/// the sidebar).
#[tauri::command]
pub async fn agent_new_skill_page(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
    title: String,
) -> CmdResult<String> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_new_skill_page", move || {
        let page = new_skill_page(&Workspace::new(engine.root()), &id, &skill, &title)?;
        devlog::debug("app", format!("Agent {id}: made page {page} under skill {skill}"));
        edited();
        Ok(page)
    })
    .await
}

/// A new skill for agent `id` ("+" beside it in the sidebar).
#[tauri::command]
pub async fn agent_new_skill(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    title: String,
) -> CmdResult<String> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_new_skill", move || {
        let skill = new_skill(&Workspace::new(engine.root()), &id, &title)?;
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

/// Delete skill `skill` of agent `id`, to the Trash, with the pages under
/// it.
#[tauri::command]
pub async fn agent_delete_skill(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_delete_skill", move || {
        crate::trash::move_to_trash(&engine, "Move a skill to the Trash", |ws| {
            ws.read_skill(&id, &skill).map_err(text)?;
            crate::tree::delete(ws, &skill)
        })?;
        devlog::info("app", format!("Agent {id}: moved skill {skill} to the Trash"));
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
        for skill in [skills::WORKING, skills::SKILLS, skills::INBOX] {
            assert!(plain.contains(skill.instructions()));
        }
        // Read when the work calls for them.
        assert!(plain.contains("\n- sawmill/scripts: ") && plain.contains("\n- sawmill/tidy: "));
        assert!(!plain.contains(skills::SCRIPTS.instructions()));
        assert!(plain.contains(&format!("agents/{id}/scripts, which is part of the space")));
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
        assert!(instructions(&ws, &id).unwrap().contains("<item name=\"hook\">"));
    }

    #[test]
    fn an_agents_page_has_its_skills_and_notes() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("", "Helps write video scripts.").unwrap();
        let skill = ws
            .create_skill(&id, "Check the hook", "Read the first lines.")
            .unwrap();
        ws.add_note(&id, "Keep it short.").unwrap();
        let openings = ws.create_page("Openings", Some(&skill)).unwrap();
        ws.write_body(&openings, "Ask a question.").unwrap();
        ws.add_page_asset(&skill, "words.txt", b"hook").unwrap();
        let agent = details(&ws, &id).unwrap();
        assert_eq!(agent.summary.name, "Untitled agent");
        assert_eq!(agent.summary.description, "Helps write video scripts.");
        assert_eq!(
            agent.skills,
            [SkillDetails {
                id: skill.clone(),
                title: "Check the hook".into(),
                instructions: "Read the first lines.".into(),
                pages: vec![SkillPageText {
                    page: SkillPage {
                        id: openings.clone(),
                        title: "Openings".into(),
                    },
                    text: "Ask a question.".into(),
                }],
                files: vec![SkillFile {
                    path: "words.txt".into(),
                    text: Some("hook".into()),
                }],
            }]
        );
        assert_eq!(agent.notes, "- Keep it short.\n");
        assert_eq!(
            list(&ws)[0].skills[0].pages,
            [SkillPage {
                id: openings,
                title: "Openings".into(),
            }]
        );
    }

    #[test]
    fn only_the_spaces_own_agents_answer() {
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
    }

    #[test]
    fn a_skill_gets_a_new_title_by_hand() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Email", "").unwrap();
        let reply = ws.create_skill(&id, "Reply", "Write back.\n").unwrap();
        let page = ws.create_page("Plans", None).unwrap();
        set_skill_title(&ws, &id, &reply, " Answer an email ").unwrap();
        let skill = ws.read_skill(&id, &reply).unwrap();
        assert_eq!(skill.title, "Answer an email");
        assert_eq!(skill.instructions, "Write back.\n");
        assert!(set_skill_title(&ws, &id, &reply, " ").is_err());
        assert!(set_skill_title(&ws, &id, "gone", "X").is_err());
        assert!(set_skill_title(&ws, &id, &page, "X").is_err(), "not a skill");
        assert!(set_skill_title(&ws, "nobody", &reply, "X").is_err());
    }

    #[test]
    fn the_sidebar_lists_an_agents_skills_by_title() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Email", "").unwrap();
        let triage = ws.create_skill(&id, "Triage the inbox", "").unwrap();
        let reply = ws.create_skill(&id, "Answer an email", "").unwrap();
        let titles: Vec<(String, String)> = list(&ws)[0]
            .skills
            .iter()
            .map(|s| (s.id.clone(), s.title.clone()))
            .collect();
        assert_eq!(
            titles,
            [
                (reply, "Answer an email".into()),
                (triage, "Triage the inbox".into())
            ]
        );
    }

    #[test]
    fn a_new_skill_is_a_page_of_its_agent() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Coach", "").unwrap();
        let made = new_skill(&ws, &id, " Check the hook! ").unwrap();
        let skill = ws.read_skill(&id, &made).unwrap();
        assert_eq!(
            (skill.title.as_str(), skill.instructions.as_str()),
            ("Check the hook!", "")
        );
        assert_ne!(new_skill(&ws, &id, "Check the hook!").unwrap(), made);
        assert!(new_skill(&ws, &id, "  ").is_err());
        assert!(new_skill(&ws, "nobody", "X").is_err());
    }

    #[test]
    fn a_new_page_under_a_skill_is_a_subpage_of_it() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Coach", "").unwrap();
        let skill = new_skill(&ws, &id, "Check the hook").unwrap();
        let page = new_skill_page(&ws, &id, &skill, " Tone guide ").unwrap();
        let pages = ws.skill_pages(&skill).unwrap();
        assert_eq!(
            pages
                .iter()
                .map(|p| (p.id.as_str(), p.title.as_str()))
                .collect::<Vec<_>>(),
            [(page.as_str(), "Tone guide")]
        );
        assert_eq!(ws.read_body(&page).unwrap(), "");
        assert!(new_skill_page(&ws, &id, &skill, " ").is_err());
        assert!(new_skill_page(&ws, &id, "nothing", "X").is_err());
        let other = ws.create_page("Plans", None).unwrap();
        assert!(new_skill_page(&ws, &id, &other, "X").is_err(), "not a skill");
    }
}
