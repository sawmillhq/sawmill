//! An agent's skills: ordinary pages that name it (`docs/agents-design.md`,
//! "Skills"), as its tables are databases that do.
//!
//! ```text
//! pages/<skill>/meta.json   {"name": "Check the hook", "agent": "<agent>", "parent": null, ...}
//! pages/<skill>/page.md     the steps
//! pages/<other>/meta.json   a page under it: {"parent": "<skill>", ...}
//! ```
//!
//! Only the page that names the agent is a skill; the pages under it hold
//! what its steps point to and belong to the agent through it. A page that
//! names an agent the space doesn't have is an ordinary page: an agent
//! deleted on one device while its skill changed on another leaves it so,
//! and nothing is lost.
//!
//! Before workspace format 4 a skill was a `SKILL.md` in the agent's
//! folder; [`Workspace::move_skills_into_pages`] moves those.

use std::collections::{HashMap, HashSet};

use serde_json::{Map, Value, json};

use crate::layout::{CONFLICT_COPY_MARKER, PAGE_META, PROJECTS_DIR};
use crate::workspace::{PAGE_NAME, Workspace, new_id, page_name};
use crate::{Error, Result};

/// The field of a page's meta.json that makes it a project's skill, and
/// of a database's schema.json that makes it a project's own table.
pub const PAGE_PROJECT: &str = "project";
/// What that field was called before workspace format 7. See
/// [`Workspace::move_agents_to_projects`].
pub const LEGACY_PAGE_AGENT: &str = "agent";

/// The agent a page names in its meta.json, if any.
pub fn page_agent(meta: &Value) -> Option<&str> {
    project_of(meta)
}

/// The project a page's meta.json or a database's schema.json names, if
/// any: also as one from before workspace format 7 names it, which is how
/// the history has them, and a file that arrives from a device still on
/// that format.
pub(crate) fn project_of(fields: &Value) -> Option<&str> {
    fields[PAGE_PROJECT]
        .as_str()
        .or_else(|| fields[LEGACY_PAGE_AGENT].as_str())
        .filter(|project| !project.is_empty())
}

/// One job an agent can do: a page that names it.
#[derive(Debug, Clone, PartialEq)]
pub struct Skill {
    /// The page's id, which never changes, so a schedule that names the
    /// skill keeps working.
    pub id: String,
    /// The page's name: the label on its button, in the sidebar and the
    /// Inbox.
    pub title: String,
    /// The steps: the page's text.
    pub instructions: String,
}

/// A page under a skill, for what its steps point to.
#[derive(Debug, Clone, PartialEq)]
pub struct SkillPage {
    pub id: String,
    pub title: String,
}

/// Every page's parent and agent, read once, to walk the tree.
struct Tree {
    pages: HashMap<String, Node>,
    /// The pages under each page, in the order the sidebar shows them.
    children: HashMap<String, Vec<String>>,
}

struct Node {
    parent: Option<String>,
    agent: Option<String>,
    title: String,
    position: Option<f64>,
}

impl Tree {
    fn read(ws: &Workspace) -> Result<Tree> {
        let mut pages = HashMap::new();
        for id in ws.list_pages()? {
            let meta = ws.read_page_meta(&id).unwrap_or_default();
            pages.insert(
                id,
                Node {
                    parent: meta["parent"].as_str().map(str::to_string),
                    agent: page_agent(&meta).map(str::to_string),
                    title: page_name(&meta).to_string(),
                    position: meta["position"].as_f64().filter(|p| p.is_finite()),
                },
            );
        }
        let mut children: HashMap<String, Vec<String>> = HashMap::new();
        for (page, node) in &pages {
            if let Some(parent) = &node.parent {
                children.entry(parent.clone()).or_default().push(page.clone());
            }
        }
        for list in children.values_mut() {
            list.sort_by(|a, b| {
                let (a, b) = (&pages[a], &pages[b]);
                let position = |n: &Node| n.position.unwrap_or(f64::INFINITY);
                position(a)
                    .total_cmp(&position(b))
                    .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
            });
        }
        Ok(Tree { pages, children })
    }

    /// The pages under `id`, at any depth, each before the pages under it,
    /// and in the order the sidebar shows them.
    fn under(&self, id: &str) -> Vec<String> {
        let below = |page: &str| self.children.get(page).into_iter().flatten().rev();
        let mut out = Vec::new();
        let mut seen = HashSet::from([id]);
        let mut stack: Vec<&str> = below(id).map(String::as_str).collect();
        while let Some(page) = stack.pop() {
            if !seen.insert(page) {
                continue;
            }
            out.push(page.to_string());
            stack.extend(below(page).map(String::as_str));
        }
        out
    }
}

