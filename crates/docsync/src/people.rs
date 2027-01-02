//! People: who edits a workspace. What belongs to one person is in
//! `people/<person-id>/`:
//!
//! ```text
//! people/<person-id>/profile.json     {"name", "color"?, "email"?}
//! people/<person-id>/picture.jpg      their picture, small (see [`MAX_PICTURE`])
//! people/<person-id>/favorites.json   their favorite pages: {"pages": {"<page-id>": <added, ms>}}
//! ```
//!
//! The id is random and the app keeps it on the device, which belongs to
//! one person; commits record it (a `Person-Id` trailer, see
//! [`crate::Person`]). The profile is the workspace's: each field merges on
//! its own, so a name changed on one device and a colour on another both
//! stay. An agent's profile is its agent.json: it's listed among the
//! people with its own id, which its commits carry too.

use std::fs;
use std::path::PathBuf;

use serde_json::{Map, Value, json};

use crate::database::OPTION_COLORS;
use crate::error::IoContext;
use crate::layout::{PEOPLE_DIR, PERSON_FAVORITES, PERSON_PICTURE, PERSON_PROFILE};
use crate::workspace::{id_path, list_ids, next_ms};
use crate::{Error, Result, Workspace};

/// The largest picture a profile takes, in bytes. The window makes it a
/// small JPEG first (256 pixels square is some 20 KB): git keeps every
/// version of it, on every device.
pub const MAX_PICTURE: usize = 96 * 1024;

/// The longest name, email or colour a profile keeps.
const MAX_FIELD: usize = 200;

/// The field of a person's favorites.json that holds their favorite pages,
/// each with the time it was added.
const FAVORITE_PAGES: &str = "pages";

/// Someone who edits the workspace: a person, by their profile, or an agent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Profile {
    pub id: String,
    pub name: String,
    /// One of the brand's page colours ([`OPTION_COLORS`] but `default`).
    pub color: Option<String>,
    /// Only where the person gave one: profiles are read by everyone with
    /// the workspace.
    pub email: Option<String>,
    /// Their picture's path in the workspace, when they have one.
    pub picture: Option<String>,
    /// An agent's icon, as its agent.json has it; `None` for a person.
    pub agent_icon: Option<String>,
    pub is_agent: bool,
}

/// What a person changes on their profile. `None` keeps a field as it is.
#[derive(Debug, Clone, Default)]
pub struct ProfileChange {
    pub name: Option<String>,
    /// An empty colour or email removes it.
    pub color: Option<String>,
    pub email: Option<String>,
}

impl Workspace {
    /// Everyone with a profile, then the agents, each by name.
    pub fn people(&self) -> Result<Vec<Profile>> {
        let mut people: Vec<Profile> = list_ids(&self.root().join(PEOPLE_DIR), Some(PERSON_PROFILE))?
            .into_iter()
            .filter_map(|id| self.person_profile(&id))
            .collect();
        let mut agents: Vec<Profile> = self
            .list_projects()?
            .into_iter()
            .filter_map(|id| self.agent_profile(&id))
            .collect();
        let by_name = |a: &Profile, b: &Profile| a.name.to_lowercase().cmp(&b.name.to_lowercase());
        people.sort_by(by_name);
        agents.sort_by(by_name);
        people.extend(agents);
        Ok(people)
    }

    /// The profile of the person or agent `id`, if there is one.
    pub fn profile(&self, id: &str) -> Option<Profile> {
        self.person_profile(id).or_else(|| self.agent_profile(id))
    }

    fn person_profile(&self, id: &str) -> Option<Profile> {
        let dir = self.person_dir(id).ok()?;
        let value = self.read_json(&dir.join(PERSON_PROFILE)).ok()?;
        let text = |key: &str| {
            value[key]
                .as_str()
                .map(str::trim)
                .filter(|v| !v.is_empty())
                .map(String::from)
        };
        Some(Profile {
            id: id.to_string(),
            name: text("name")?,
            color: text("color").filter(|c| is_color(c)),
            email: text("email"),
            picture: dir
                .join(PERSON_PICTURE)
                .is_file()
                .then(|| format!("{PEOPLE_DIR}/{id}/{PERSON_PICTURE}")),
            agent_icon: None,
            is_agent: false,
        })
    }

    fn agent_profile(&self, id: &str) -> Option<Profile> {
        let agent = self.read_project(id).ok().filter(|a| !a.name.is_empty())?;
        Some(Profile {
            id: agent.id,
            name: agent.name,
            color: None,
            email: None,
            picture: None,
            agent_icon: agent.icon,
            is_agent: true,
        })
    }

