//! Moving skills out of their projects' folders into pages (workspace format
//! 4, `docs/agents-design.md`, "Moving what exists"). The folders are the
//! projects' by then ([`Workspace::move_agents_to_projects`] comes first):
//!
//! ```text
//! projects/<id>/skills/<skill>/SKILL.md          → pages/<id>/, "project": "<id>"
//! projects/<id>/skills/<skill>/reference/tone.md → pages/<id>/, a page under it
//! projects/<id>/skills/<skill>/template.txt      → pages/<skill's id>/assets/template.txt
//! ```
//!
//! The new pages' ids are worked out from the project's id, the skill's and
//! the file's path, so two devices that move the same space make the same
//! pages, and their work merges. Links to the old files, from anywhere in
//! the space, become links to the pages, and a `schedule` that names a
//! skill names its page.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use percent_encoding::{percent_decode_str, utf8_percent_encode};
use serde_json::{Map, Value, json};

use super::{PAGE_NAME, Workspace, list_ids};
use crate::Result;
use crate::error::IoContext;
use crate::front_matter;
use crate::layout::{self, LEGACY_AGENTS_DIR, PAGE_BODY, PAGE_META, PAGES_DIR, PROJECTS_DIR};
use crate::links::rewrite_addresses;
use crate::project::{PROJECT_MANIFEST, PROJECT_NOTES, PROJECT_SKILLS, SKILL_FILE};
use crate::skills::PAGE_PROJECT;

/// What an old skill's file becomes.
#[derive(Debug, Clone)]
enum Moved {
    /// A page, by id.
    Page(String),
    /// A file of the skill's page: its id and the file's name in its assets.
    Asset(String, String),
}

/// A page made from a skill's file.
struct NewPage {
    id: String,
    /// The old file, from the space's top: where its links start from.
    from: String,
    meta: Value,
    body: String,
}

/// A skill's title and steps from its old `SKILL.md`: the title in
/// `metadata.title`, else its id made readable; the steps are the text
/// after the front matter.
pub(crate) fn legacy_skill(id: &str, markdown: &str) -> (String, String) {
    let (properties, body) = match front_matter::parse(markdown) {
        Some(fm) => (fm.properties, fm.body),
        None => (Map::new(), markdown.to_string()),
    };
    let title = properties
        .get("metadata")
        .and_then(|m| m.get("title"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|t| !t.is_empty())
        .map_or_else(|| readable(id), str::to_string);
    // The blank line after the front matter isn't part of the steps.
    (title, body.trim_start_matches(['\r', '\n']).to_string())
}

/// `check-hook` as "Check hook".
fn readable(id: &str) -> String {
    let words = id.replace(['-', '_'], " ");
    let mut chars = words.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

/// The id of the page made from `path` in skill `skill` of `project`: the
/// same on every device. Twelve letters and digits, as [`super::new_id`]
/// makes them.
fn derived_id(project: &str, skill: &str, path: &str) -> String {
    // FNV-1a: small, and the same everywhere and in every version.
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in format!("skill\0{project}\0{skill}\0{path}").bytes() {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x0100_0000_01b3);
    }
    const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut id = [b'0'; 12];
    for place in id.iter_mut().rev() {
        *place = ALPHABET[(hash % 36) as usize];
        hash /= 36;
    }
    String::from_utf8(id.to_vec()).expect("ascii")
}

/// The files under `dir` by their path in it, `/` between folders. Hidden
/// files and folders are left out, and so is anything a symlink leads to.
fn files_in(dir: &Path, prefix: &str, files: &mut Vec<String>) -> Result<()> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e).at(dir),
    };
    for entry in entries {
        let entry = entry.at(dir)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name.ends_with(layout::TEMP_SUFFIX) {
            continue;
        }
        let path = format!("{prefix}{name}");
        let kind = entry.file_type().at(entry.path())?;
        if kind.is_dir() {
            files_in(&entry.path(), &format!("{path}/"), files)?;
        } else if kind.is_file() {
            files.push(path);
        }
    }
    files.sort();
    Ok(())
}

