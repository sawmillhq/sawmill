//! Who is using this device: the person new commits are by, and whom
//! conflict blocks call "You".
//!
//! Each device belongs to one person, by an id that's ours, never a Git
//! host's or an email's: random, made once and kept in `settings.json`
//! (`person`). Each workspace keeps the person's profile under that id
//! (`people/<id>/profile.json`, see `docsync::people`), which is where their
//! name, colour and picture come from; the name chosen in Settings, or else
//! the GitHub account's or Git's own `user.name`, starts it. A second device
//! joins its person by choosing them among the people of a workspace
//! (Settings › Account), and so gets their id.
//!
//! Devices that had the app before ids were random went by an id made from
//! an email: the GitHub account's no-reply address when signed in, Git's
//! `user.email` in a workspace kept in a Git repository, or else this
//! install's own. Such a device keeps the one it used most (`settle`), so
//! a person's devices that were linked by it stay linked, and the others
//! become its former ids, whose favorites are merged into the person's.
//!
//! Commits are by the person's name at their email: the GitHub account's
//! no-reply address, Git's `user.email` in a workspace kept in a Git
//! repository, or else a placeholder (`<id>@people.invalid`), so no real
//! email lands in a cloud folder. docsync records the id in every commit (a
//! `Person-Id` trailer) and reads it back when it labels a conflict block.

use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

use docsync::Person;
use sha2::{Digest, Sha256};

use crate::github::GitHubUser;

/// The longest name a person or device can be given.
pub const MAX_NAME: usize = 60;

/// The colours a new profile gets one of, by its id.
const COLORS: [&str; 8] = [
    "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red",
];

/// What's known about the person on this device.
#[derive(Debug, Default, Clone)]
pub struct Identity {
    /// The name chosen in Settings, if it differs from the one filled in:
    /// what a profile in a workspace that has none yet starts with.
    pub name: Option<String>,
    /// This install's own id, made on its first start.
    pub local_id: Option<String>,
    /// The person this device belongs to; `None` until a device from
    /// before random ids has settled on one (`settle`).
    pub person: Option<String>,
    /// Ids this device's person went by before (see `settle` and `join`).
    pub former: Vec<String>,
    /// The colour chosen in Settings: what a new profile gets.
    pub color: Option<String>,
    /// Git's global `user.name` and `user.email`, if set.
    pub git_name: Option<String>,
    pub git_email: Option<String>,
}

static IDENTITY: Mutex<Identity> = Mutex::new(Identity {
    name: None,
    local_id: None,
    person: None,
    former: Vec::new(),
    color: None,
    git_name: None,
    git_email: None,
});

/// Where this device keeps a copy of the person's picture, for workspaces
/// that don't have their profile yet.
static PICTURE: OnceLock<PathBuf> = OnceLock::new();

/// A name as one line with single spaces, without control characters, at
/// most [`MAX_NAME`] characters: it's shown in labels and recorded in commits.
pub fn clean_name(name: &str) -> String {
    let name = name.split_whitespace().collect::<Vec<_>>().join(" ");
    let name: String = name.chars().filter(|c| !c.is_control()).take(MAX_NAME).collect();
    name.trim().to_string()
}

/// A new random person id: 16 hex digits.
pub fn new_local_id() -> String {
    crate::util::random_hex(8)
}

/// What the settings say about the person on this device.
pub struct Saved {
    /// The name chosen in Settings.
    pub name: Option<String>,
    /// This install's own id.
    pub local_id: String,
    /// Who the device belongs to: `None` for a device from before random ids.
    pub person: Option<String>,
    /// The ids they went by before.
    pub former: Vec<String>,
    /// The colour chosen in Settings.
    pub color: Option<String>,
}

/// At startup, from the settings. `picture` is where the device keeps a
/// copy of the person's picture.
pub fn load(saved: Saved, picture: PathBuf) {
    let mut identity = IDENTITY.lock().unwrap();
    identity.name = saved.name;
    identity.local_id = Some(saved.local_id);
    identity.person = saved.person;
    identity.former = saved.former;
    identity.color = saved.color;
    let _ = PICTURE.set(picture);
}