impl Workspace {
    /// The agent's skills, by title.
    pub fn list_skills(&self, agent: &str) -> Result<Vec<Skill>> {
        let mut skills = Vec::new();
        for id in self.list_pages()? {
            let Ok(meta) = self.read_page_meta(&id) else {
                continue;
            };
            if page_agent(&meta) == Some(agent) {
                skills.push(Skill {
                    title: page_name(&meta).to_string(),
                    instructions: self.read_body(&id).unwrap_or_default(),
                    id,
                });
            }
        }
        skills.sort_by(|a, b| (a.title.to_lowercase(), &a.id).cmp(&(b.title.to_lowercase(), &b.id)));
        Ok(skills)
    }

    /// The skill `id` of `agent`; an error when there's no such page, or it
    /// isn't that agent's skill.
    pub fn read_skill(&self, agent: &str, id: &str) -> Result<Skill> {
        let meta = self
            .read_page_meta(id)
            .ok()
            .filter(|meta| page_agent(meta) == Some(agent));
        let Some(meta) = meta else {
            return Err(Error::InvalidData {
                path: format!("pages/{id}"),
                message: format!("agent {agent:?} has no skill {id:?}"),
            });
        };
        Ok(Skill {
            id: id.to_string(),
            title: page_name(&meta).to_string(),
            instructions: self.read_body(id).unwrap_or_default(),
        })
    }

    /// Make a skill for `agent`: a page that names it. Returns its id.
    pub fn create_skill(&self, agent: &str, title: &str, instructions: &str) -> Result<String> {
        if !self.agent_exists(agent) {
            return Err(Error::InvalidData {
                path: format!("{PROJECTS_DIR}/{agent}"),
                message: format!("there's no agent {agent:?}"),
            });
        }
        let id = new_id();
        let meta = json!({ "id": id, PAGE_NAME: title, "parent": null, PAGE_PROJECT: agent });
        self.write_json(&self.page_dir(&id)?.join(PAGE_META), &meta)?;
        self.write_body(&id, instructions)?;
        Ok(id)
    }

    /// The pages under skill `skill`, at any depth, in the sidebar's order.
    pub fn skill_pages(&self, skill: &str) -> Result<Vec<SkillPage>> {
        let tree = Tree::read(self)?;
        Ok(tree
            .under(skill)
            .into_iter()
            .map(|id| SkillPage {
                title: tree.pages[&id].title.clone(),
                id,
            })
            .collect())
    }

    /// The skill page `page` is or is under, as `(agent, skill)`; `None`
    /// for a page that isn't an agent's.
    /// The nearest page up from it that names an agent the space has.
    pub fn skill_of(&self, page: &str) -> Result<Option<(String, String)>> {
        // Only the pages `list_pages` gives: a parent that names anything
        // else ends the walk.
        let listed = |id: &str| {
            !id.is_empty()
                && !id.starts_with('.')
                && !id.contains(['/', '\\'])
                && !id.contains(CONFLICT_COPY_MARKER)
        };
        let mut seen = HashSet::new();
        let mut at = page.to_string();
        while listed(&at) && seen.insert(at.clone()) {
            let Ok(meta) = self.read_page_meta(&at) else {
                break;
            };
            if let Some(agent) = page_agent(&meta).filter(|agent| self.agent_exists(agent)) {
                return Ok(Some((agent.to_string(), at)));
            }
            match meta["parent"].as_str() {
                Some(parent) => at = parent.to_string(),
                None => break,
            }
        }
        Ok(None)
    }

    /// The agent's skills with the pages under them: what goes to the
    /// Trash with it.
    pub(crate) fn agent_pages(&self, agent: &str) -> Result<Vec<String>> {
        let tree = Tree::read(self)?;
        let mut pages = Vec::new();
        let mut skills: Vec<&String> = tree
            .pages
            .iter()
            .filter(|(_, node)| node.agent.as_deref() == Some(agent))
            .map(|(id, _)| id)
            .collect();
        skills.sort();
        for skill in skills {
            pages.push(skill.clone());
            pages.extend(tree.under(skill));
        }
        Ok(pages)
    }