/// Where `address` leads from a file in `folder` (both from the space's
/// top): its parts, or `None` when it leaves the space.
fn resolve(folder: &str, address: &str) -> Option<String> {
    let address = percent_decode_str(address).decode_utf8().ok()?;
    if address.starts_with('/') {
        return None;
    }
    let mut parts: Vec<&str> = folder.split('/').filter(|p| !p.is_empty()).collect();
    for part in address.split('/') {
        match part {
            ".." => {
                parts.pop()?;
            }
            "" | "." => {}
            part => parts.push(part),
        }
    }
    Some(parts.join("/"))
}

/// The link from a file in `folder` to `to`, both from the space's top,
/// escaped as a Markdown link's address.
fn relative(folder: &str, to: &str) -> String {
    let from: Vec<&str> = folder.split('/').filter(|p| !p.is_empty()).collect();
    let to: Vec<&str> = to.split('/').collect();
    let common = from.iter().zip(&to).take_while(|(a, b)| a == b).count();
    let mut out = "../".repeat(from.len() - common);
    let rest: Vec<String> = to[common..]
        .iter()
        .map(|part| utf8_percent_encode(part, layout::PATH_UNSAFE).to_string())
        .collect();
    out.push_str(&rest.join("/"));
    out
}

fn folder_of(path: &str) -> &str {
    path.rsplit_once('/').map_or("", |(folder, _)| folder)
}