/// At startup: Git's global `user.name` and `user.email`, which fill in the
/// person when nobody signed in with GitHub. The app's own Git ignores the
/// global configuration; this only reads it.
pub fn load_git_identity() {
    let (name, email) = docsync::git::user_identity();
    let mut identity = IDENTITY.lock().unwrap();
    identity.git_name = name.map(|n| clean_name(&n)).filter(|n| !n.is_empty());
    identity.git_email = email.filter(|e| e.contains('@'));
}

/// Whether the device knows which person it belongs to.
pub fn settled() -> bool {
    IDENTITY.lock().unwrap().person.is_some()
}

/// For a device from before random ids, once it knows who is signed in:
/// settle on the id it used, and keep the others as former ids. Returns the
/// person and former ids to save, or `None` when it had settled already.
pub fn settle(user: Option<&GitHubUser>) -> Option<(String, Vec<String>)> {
    settle_from(&mut IDENTITY.lock().unwrap(), user)
}

fn settle_from(identity: &mut Identity, user: Option<&GitHubUser>) -> Option<(String, Vec<String>)> {
    if identity.person.is_some() {
        return None;
    }
    let (id, _) = id_from(identity, user, true);
    let mut former = identity.former.clone();
    let git = identity.git_email.as_deref().map(email_id);
    for old in [identity.local_id.clone(), git].into_iter().flatten() {
        if old != id && !former.contains(&old) {
            former.push(old);
        }
    }
    identity.person = Some(id.clone());
    identity.former = former.clone();
    Some((id, former))
}

/// This device belongs to person `id` from now on, someone already in a
/// workspace: the one it was becomes a former id. Returns the former ids to
/// save.
pub fn join(id: &str) -> Vec<String> {
    join_from(&mut IDENTITY.lock().unwrap(), id)
}

fn join_from(identity: &mut Identity, id: &str) -> Vec<String> {
    if let Some(old) = identity.person.replace(id.to_string())
        && old != id
        && !identity.former.contains(&old)
    {
        identity.former.push(old);
    }
    identity.former.retain(|f| f != id);
    identity.former.clone()
}

/// The ids this device's person went by before: what's kept under them in
/// a workspace is merged into the person's.
pub fn former() -> Vec<String> {
    IDENTITY.lock().unwrap().former.clone()
}

/// Call the person `name` from now on in workspaces that don't have their
/// profile yet; empty (or the name that would be filled in anyway) goes
/// back to filling it in. Returns what to keep in the settings.
pub fn set_name(name: &str, user: Option<&GitHubUser>) -> Option<String> {
    let mut identity = IDENTITY.lock().unwrap();
    let name =
        Some(clean_name(name)).filter(|n| !n.is_empty() && Some(n) != default_name(&identity, user).as_ref());
    identity.name = name.clone();
    name
}

/// The name a new profile starts with: the one chosen, or else GitHub's or
/// Git's. `None` when there's none at all (commits are then by the device).
pub fn name(user: Option<&GitHubUser>) -> Option<String> {
    let identity = IDENTITY.lock().unwrap();
    identity.name.clone().or_else(|| default_name(&identity, user))
}

/// Whether persons are linked across devices for a workspace synced with
/// `remote`: only through a Git repository, never through a cloud folder.
/// Decides the email commits are by, and before a device has settled
/// (`settle`), its id.
pub fn linked(remote: Option<&str>) -> bool {
    remote.is_some_and(|url| !crate::cloud::is_folder_remote(url))
}

/// Who new commits are by on this device, for a workspace whose persons are
/// `linked` or not, called `name` there (their profile's, or else [`name`]).
/// `None` without a name: commits are then by the device.
pub fn person(user: Option<&GitHubUser>, linked: bool, name: Option<String>) -> Option<Person> {
    let identity = IDENTITY.lock().unwrap();
    person_from(&identity, user, linked, name)
}

/// The name filled in when none was chosen.
fn default_name(identity: &Identity, user: Option<&GitHubUser>) -> Option<String> {
    user.map(|u| clean_name(u.display_name()))
        .filter(|n| !n.is_empty())
        .or_else(|| identity.git_name.clone())
}

pub fn person_from(
    identity: &Identity,
    user: Option<&GitHubUser>,
    linked: bool,
    name: Option<String>,
) -> Option<Person> {
    let name = name
        .or_else(|| identity.name.clone())
        .or_else(|| default_name(identity, user))?;
    let (id, email) = id_from(identity, user, linked);
    Some(Person {
        name,
        email: email.unwrap_or_else(|| format!("{id}@people.invalid")),
        id: Some(id),
    })
}