    /// Change the profile of person `id`, making it if it's new: a new one
    /// needs a name. Only the fields that differ are written, so what
    /// another device changed meanwhile merges.
    pub fn set_profile(&self, id: &str, change: &ProfileChange) -> Result<()> {
        let path = self.person_dir(id)?.join(PERSON_PROFILE);
        let invalid = |message: &str| Error::InvalidData {
            path: path.display().to_string(),
            message: message.into(),
        };
        let clean = |v: &str| v.trim().chars().take(MAX_FIELD).collect::<String>();
        let name = change.name.as_deref().map(clean);
        if name.as_deref() == Some("") {
            return Err(invalid("a profile needs a name"));
        }
        let color = change.color.as_deref().map(clean);
        if let Some(color) = color.as_deref().filter(|c| !c.is_empty() && !is_color(c)) {
            return Err(invalid(&format!("{color:?} isn't one of the colours")));
        }
        let email = change.email.as_deref().map(clean);
        if email
            .as_deref()
            .is_some_and(|e| !e.is_empty() && !e.contains('@'))
        {
            return Err(invalid("that isn't an email address"));
        }
        let mut profile = match self.read_json(&path) {
            Ok(Value::Object(map)) => map,
            _ if name.is_none() => return Err(invalid("a new profile needs a name")),
            _ => Map::new(),
        };
        let before = profile.clone();
        for (key, value) in [("name", name), ("color", color), ("email", email)] {
            match value {
                Some(v) if v.is_empty() => profile.remove(key),
                Some(v) => profile.insert(key.into(), json!(v)),
                None => None,
            };
        }
        if profile == before && path.is_file() {
            return Ok(());
        }
        self.write_json(&path, &Value::Object(profile))
    }

    /// Give person `id` a picture, a JPEG of at most [`MAX_PICTURE`] bytes,
    /// or take it away with `None`.
    pub fn set_picture(&self, id: &str, jpeg: Option<&[u8]>) -> Result<()> {
        let path = self.person_dir(id)?.join(PERSON_PICTURE);
        match jpeg {
            None => match fs::remove_file(&path) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e).at(&path),
                _ => Ok(()),
            },
            Some(bytes) if !bytes.starts_with(&[0xff, 0xd8, 0xff]) => Err(Error::InvalidData {
                path: path.display().to_string(),
                message: "a picture is a JPEG".into(),
            }),
            Some(bytes) if bytes.len() > MAX_PICTURE => Err(Error::InvalidData {
                path: path.display().to_string(),
                message: format!("a picture is at most {} KB", MAX_PICTURE / 1024),
            }),
            Some(bytes) => self.write_file(&path, bytes),
        }
    }

    /// Person `from` is person `to`, as when a device joins its person on
    /// another device: `to` gets `from`'s favorites, and `from` is gone.
    /// Whether there was anything of `from`'s.
    pub fn merge_person(&self, from: &str, to: &str) -> Result<bool> {
        let (from_dir, to_dir) = (self.person_dir(from)?, self.person_dir(to)?);
        if from_dir == to_dir || !from_dir.exists() {
            return Ok(false);
        }
        let theirs = self.favorite_times(from);
        if !theirs.is_empty() {
            let path = to_dir.join(PERSON_FAVORITES);
            let mut pages = self.favorite_times(to);
            // A page both had keeps its place from when it was added first.
            for (page, added) in theirs {
                let first = match pages.get(&page) {
                    Some(ours) if ours.as_u64() <= added.as_u64() => continue,
                    _ => added,
                };
                pages.insert(page, first);
            }
            self.write_json(&path, &json!({ FAVORITE_PAGES: pages }))?;
        }
        fs::remove_dir_all(&from_dir).at(&from_dir)?;
        Ok(true)
    }

    // ---- favorites -----------------------------------------------------

    /// The pages `person` marked as favorites, in the order they were
    /// added. They're kept in the workspace, in a file of the person's own,
    /// so they reach the person's other devices; each page is a field
    /// (holding when it was added), so pages added on two devices merge.
    /// Pages that are gone are still listed.
    pub fn favorites(&self, person: &str) -> Vec<String> {
        let mut pages: Vec<(u64, String)> = self
            .favorite_times(person)
            .into_iter()
            .map(|(page, added)| (added.as_u64().unwrap_or(0), page))
            .collect();
        pages.sort();
        pages.into_iter().map(|(_, page)| page).collect()
    }

    /// Add `page` to the favorites of `person`, last, or take it off them.
    pub fn set_favorite(&self, person: &str, page: &str, favorite: bool) -> Result<()> {
        let path = self.person_dir(person)?.join(PERSON_FAVORITES);
        if !path.exists() {
            if favorite {
                self.write_json(&path, &json!({ FAVORITE_PAGES: { page: next_ms() } }))?;
            }
            return Ok(());
        }
        self.update_json(&path, |favorites| {
            let pages = favorites.entry(FAVORITE_PAGES).or_insert_with(|| json!({}));
            if !pages.is_object() {
                *pages = json!({});
            }
            let pages = pages.as_object_mut().expect("object");
            if !favorite {
                pages.remove(page);
            } else if !pages.contains_key(page) {
                pages.insert(page.into(), next_ms().into());
            }
        })
    }

    /// `person`'s favorite pages, each with when it was added.
    fn favorite_times(&self, person: &str) -> Map<String, Value> {
        self.person_dir(person)
            .and_then(|dir| self.read_json(&dir.join(PERSON_FAVORITES)))
            .ok()
            .and_then(|value| value.get(FAVORITE_PAGES)?.as_object().cloned())
            .unwrap_or_default()
    }

    /// `people/<id>`. The id names a folder, so one that isn't plain
    /// letters and digits is refused.
    fn person_dir(&self, id: &str) -> Result<PathBuf> {
        id_path(self.root().join(PEOPLE_DIR), id)
    }
}

