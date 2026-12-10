//! The pages beside a skill: Markdown files in its folder besides its
//! `SKILL.md`, for what the steps point to (a longer reference, examples,
//! a policy). The skill stays short, and the agent reads a page when the
//! work needs it (`docs/agents-design.md`, "Built-in skills").
//!
//! ```text
//! agents/<agent>/skills/<skill>/SKILL.md            the steps
//! agents/<agent>/skills/<skill>/pricing.md          a page beside it
//! agents/<agent>/skills/<skill>/reference/tone.md   and one in a folder
//! ```
//!
//! A page's title is its file's name made readable ("Pricing"), so the
//! file stays a plain Markdown file that other harnesses read as it is.

use std::fs;
use std::path::PathBuf;

use crate::agent::{AGENT_SKILLS, SKILL_FILE, is_skill_id, readable};
use crate::error::IoContext;
use crate::workspace::Workspace;
use crate::{Error, Result};

/// A page beside a skill.
#[derive(Debug, Clone, PartialEq)]
pub struct SkillPage {
    /// Its path in the skill's folder, with `/` between folders.
    pub path: String,
    /// Its file's name made readable: `reference/tone.md` is "Tone".
    pub title: String,
}

impl SkillPage {
    /// The page at `path`, titled from its file's name.
    pub fn at(path: String) -> SkillPage {
        let name = path.rsplit('/').next().unwrap_or(&path);
        let stem = name.strip_suffix(".md").unwrap_or(name);
        SkillPage {
            title: readable(stem),
            path,
        }
    }
}

/// Whether `path` can name a new page beside a skill: folders and a file
/// named as a skill is (lowercase letters, digits, single hyphens), the
/// file ending in `.md`, such as `reference/tone.md`. Never `SKILL.md`,
/// and never outside the skill's folder.
pub fn is_new_page_path(path: &str) -> bool {
    let Some(file) = path.strip_suffix(".md") else {
        return false;
    };
    file.split('/').all(is_skill_id)
}

impl Workspace {
    /// The pages beside skill `skill` of `agent`, by path. Pages written
    /// elsewhere keep their names (`REFERENCE.md`); hidden files and what
    /// a symlink leads to are left out, as in [`Workspace::skill_files`].
    pub fn list_skill_pages(&self, agent: &str, skill: &str) -> Result<Vec<SkillPage>> {
        Ok(self
            .skill_files(agent, skill)?
            .into_iter()
            .filter(|file| file.path.ends_with(".md") && file.path != SKILL_FILE)
            .map(|file| SkillPage::at(file.path))
            .collect())
    }

    /// The text of the page `page` beside a skill, as written.
    pub fn read_skill_page(&self, agent: &str, skill: &str, page: &str) -> Result<String> {
        let path = self.existing_page(agent, skill, page)?;
        fs::read_to_string(&path).at(&path)
    }

    /// Write the page `page` beside a skill whole: an existing one, or a
    /// new one with a path [`is_new_page_path`] allows. The skill must
    /// exist.
    pub fn write_skill_page(&self, agent: &str, skill: &str, page: &str, text: &str) -> Result<()> {
        let path = match self.existing_page(agent, skill, page) {
            Ok(path) => path,
            Err(_) if is_new_page_path(page) => {
                self.read_skill(agent, skill)?;
                self.skill_dir(agent, skill).join(page)
            }
            Err(e) => return Err(e),
        };
        self.write_file(&path, text.as_bytes())
    }

    /// Where an existing page is: one [`Workspace::list_skill_pages`]
    /// lists, so the path can't lead anywhere else.
    fn existing_page(&self, agent: &str, skill: &str, page: &str) -> Result<PathBuf> {
        let listed = self
            .list_skill_pages(agent, skill)?
            .into_iter()
            .any(|p| p.path == page);
        let path = self.skill_dir(agent, skill).join(page);
        if !listed {
            return Err(Error::InvalidData {
                path: path.display().to_string(),
                message: format!("skill {skill:?} has no page {page:?}"),
            });
        }
        Ok(path)
    }

    fn skill_dir(&self, agent: &str, skill: &str) -> PathBuf {
        self.agent_dir(agent).join(AGENT_SKILLS).join(skill)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::Skill;

    fn with_skill() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let agent = ws.create_agent("Email", "").unwrap();
        let skill = Skill {
            id: "reply".into(),
            title: "Reply".into(),
            description: "".into(),
            instructions: "See [the tone](reference/tone.md).\n".into(),
        };
        ws.write_skill(&agent, &skill).unwrap();
        (dir, ws, agent)
    }

    #[test]
    fn pages_beside_a_skill_are_its_markdown_files() {
        let (_dir, ws, agent) = with_skill();
        ws.write_skill_page(&agent, "reply", "reference/tone.md", "Be kind.\n")
            .unwrap();
        ws.write_skill_page(&agent, "reply", "pricing-rules.md", "Ask first.\n")
            .unwrap();
        let dir = ws.skill_dir(&agent, "reply");
        fs::write(dir.join("logo.png"), [0u8, 159]).unwrap();
        fs::write(dir.join("REFERENCE.md"), "From elsewhere.").unwrap();
        fs::write(dir.join(".hidden.md"), "x").unwrap();

        let pages = ws.list_skill_pages(&agent, "reply").unwrap();
        let listed: Vec<(&str, &str)> = pages
            .iter()
            .map(|p| (p.path.as_str(), p.title.as_str()))
            .collect();
        assert_eq!(
            listed,
            [
                ("REFERENCE.md", "REFERENCE"),
                ("pricing-rules.md", "Pricing rules"),
                ("reference/tone.md", "Tone"),
            ]
        );
        assert_eq!(
            ws.read_skill_page(&agent, "reply", "reference/tone.md").unwrap(),
            "Be kind.\n"
        );
        // One written elsewhere can be changed under its own name.
        ws.write_skill_page(&agent, "reply", "REFERENCE.md", "Changed.")
            .unwrap();
        assert_eq!(
            ws.read_skill_page(&agent, "reply", "REFERENCE.md").unwrap(),
            "Changed."
        );
    }

    #[test]
    fn a_page_stays_in_its_skills_folder() {
        let (_dir, ws, agent) = with_skill();
        for page in [
            "SKILL.md",
            "../notes.md",
            "../../agent.json",
            "/tmp/x.md",
            "a//b.md",
            "Tone.md",
            "tone.txt",
            ".tone.md",
            "logo.png",
        ] {
            assert!(ws.write_skill_page(&agent, "reply", page, "x").is_err(), "{page}");
            assert!(ws.read_skill_page(&agent, "reply", page).is_err(), "{page}");
        }
        assert!(ws.write_skill_page(&agent, "gone", "tone.md", "x").is_err());
        assert!(ws.write_skill_page(&agent, "../..", "tone.md", "x").is_err());
        assert!(
            ws.read_skill(&agent, "reply")
                .unwrap()
                .instructions
                .contains("tone")
        );
    }
}