    /// Make page `id` the skill of `agent`, or an ordinary page with
    /// `None`.
    pub fn set_page_agent(&self, id: &str, agent: Option<&str>) -> Result<()> {
        self.update_json(
            &self.page_dir(id)?.join(PAGE_META),
            |meta: &mut Map<String, Value>| {
                match agent {
                    Some(agent) => meta.insert(PAGE_PROJECT.into(), agent.into()),
                    None => meta.remove(PAGE_PROJECT),
                };
            },
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_agent() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let agent = ws.create_agent("Email", "").unwrap();
        (dir, ws, agent)
    }

    #[test]
    fn a_skill_is_a_page_that_names_its_agent() {
        let (_dir, ws, agent) = with_agent();
        let other = ws.create_agent("Video", "").unwrap();
        let sort = ws.create_skill(&agent, "Sort", "File it.\n").unwrap();
        let reply = ws.create_skill(&agent, "Reply", "Write back.\n").unwrap();
        ws.create_skill(&other, "Cut", "").unwrap();
        ws.create_page("Plans", None).unwrap();

        let skills = ws.list_skills(&agent).unwrap();
        let titles: Vec<&str> = skills.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Reply", "Sort"]);
        assert_eq!(skills[0].id, reply);
        assert_eq!(ws.read_skill(&agent, &sort).unwrap().instructions, "File it.\n");
        assert!(ws.read_skill(&other, &sort).is_err());
        assert!(ws.create_skill("gone", "Lost", "").is_err());
    }

    #[test]
    fn the_pages_under_a_skill_belong_to_its_agent() {
        let (_dir, ws, agent) = with_agent();
        let skill = ws.create_skill(&agent, "Reply", "").unwrap();
        let tone = ws.create_page("Tone", Some(&skill)).unwrap();
        let examples = ws.create_page("Examples", Some(&skill)).unwrap();
        let deeper = ws.create_page("Openings", Some(&tone)).unwrap();
        let plans = ws.create_page("Plans", None).unwrap();

        let under: Vec<(String, String)> = ws
            .skill_pages(&skill)
            .unwrap()
            .into_iter()
            .map(|p| (p.title, p.id))
            .collect();
        assert_eq!(
            under,
            [
                ("Examples".to_string(), examples.clone()),
                ("Tone".to_string(), tone.clone()),
                ("Openings".to_string(), deeper.clone()),
            ]
        );
        for page in [&skill, &tone, &deeper] {
            assert_eq!(ws.skill_of(page).unwrap(), Some((agent.clone(), skill.clone())));
        }
        assert_eq!(ws.skill_of(&plans).unwrap(), None);
        let mut all = ws.agent_pages(&agent).unwrap();
        all.sort();
        let mut expected = vec![skill, tone, examples, deeper];
        expected.sort();
        assert_eq!(all, expected);
    }

    #[test]
    fn a_skill_whose_agent_is_gone_is_an_ordinary_page() {
        let (_dir, ws, agent) = with_agent();
        let skill = ws.create_skill(&agent, "Reply", "").unwrap();
        ws.delete_agent(&agent).unwrap();
        // delete_agent takes its skills along; one that came back alone stays a page.
        assert!(!ws.page_exists(&skill));
        let page = ws.create_page("Reply", None).unwrap();
        ws.set_page_agent(&page, Some(&agent)).unwrap();
        assert_eq!(ws.skill_of(&page).unwrap(), None);
        ws.set_page_agent(&page, None).unwrap();
        assert_eq!(page_agent(&ws.read_page_meta(&page).unwrap()), None);
    }

    #[test]
    fn only_pages_are_followed_up_to_a_skill() {
        let (_dir, ws, agent) = with_agent();
        let skill = ws.create_skill(&agent, "Reply", "").unwrap();
        let set_parent = |page: &str, parent: &str| {
            ws.update_json(
                &ws.page_dir(page).unwrap().join(PAGE_META),
                |meta: &mut Map<String, Value>| {
                    meta.insert("parent".into(), parent.into());
                },
            )
            .unwrap();
        };
        // A hand-edited parent that is a path, not a page's id.
        let page = ws.create_page("Tone", None).unwrap();
        set_parent(&page, &format!("../pages/{skill}"));
        assert_eq!(ws.skill_of(&page).unwrap(), None);
        // Pages that are each other's parents.
        let (a, b) = (
            ws.create_page("A", None).unwrap(),
            ws.create_page("B", None).unwrap(),
        );
        set_parent(&a, &b);
        set_parent(&b, &a);
        assert_eq!(ws.skill_of(&a).unwrap(), None);
    }
}