/// Whether `color` is one a profile can have.
fn is_color(color: &str) -> bool {
    color != "default" && OPTION_COLORS.contains(&color)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        (dir, ws)
    }

    fn named(name: &str) -> ProfileChange {
        ProfileChange {
            name: Some(name.into()),
            ..Default::default()
        }
    }

    #[test]
    fn a_profile_keeps_what_was_given_and_drops_what_was_cleared() {
        let (_dir, ws) = workspace();
        assert!(
            ws.set_profile("p1", &ProfileChange::default()).is_err(),
            "a new one needs a name"
        );
        ws.set_profile("p1", &named(" Ada ")).unwrap();
        ws.set_profile(
            "p1",
            &ProfileChange {
                color: Some("green".into()),
                email: Some("ada@example.com".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let ada = ws.profile("p1").unwrap();
        assert_eq!(
            (ada.name.as_str(), ada.color.as_deref(), ada.email.as_deref()),
            ("Ada", Some("green"), Some("ada@example.com"))
        );
        assert!(!ada.is_agent);

        ws.set_profile(
            "p1",
            &ProfileChange {
                email: Some(String::new()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(ws.profile("p1").unwrap().email, None);
        assert!(ws.set_profile("p1", &named("  ")).is_err());
        let bad_colour = ProfileChange {
            color: Some("teal".into()),
            ..Default::default()
        };
        assert!(ws.set_profile("p1", &bad_colour).is_err());
        assert!(ws.set_profile("../p1", &named("Eve")).is_err());
    }

    #[test]
    fn people_lists_profiles_then_agents() {
        let (_dir, ws) = workspace();
        ws.set_profile("p2", &named("bob")).unwrap();
        ws.set_profile("p1", &named("Ada")).unwrap();
        // Favorites alone make no profile.
        ws.set_favorite("p3", "page", true).unwrap();
        let agent = ws.create_project("Triage", "Sorts the mail").unwrap();
        let people = ws.people().unwrap();
        let names: Vec<_> = people.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, ["Ada", "bob", "Triage"]);
        assert!(people[2].is_agent);
        assert_eq!(people[2].id, agent);
        assert_eq!(ws.profile(&agent).unwrap().name, "Triage");
    }

    #[test]
    fn a_picture_must_be_a_small_jpeg() {
        let (dir, ws) = workspace();
        ws.set_profile("p1", &named("Ada")).unwrap();
        let jpeg = [0xff, 0xd8, 0xff, 0xe0, 1, 2, 3];
        ws.set_picture("p1", Some(&jpeg)).unwrap();
        assert_eq!(
            ws.profile("p1").unwrap().picture.as_deref(),
            Some("people/p1/picture.jpg")
        );
        assert_eq!(fs::read(dir.path().join("people/p1/picture.jpg")).unwrap(), jpeg);

        assert!(ws.set_picture("p1", Some(b"\x89PNG\r\n")).is_err());
        let mut big = vec![0xff, 0xd8, 0xff];
        big.resize(MAX_PICTURE + 1, 0);
        assert!(ws.set_picture("p1", Some(&big)).is_err());

        ws.set_picture("p1", None).unwrap();
        ws.set_picture("p1", None).unwrap();
        assert_eq!(ws.profile("p1").unwrap().picture, None);
    }

    #[test]
    fn merging_a_person_keeps_their_favorites() {
        let (dir, ws) = workspace();
        ws.set_favorite("old", "a", true).unwrap();
        ws.set_favorite("old", "b", true).unwrap();
        ws.set_profile("old", &named("Ada")).unwrap();
        ws.set_favorite("new", "c", true).unwrap();
        ws.set_favorite("new", "a", true).unwrap();
        assert!(ws.merge_person("old", "new").unwrap());
        assert_eq!(
            ws.favorites("new"),
            ["a", "b", "c"],
            "by when each was added first"
        );
        assert!(!dir.path().join("people/old").exists());
        assert_eq!(ws.profile("old"), None);
        // Nothing to merge, or the same person: nothing happens.
        assert!(!ws.merge_person("gone", "new").unwrap());
        assert!(!ws.merge_person("new", "new").unwrap());
        assert_eq!(ws.favorites("new").len(), 3);
    }
}
