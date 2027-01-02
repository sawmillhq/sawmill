//! The built-in skills: how every agent works in Sawmill, Sawyer included
//! (`docs/agents-design.md`, "Built-in skills"). They are Agent Skills
//! files in `skills/`, built into the app, always on and never shown to
//! people. A project's own skills are in its folder (`docsync::project`).

/// A built-in skill: its `SKILL.md`, as written.
pub struct Builtin {
    file: &'static str,
}

macro_rules! builtin {
    ($id:literal) => {
        Builtin {
            file: include_str!(concat!("../../skills/", $id, "/SKILL.md")),
        }
    };
}

/// The workspace and the rules for a page's text, with the MCP server.
pub const SAWMILL: Builtin = builtin!("sawmill");
/// How to answer the person, for everyone who talks with them.
pub const WORKING: Builtin = builtin!("working");
/// How an agent reports in the Inbox.
pub const INBOX: Builtin = builtin!("inbox");
/// How an agent works on a task, keeps its checklist and says it's done.
pub const TASKS: Builtin = builtin!("tasks");
/// How an agent changes itself, and follows what its skills link to.
pub const SKILLS: Builtin = builtin!("skills");
/// How Sawyer makes a new project with the person.
pub const MAKING_PROJECTS: Builtin = builtin!("making-projects");
/// How an agent writes and keeps its code: read when it does.
pub const SCRIPTS: Builtin = builtin!("scripts");
/// How an agent looks over its own skills, notes and scripts: read when asked.
pub const TIDY: Builtin = builtin!("tidy");

#[cfg(test)]
const ALL: [Builtin; 8] = [
    SAWMILL,
    WORKING,
    INBOX,
    TASKS,
    SKILLS,
    MAKING_PROJECTS,
    SCRIPTS,
    TIDY,
];

/// The built-in skills read when the work needs them, by the id `read_skill`
/// takes: `sawmill/<name>`. A project's own skill can't have a `/` in its id.
pub const ON_DEMAND: [(&str, Builtin); 3] = [
    ("sawmill/scripts", SCRIPTS),
    ("sawmill/tidy", TIDY),
    ("sawmill/skills", SKILLS),
];

/// The built-in skill `read_skill` reads as `id`, if it's one.
pub fn on_demand(id: &str) -> Option<&'static Builtin> {
    ON_DEMAND
        .iter()
        .find(|(name, _)| *name == id)
        .map(|(_, skill)| skill)
}

/// A list of `skills`, by the id `read_skill` takes and what each is for,
/// for the prompt.
pub fn listed(skills: &[&str]) -> String {
    let mut text = String::from(
        "There's more you know how to do, to read with read_skill (its id) when the work calls for it:",
    );
    for id in skills {
        if let Some(skill) = on_demand(id) {
            text.push_str(&format!("\n- {id}: {}", skill.description()));
        }
    }
    text
}

impl Builtin {
    /// Its front matter, between the `---` lines at the top.
    fn front_matter(&self) -> &'static str {
        self.split().0
    }

    /// What it's for and when to use it, from its front matter.
    pub fn description(&self) -> &'static str {
        self.front_matter()
            .lines()
            .find_map(|line| line.strip_prefix("description: "))
            .unwrap_or_default()
    }

    /// What the AI follows: the file without its front matter.
    pub fn instructions(&self) -> &'static str {
        self.split().1.trim()
    }

    fn split(&self) -> (&'static str, &'static str) {
        self.file
            .strip_prefix("---\n")
            .and_then(|rest| rest.split_once("\n---\n"))
            .unwrap_or(("", self.file))
    }
}

#[cfg(test)]
mod tests {
    use std::path::Path;

    use super::*;

    fn field<'a>(skill: &'a Builtin, key: &str) -> Option<&'a str> {
        skill
            .front_matter()
            .lines()
            .find_map(|line| line.strip_prefix(key)?.strip_prefix(": "))
    }

    /// Each is a valid skill in the open format (agentskills.io), named
    /// after its folder, so the files also work outside the app.
    #[test]
    fn every_builtin_is_an_agent_skill() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("skills");
        for skill in ALL {
            let name = field(&skill, "name").unwrap();
            let file = std::fs::read_to_string(root.join(name).join("SKILL.md")).unwrap();
            assert_eq!(file, skill.file, "{name}");
            let description = field(&skill, "description").unwrap_or_default();
            assert!(
                !description.is_empty() && description.chars().count() <= 1024,
                "{name}"
            );
            assert!(!skill.instructions().is_empty(), "{name}");
            assert!(!skill.instructions().starts_with("---"), "{name}");
        }
    }

    #[test]
    fn the_skills_read_when_needed_are_listed_with_what_they_are_for() {
        assert!(on_demand("sawmill/scripts").is_some());
        assert!(on_demand("scripts").is_none());
        let list = listed(&["sawmill/scripts", "sawmill/tidy"]);
        assert!(list.contains(&format!("\n- sawmill/scripts: {}", SCRIPTS.description())));
        assert!(list.contains("\n- sawmill/tidy: How to look over"));
        assert!(!list.contains("sawmill/skills"));
    }

    /// The folder holds every built-in skill and nothing else, so a new
    /// one can't be left out.
    #[test]
    fn every_folder_is_a_builtin() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("skills");
        let mut folders: Vec<String> = std::fs::read_dir(root)
            .unwrap()
            .map(|entry| entry.unwrap())
            .filter(|entry| entry.file_type().unwrap().is_dir())
            .map(|entry| entry.file_name().to_string_lossy().into_owned())
            .collect();
        folders.sort();
        let mut names: Vec<&str> = ALL.iter().filter_map(|skill| field(skill, "name")).collect();
        names.sort();
        assert_eq!(folders, names);
    }
}