impl Workspace {
    /// Move every skill still in its project's folder into pages (workspace
    /// format 4): see the module's documentation. Returns how many skills
    /// were moved. Safe to run again, and after a crash halfway: a skill's
    /// `SKILL.md` goes last, and a page already there is kept as it is.
    pub fn move_skills_into_pages(&self) -> Result<usize> {
        let mut moved: HashMap<String, Moved> = HashMap::new();
        let mut pages: Vec<NewPage> = Vec::new();
        let mut assets: Vec<(String, String, PathBuf)> = Vec::new();
        let mut done: Vec<(PathBuf, Vec<String>)> = Vec::new();
        let mut schedules: HashMap<String, HashMap<String, String>> = HashMap::new();

        for project in self.list_projects()? {
            let skills_dir = self.project_dir(&project)?.join(PROJECT_SKILLS);
            for skill in list_ids(&skills_dir, Some(SKILL_FILE))? {
                let dir = skills_dir.join(&skill);
                let base = format!("{PROJECTS_DIR}/{project}/{PROJECT_SKILLS}/{skill}");
                let path = dir.join(SKILL_FILE);
                let markdown = fs::read_to_string(&path).at(&path)?;
                let (title, steps) = legacy_skill(&skill, &markdown);
                let id = derived_id(&project, &skill, SKILL_FILE);
                moved.insert(format!("{base}/{SKILL_FILE}"), Moved::Page(id.clone()));
                schedules
                    .entry(project.clone())
                    .or_default()
                    .insert(skill.clone(), id.clone());
                pages.push(NewPage {
                    id: id.clone(),
                    from: format!("{base}/{SKILL_FILE}"),
                    meta: json!({ "id": id, PAGE_NAME: title, "parent": null, PAGE_PROJECT: project }),
                    body: steps,
                });

                let mut files = Vec::new();
                files_in(&dir, "", &mut files)?;
                files.retain(|file| file != SKILL_FILE);
                let mut names = HashSet::new();
                for file in &files {
                    let old = format!("{base}/{file}");
                    if let Some(stem) = file.strip_suffix(".md") {
                        let page = derived_id(&project, &skill, file);
                        let name = stem.rsplit('/').next().unwrap_or(stem);
                        let source = dir.join(file);
                        pages.push(NewPage {
                            id: page.clone(),
                            from: old.clone(),
                            meta: json!({ "id": page, PAGE_NAME: readable(name), "parent": id }),
                            body: fs::read_to_string(&source).at(&source)?,
                        });
                        moved.insert(old, Moved::Page(page));
                    } else {
                        // A file in a folder keeps the folder in its name.
                        let mut name = file.replace('/', "-");
                        let mut n = 2;
                        while !names.insert(name.clone()) {
                            name = format!("{n}-{}", file.replace('/', "-"));
                            n += 1;
                        }
                        assets.push((id.clone(), name.clone(), dir.join(file)));
                        moved.insert(old, Moved::Asset(id.clone(), name));
                    }
                }
                done.push((dir, files));
            }
        }
        if done.is_empty() {
            return Ok(0);
        }

        // Where a link to an old file from a file in `folder` leads now,
        // from the space's top.
        let target = |folder: &str, link: &str| -> Option<String> {
            let path = resolve(folder, link)?;
            let to = moved.get(&path).or_else(|| {
                // Written from elsewhere ("projects/…" from a page's folder,
                // say, or "agents/…" as it was): from its project on.
                let at = path
                    .split('/')
                    .position(|p| p == PROJECTS_DIR || p == LEGACY_AGENTS_DIR)?;
                let mut from_projects: Vec<&str> = path.split('/').skip(at).collect();
                from_projects[0] = PROJECTS_DIR;
                moved.get(&from_projects.join("/"))
            })?;
            Some(match to {
                Moved::Page(id) => format!("{PAGES_DIR}/{id}/{PAGE_BODY}"),
                Moved::Asset(page, name) => format!("{PAGES_DIR}/{page}/{}/{name}", layout::PAGE_ASSETS),
            })
        };

        let new_ids: HashSet<&str> = pages.iter().map(|p| p.id.as_str()).collect();
        // The other pages first: what the new ones point to is written by now.
        for page in self.list_pages()? {
            if new_ids.contains(page.as_str()) {
                continue;
            }
            let Ok(body) = self.read_body(&page) else {
                continue;
            };
            let folder = format!("{PAGES_DIR}/{page}");
            let rewritten = rewrite_addresses(&body, |link| Some(relative(&folder, &target(&folder, link)?)));
            if let Some(body) = rewritten {
                self.write_body(&page, &body)?;
            }
        }
        for project in self.list_projects()? {
            let notes = self.read_notes(&project)?;
            let folder = format!("{PROJECTS_DIR}/{project}");
            let rewritten =
                rewrite_addresses(&notes, |link| Some(relative(&folder, &target(&folder, link)?)));
            if let Some(notes) = rewritten {
                self.write_file(&self.project_dir(&project)?.join(PROJECT_NOTES), notes.as_bytes())?;
            }
            if let Some(ids) = schedules.get(&project) {
                self.rename_scheduled_skills(&project, ids)?;
            }
        }
        for page in &pages {
            if self.page_exists(&page.id) {
                continue;
            }
            // From the old file's folder, to the new page's.
            let old_folder = folder_of(&page.from);
            let new_folder = format!("{PAGES_DIR}/{}", page.id);
            // Anything else it pointed to stays where it was.
            let body = rewrite_addresses(&page.body, |link| {
                if link.is_empty() {
                    return None;
                }
                let to = target(old_folder, link).or_else(|| resolve(old_folder, link))?;
                Some(relative(&new_folder, &to)).filter(|new| new != link)
            })
            .unwrap_or_else(|| page.body.clone());
            let dir = self.page_dir(&page.id)?;
            self.write_file(&dir.join(PAGE_BODY), body.as_bytes())?;
            self.write_json(&dir.join(PAGE_META), &page.meta)?;
        }
        for (page, name, source) in &assets {
            let target = self.page_assets_dir(page)?.join(name);
            if !target.exists() {
                let bytes = fs::read(source).at(source)?;
                self.write_file(&target, &bytes)?;
            }
        }

        // The old files go, the skill's own last.
        for (dir, files) in &done {
            for file in files {
                let path = dir.join(file);
                fs::remove_file(&path).at(&path)?;
            }
            let path = dir.join(SKILL_FILE);
            fs::remove_file(&path).at(&path)?;
            remove_empty_folders(dir);
            if let Some(skills) = dir.parent() {
                let _ = fs::remove_dir(skills);
            }
        }
        Ok(done.len())
    }

    /// In `project`'s manifest, a `schedule` entry's `skill` that names an
    /// old skill by its folder names its page.
    fn rename_scheduled_skills(&self, project: &str, ids: &HashMap<String, String>) -> Result<()> {
        let path = self.project_dir(project)?.join(PROJECT_MANIFEST);
        let Ok(manifest) = self.read_json(&path) else {
            return Ok(());
        };
        let Some(schedule) = manifest["schedule"].as_array() else {
            return Ok(());
        };
        let renamed: Vec<Value> = schedule
            .iter()
            .map(|entry| {
                let mut entry = entry.clone();
                if let Some(id) = entry["skill"].as_str().and_then(|old| ids.get(old)) {
                    entry["skill"] = id.clone().into();
                }
                entry
            })
            .collect();
        if renamed != *schedule {
            self.update_json(&path, |manifest| {
                manifest.insert("schedule".into(), renamed.into());
            })?;
        }
        Ok(())
    }
}