/// The id of the person on this device. There is one even before there's
/// a name: what's kept per person in a workspace (their favorites) goes by
/// it. `linked` only counts before the device has settled.
pub fn id(user: Option<&GitHubUser>, linked: bool) -> String {
    id_from(&IDENTITY.lock().unwrap(), user, linked).0
}

/// The person's id, and the email their commits go by where there's a real
/// one.
fn id_from(identity: &Identity, user: Option<&GitHubUser>, linked: bool) -> (String, Option<String>) {
    // Signed in: always that account. Otherwise Git's email, where it's the one commits go by.
    let email = user
        .map(GitHubUser::noreply_email)
        .or_else(|| identity.git_email.clone().filter(|_| linked));
    let id = match (&identity.person, &email) {
        (Some(person), _) => person.clone(),
        // Before settling, as before ids were random.
        (None, Some(email)) => email_id(email),
        (None, None) => identity.local_id.clone().unwrap_or_else(|| "unsaved".into()),
    };
    (id, email)
}

/// The id an email gave a person before ids were random: the same on every
/// device, without putting the email itself in pages.
fn email_id(email: &str) -> String {
    let hash = Sha256::digest(email.trim().to_lowercase().as_bytes());
    hash[..8].iter().map(|b| format!("{b:02x}")).collect()
}

/// The colour a new profile of person `id` gets: the one chosen in
/// Settings, or else one of the brand's, the same for an id on every device.
pub fn color(id: &str) -> String {
    IDENTITY
        .lock()
        .unwrap()
        .color
        .clone()
        .unwrap_or_else(|| default_color(id).into())
}

/// Give new profiles `color` from now on; empty goes back to one by id.
pub fn set_color(color: &str) -> Option<String> {
    let color = Some(color.to_string()).filter(|c| !c.is_empty());
    IDENTITY.lock().unwrap().color = color.clone();
    color
}

fn default_color(id: &str) -> &'static str {
    let hash = Sha256::digest(id.as_bytes());
    COLORS[hash[0] as usize % COLORS.len()]
}

/// The copy of the person's picture this device keeps, if any.
pub fn device_picture() -> Option<Vec<u8>> {
    std::fs::read(PICTURE.get()?).ok()
}