/// Remove `dir` and the folders in it that are empty; what's left in them
/// (a hidden file, a file held back on this device) stays.
fn remove_empty_folders(dir: &Path) {
    if let Ok(entries) = fs::read_dir(dir) {
        let folders: BTreeMap<_, _> = entries
            .flatten()
            .filter(|e| e.file_type().is_ok_and(|t| t.is_dir()))
            .map(|e| (e.file_name(), e.path()))
            .collect();
        for folder in folders.values() {
            remove_empty_folders(folder);
        }
    }
    let _ = fs::remove_dir(dir);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::skills::page_project;

    #[test]
    fn ids_are_worked_out_the_same_everywhere() {
        let id = derived_id("a1", "reply", SKILL_FILE);
        assert_eq!(id, derived_id("a1", "reply", SKILL_FILE));
        assert_ne!(id, derived_id("a1", "reply", "tone.md"));
        assert_ne!(id, derived_id("a2", "reply", SKILL_FILE));
        assert_eq!(id.len(), 12);
        assert!(id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit()));
    }

    #[test]
    fn ways_between_files() {
        assert_eq!(relative("pages/a", "pages/b/page.md"), "../b/page.md");
        assert_eq!(relative("agents/x", "pages/b/page.md"), "../../pages/b/page.md");
        assert_eq!(
            resolve("pages/a", "../b/page.md").as_deref(),
            Some("pages/b/page.md")
        );
        assert_eq!(
            resolve("pages/a", "my%20file.png").as_deref(),
            Some("pages/a/my file.png")
        );
        assert_eq!(resolve("pages", "../../x"), None);
    }

    /// A space as an older version left it: a project with a skill in its
    /// folder, a page beside it, a file, and links to them from all over.
    fn old_space() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let project = ws.create_project("Email", "").unwrap();
        let skill = ws
            .project_dir(&project)
            .unwrap()
            .join(PROJECT_SKILLS)
            .join("reply");
        ws.write_file(
            &skill.join(SKILL_FILE),
            b"---\nname: reply\ndescription: \"Answers mail\"\nmetadata:\n  title: \"Reply\"\n---\n\n\
              Use [the tone](reference/tone.md) and [the template](template.txt).\n\
              Ask [Sort](../sort/SKILL.md) first.\n",
        )
        .unwrap();
        ws.write_file(
            &skill.join("reference/tone.md"),
            b"Be kind. Back to [Reply](../SKILL.md).\n",
        )
        .unwrap();
        ws.write_file(&skill.join("template.txt"), b"Dear ...").unwrap();
        ws.write_file(&skill.join(".env"), b"SECRET=1").unwrap();
        ws.write_file(
            &ws.project_dir(&project)
                .unwrap()
                .join(PROJECT_SKILLS)
                .join("sort")
                .join(SKILL_FILE),
            b"---\nname: sort\ndescription: Sorts\n---\n\nSort it.\n",
        )
        .unwrap();
        ws.write_notes(&project, "Always [reply](skills/reply/SKILL.md) kindly.")
            .unwrap();
        ws.set_project_field(
            &project,
            "schedule",
            Some(json!([{"skill": "reply", "times": ["08:00"]}, {"skill": "other"}])),
        )
        .unwrap();
        (dir, ws, project)
    }

    #[test]
    fn a_skills_folder_becomes_pages() {
        let (_dir, ws, project) = old_space();
        let handbook = ws.create_page("Handbook", None).unwrap();
        ws.write_body(
            &handbook,
            &format!(
                "[Reply](../../agents/{project}/skills/reply/SKILL.md) and \
                 [tone](../../agents/{project}/skills/reply/reference/tone.md#kind)\n"
            ),
        )
        .unwrap();

        assert_eq!(ws.move_skills_into_pages().unwrap(), 2);

        let skills = ws.list_skills(&project).unwrap();
        let titles: Vec<&str> = skills.iter().map(|s| s.title.as_str()).collect();
        assert_eq!(titles, ["Reply", "Sort"]);
        let (reply, sort) = (&skills[0].id, &skills[1].id);
        let tone = derived_id(&project, "reply", "reference/tone.md");
        assert_eq!(
            skills[0].instructions,
            format!(
                "Use [the tone](../{tone}/page.md) and [the template](assets/template.txt).\n\
                 Ask [Sort](../{sort}/page.md) first.\n"
            )
        );
        assert_eq!(skills[1].instructions, "Sort it.\n");
        let under = ws.skill_pages(reply).unwrap();
        assert_eq!(under.len(), 1);
        assert_eq!(
            (under[0].id.as_str(), under[0].title.as_str()),
            (tone.as_str(), "Tone")
        );
        assert_eq!(
            ws.read_body(&tone).unwrap(),
            format!("Be kind. Back to [Reply](../{reply}/page.md).\n")
        );
        assert_eq!(
            fs::read(ws.page_assets_dir(reply).unwrap().join("template.txt")).unwrap(),
            b"Dear ..."
        );
        assert_eq!(
            page_project(&ws.read_page_meta(reply).unwrap()),
            Some(project.as_str())
        );

        assert_eq!(
            ws.read_body(&handbook).unwrap(),
            format!("[Reply](../{reply}/page.md) and [tone](../{tone}/page.md#kind)\n")
        );
        assert_eq!(
            ws.read_notes(&project).unwrap(),
            format!("Always [reply](../../pages/{reply}/page.md) kindly.\n")
        );
        let manifest = ws.read_project_json(&project).unwrap();
        assert_eq!(manifest["schedule"][0]["skill"], reply.as_str());
        assert_eq!(manifest["schedule"][1]["skill"], "other");

        // The folder is gone but for what stays on this device.
        let skills_dir = ws.project_dir(&project).unwrap().join(PROJECT_SKILLS);
        assert!(skills_dir.join("reply/.env").is_file());
        assert!(!skills_dir.join("reply/reference").exists());
        assert!(!skills_dir.join("sort").exists());

        // Nothing left to do the second time.
        assert_eq!(ws.move_skills_into_pages().unwrap(), 0);
    }

    #[test]
    fn two_devices_make_the_same_pages() {
        let (_a, a, project) = old_space();
        let (_b, b, _) = old_space();
        // The same space on another device: the same project id.
        fs::rename(
            b.project_dir(&b.list_projects().unwrap()[0]).unwrap(),
            b.project_dir(&project).unwrap(),
        )
        .unwrap();
        a.move_skills_into_pages().unwrap();
        b.move_skills_into_pages().unwrap();
        let read = |ws: &Workspace| {
            let mut pages: Vec<(String, String, String)> = ws
                .list_pages()
                .unwrap()
                .into_iter()
                .map(|id| {
                    let meta = fs::read_to_string(ws.page_dir(&id).unwrap().join(PAGE_META)).unwrap();
                    (id.clone(), meta, ws.read_body(&id).unwrap())
                })
                .collect();
            pages.sort();
            pages
        };
        assert_eq!(read(&a), read(&b));
    }

    #[test]
    fn a_page_already_made_is_kept() {
        let (_dir, ws, project) = old_space();
        ws.move_skills_into_pages().unwrap();
        let reply = derived_id(&project, "reply", SKILL_FILE);
        ws.write_body(&reply, "Changed since.\n").unwrap();
        // An older version wrote the folder again.
        ws.write_file(
            &ws.project_dir(&project)
                .unwrap()
                .join(PROJECT_SKILLS)
                .join("reply")
                .join(SKILL_FILE),
            b"Old steps.\n",
        )
        .unwrap();
        assert_eq!(ws.move_skills_into_pages().unwrap(), 1);
        assert_eq!(ws.read_body(&reply).unwrap(), "Changed since.\n");
        assert!(
            !ws.project_dir(&project)
                .unwrap()
                .join(PROJECT_SKILLS)
                .join("reply")
                .join(SKILL_FILE)
                .exists()
        );
    }
}