/// Keep `jpeg` as the person's picture on this device, or forget it.
pub fn save_device_picture(jpeg: Option<&[u8]>) -> std::io::Result<()> {
    let Some(path) = PICTURE.get() else { return Ok(()) };
    match jpeg {
        Some(bytes) => std::fs::write(path, bytes),
        None => match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn github(name: Option<&str>) -> GitHubUser {
        GitHubUser {
            id: 7,
            login: "ada".into(),
            name: name.map(String::from),
            avatar_url: String::new(),
        }
    }

    /// A device from before random ids: it hasn't settled yet.
    fn identity(name: Option<&str>, git: Option<(&str, &str)>) -> Identity {
        Identity {
            name: name.map(String::from),
            local_id: Some("1111222233334444".into()),
            person: None,
            former: Vec::new(),
            color: None,
            git_name: git.map(|(n, _)| n.to_string()),
            git_email: git.map(|(_, e)| e.to_string()),
        }
    }

    /// A device that belongs to person `id`.
    fn settled(id: &str, git: Option<(&str, &str)>) -> Identity {
        Identity {
            person: Some(id.into()),
            ..identity(None, git)
        }
    }

    #[test]
    fn a_settled_device_keeps_its_person_whoever_signs_in() {
        let laptop = settled("5e6d7f803f9a1c2b", Some(("Ada", "ada@example.com")));
        let in_git = person_from(&laptop, None, true, None).unwrap();
        let signed_in = person_from(&laptop, Some(&github(Some("Ada L."))), true, None).unwrap();
        let in_dropbox = person_from(&laptop, None, false, None).unwrap();
        for p in [&in_git, &signed_in, &in_dropbox] {
            assert_eq!(
                p.id.as_deref(),
                Some("5e6d7f803f9a1c2b"),
                "the id isn't an email's"
            );
        }
        // The email commits go by still depends on where they go.
        assert_eq!(in_git.email, "ada@example.com");
        assert_eq!(signed_in.email, "7+ada@users.noreply.github.com");
        assert_eq!(
            in_dropbox.email, "5e6d7f803f9a1c2b@people.invalid",
            "no real email in a cloud folder"
        );
        // The profile's name wins over the one filled in.
        let named = person_from(&laptop, None, true, Some("Ada Lovelace".into())).unwrap();
        assert_eq!(named.name, "Ada Lovelace");
    }

    #[test]
    fn a_device_from_before_settles_on_the_id_it_used() {
        // Signed in: the account's, as every workspace used.
        let mut laptop = identity(None, Some(("Ada", "ada@example.com")));
        let before = id_from(&laptop, Some(&github(None)), true).0;
        let (id, former) = settle_from(&mut laptop, Some(&github(None))).unwrap();
        assert_eq!(id, before);
        assert_eq!(
            former,
            ["1111222233334444".to_string(), email_id("ada@example.com")]
        );
        assert_eq!(settle_from(&mut laptop, None), None, "only once");
        assert_eq!(id_from(&laptop, None, false).0, id);

        // With Git's email: that one, as on the person's other devices.
        let mut desktop = identity(None, Some(("Ada", " Ada@Example.com")));
        let (id, former) = settle_from(&mut desktop, None).unwrap();
        assert_eq!(id, email_id("ada@example.com"));
        assert_eq!(former, ["1111222233334444"]);

        // With neither: the install's own.
        let mut alone = identity(Some("Ada"), None);
        assert_eq!(
            settle_from(&mut alone, None).unwrap(),
            ("1111222233334444".into(), vec![])
        );
    }

    #[test]
    fn before_settling_the_id_follows_the_email_as_it_did() {
        let laptop = identity(None, Some(("Ada", "ada@example.com")));
        let desktop = Identity {
            local_id: Some("5555666677778888".into()),
            git_email: Some(" Ada@Example.com".into()),
            ..laptop.clone()
        };
        let a = person_from(&laptop, None, true, None).unwrap();
        let b = person_from(&desktop, None, true, None).unwrap();
        assert_eq!(a.name, "Ada");
        assert_eq!(a.id, b.id, "same email, same person");
        assert!(!a.id.as_deref().unwrap().contains("ada"));
        let unlinked = person_from(&laptop, None, false, None).unwrap();
        assert_eq!(unlinked.id.as_deref(), Some("1111222233334444"));
    }

    #[test]
    fn the_name_is_filled_in_until_it_is_chosen() {
        assert_eq!(person_from(&identity(None, None), None, true, None), None);
        // Still someone: what's kept per person goes by the id.
        assert_eq!(id_from(&identity(None, None), None, true).0, "1111222233334444");
        let git = Some(("Ada L.", "ada@example.com"));
        assert_eq!(
            person_from(&identity(None, git), None, true, None).unwrap().name,
            "Ada L."
        );
        assert_eq!(
            person_from(&identity(None, git), Some(&github(None)), true, None)
                .unwrap()
                .name,
            "ada",
            "GitHub's login when the account has no name"
        );
        let chosen = person_from(
            &identity(Some("Ada"), git),
            Some(&github(Some("A. L."))),
            true,
            None,
        )
        .unwrap();
        assert_eq!(chosen.name, "Ada");
        assert_eq!(clean_name("  Ada \n  Lovelace "), "Ada Lovelace");
    }

    #[test]
    fn joining_a_person_keeps_the_old_id_as_a_former_one() {
        let mut laptop = settled("aaaa", None);
        assert_eq!(join_from(&mut laptop, "bbbb"), ["aaaa"]);
        assert_eq!(id_from(&laptop, None, true).0, "bbbb");
        // And back: "bbbb" is then the former one.
        assert_eq!(join_from(&mut laptop, "aaaa"), ["bbbb"]);
        assert_eq!(
            join_from(&mut laptop, "aaaa"),
            ["bbbb"],
            "the same person again changes nothing"
        );
    }

    #[test]
    fn a_new_profile_gets_one_of_the_colours_by_its_id() {
        assert_eq!(
            default_color("5e6d7f803f9a1c2b"),
            default_color("5e6d7f803f9a1c2b")
        );
        assert!(COLORS.contains(&default_color("anyone")));
    }
}
