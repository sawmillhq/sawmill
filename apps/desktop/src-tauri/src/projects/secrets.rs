//! A project's secrets on this device (`docs/agents-design.md`, "Secrets").
//! Which keys, tokens and passwords a project needs is in its manifest,
//! which syncs (`docsync::secrets`); the value of each stays in the system
//! keychain of the device it was set on, and never syncs.
//!
//! All of them are one keychain item, so macOS asks at most once for it
//! after an update: JSON of workspace id → project id → variable → value. Debug builds keep
//! it in a file instead, as the sign-in (`github::init`). It's read the
//! first time a project needs it, never on the way to the first page.
//!
//! The value goes one way: from the window into the keychain, and from
//! there into the environment of the harness its agent runs on, for its
//! scripts, when it may use commands. The window only hears whether one is
//! set; nothing here logs it.
//!
//! A value nothing asks for any more is taken out ([`sweep`]): of a secret
//! that was deleted on another device, or of a project that was deleted.

use std::collections::BTreeMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use docsync::Workspace;
use docsync::secrets::check_env;
use serde::Serialize;
use tauri::State;

use crate::commands::{self, AppState, CmdResult, text};
use crate::devlog;

/// The keychain item's account name; the service is the app identifier.
const KEYCHAIN_ACCOUNT: &str = "secrets";

/// A secret's value. It never shows in a log line or a `{:?}`.
#[derive(Clone, PartialEq, Eq)]
pub struct Secret(String);

impl Secret {
    #[cfg(test)]
    pub fn new(secret: &str) -> Secret {
        Secret(secret.to_string())
    }

    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret(…)")
    }
}

/// Workspace → project id → variable → value.
type Secrets = BTreeMap<String, BTreeMap<String, BTreeMap<String, String>>>;

/// What a workspace's values are kept under: its id, which is the same
/// wherever its folder goes (the folder itself for one without an id yet).
fn home(ws: &Workspace) -> String {
    ws.id().unwrap_or_else(|| ws.root().display().to_string())
}

/// Where the secrets are kept on this device.
pub struct Store {
    service: String,
    /// Debug builds: this file in place of the keychain.
    dev_file: Option<PathBuf>,
    /// What was read, once it has been.
    read: Mutex<Option<Secrets>>,
}

static STORE: OnceLock<Store> = OnceLock::new();

/// Call once at startup: the keychain service is the app identifier, and
/// with `dev_file` the secrets are kept in that file instead (debug builds,
/// whose every build macOS takes for another program).
pub fn init(service: &str, dev_file: Option<PathBuf>) {
    let _ = STORE.set(Store::new(service, dev_file));
}

/// The store the app was started with; none in tests and the MCP server.
fn store() -> CmdResult<&'static Store> {
    STORE
        .get()
        .ok_or_else(|| "There's no keychain to keep secrets in here.".into())
}

impl Store {
    pub fn new(service: &str, dev_file: Option<PathBuf>) -> Store {
        Store {
            service: service.to_string(),
            dev_file,
            read: Mutex::new(None),
        }
    }

    fn entry(&self) -> CmdResult<keyring::Entry> {
        keyring::Entry::new(&self.service, KEYCHAIN_ACCOUNT).map_err(|e| format!("There's no keychain: {e}"))
    }

    fn load(&self) -> CmdResult<Secrets> {
        let json = match &self.dev_file {
            Some(file) => match std::fs::read_to_string(file) {
                Ok(json) => json,
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Secrets::new()),
                Err(e) => return Err(format!("Couldn't read {}: {e}", file.display())),
            },
            None => match self.entry()?.get_password() {
                Ok(json) => json,
                Err(keyring::Error::NoEntry) => return Ok(Secrets::new()),
                Err(e) => return Err(format!("Couldn't read the keychain: {e}")),
            },
        };
        // Never the text itself in the error: it holds the secrets.
        serde_json::from_str(&json).or_else(|_| {
            devlog::warn("secrets", "Ignoring unreadable secrets in the keychain");
            Ok(Secrets::new())
        })
    }

    fn save(&self, secrets: &Secrets) -> CmdResult<()> {
        let json = serde_json::to_string(secrets).expect("serializable");
        match &self.dev_file {
            Some(file) => {
                write_private(file, &json).map_err(|e| format!("Couldn't save {}: {e}", file.display()))
            }
            None if secrets.is_empty() => match self.entry()?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(e) => Err(format!("Couldn't change the keychain: {e}")),
            },
            None => self
                .entry()?
                .set_password(&json)
                .map_err(|e| format!("Couldn't save in the keychain: {e}")),
        }
    }

    /// Run `f` on the secrets, read once, and keep what it changed.
    fn with<T>(&self, change: bool, f: impl FnOnce(&mut Secrets) -> T) -> CmdResult<T> {
        let mut read = self.read.lock().unwrap();
        if read.is_none() {
            *read = Some(self.load()?);
        }
        let secrets = read.as_mut().expect("read");
        if !change {
            return Ok(f(secrets));
        }
        let mut changed = secrets.clone();
        let result = f(&mut changed);
        self.save(&changed)?;
        *secrets = changed;
        Ok(result)
    }

    /// The variables each project of workspace `home` has a value for here.
    pub fn held(&self, home: &str) -> CmdResult<BTreeMap<String, Vec<String>>> {
        self.with(false, |s| {
            let projects = s.get(home).into_iter().flatten();
            projects
                .map(|(project, mine)| (project.clone(), mine.keys().cloned().collect()))
                .collect()
        })
    }

    /// The value of each of `envs` set here, by its variable.
    pub fn secrets(&self, home: &str, project: &str, envs: &[String]) -> CmdResult<Vec<(String, Secret)>> {
        self.with(false, |s| {
            let Some(mine) = s.get(home).and_then(|projects| projects.get(project)) else {
                return Vec::new();
            };
            envs.iter()
                .filter_map(|env| Some((env.clone(), Secret(mine.get(env)?.clone()))))
                .collect()
        })
    }

    pub fn set(&self, home: &str, project: &str, env: &str, secret: &str) -> CmdResult<()> {
        self.with(true, |s| {
            s.entry(home.to_string())
                .or_default()
                .entry(project.to_string())
                .or_default()
                .insert(env.to_string(), secret.to_string());
        })
    }

    /// Take these (project, variable) values of workspace `home` out.
    pub fn forget(&self, home: &str, gone: &[(String, String)]) -> CmdResult<()> {
        let held = self.held(home)?;
        if !gone
            .iter()
            .any(|(project, env)| held.get(project).is_some_and(|envs| envs.contains(env)))
        {
            return Ok(());
        }
        self.with(true, |s| {
            let Some(projects) = s.get_mut(home) else { return };
            for (project, env) in gone {
                if let Some(mine) = projects.get_mut(project) {
                    mine.remove(env);
                    if mine.is_empty() {
                        projects.remove(project);
                    }
                }
            }
            if projects.is_empty() {
                s.remove(home);
            }
        })
    }
}

/// Take out the values of this workspace that nothing asks for any more:
/// of a secret its agent no longer names (deleted on another device), and
/// of a project that isn't there (deleted; brought back from the Trash, its
/// secrets are filled in again). A project whose manifest can't be read
/// keeps its own. Runs where the keychain is read anyway.
fn sweep(ws: &Workspace, store: &Store) {
    let home = home(ws);
    let stale = || -> CmdResult<Vec<(String, String)>> {
        let held = store.held(&home)?;
        if held.is_empty() {
            return Ok(Vec::new());
        }
        let projects = ws.list_projects().map_err(text)?;
        let mut stale = Vec::new();
        for (project, envs) in held {
            let named: Vec<String> = if !projects.contains(&project) {
                Vec::new()
            } else if let Ok(named) = ws.project_secrets(&project) {
                named.into_iter().map(|s| s.env).collect()
            } else {
                continue;
            };
            stale.extend(
                envs.into_iter()
                    .filter(|env| !named.contains(env))
                    .map(|env| (project.clone(), env)),
            );
        }
        Ok(stale)
    };
    let swept = stale().and_then(|stale| {
        store.forget(&home, &stale)?;
        Ok(stale)
    });
    match swept {
        Ok(stale) => {
            for (project, env) in stale {
                devlog::info(
                    "secrets",
                    format!("Project {project}: {env} isn't needed any more, taken out"),
                );
            }
        }
        Err(e) => devlog::warn("secrets", format!("Couldn't clean up secrets: {e}")),
    }
}

/// Only this user may read it, as the sign-in's file.
fn write_private(file: &Path, json: &str) -> std::io::Result<()> {
    use std::io::Write;
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir)?;
    }
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    options.open(file)?.write_all(json.as_bytes())
}

/// A secret a project needs, as its page shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectSecret {
    pub env: String,
    pub name: String,
    /// It has a value on this device.
    pub set: bool,
}

fn listed(ws: &Workspace, store: Option<&Store>, id: &str) -> CmdResult<Vec<ProjectSecret>> {
    let needed = ws.project_secrets(id).map_err(|_| GONE)?;
    let set = match store {
        Some(store) => {
            sweep(ws, store);
            store.held(&home(ws))?.remove(id).unwrap_or_default()
        }
        None => Vec::new(),
    };
    Ok(needed
        .into_iter()
        .map(|c| ProjectSecret {
            set: set.contains(&c.env),
            env: c.env,
            name: c.name,
        })
        .collect())
}

const GONE: &str = "This project isn't in the workspace any more.";

/// The secrets project `id` gets here: those it needs that are set on this
/// device. None when it has none, or they can't be read.
pub fn secrets(ws: &Workspace, id: &str) -> Vec<(String, Secret)> {
    let needed: Vec<String> = ws
        .project_secrets(id)
        .unwrap_or_default()
        .into_iter()
        .map(|c| c.env)
        .collect();
    let Ok(store) = store() else { return Vec::new() };
    sweep(ws, store);
    if needed.is_empty() {
        return Vec::new();
    }
    store.secrets(&home(ws), id, &needed).unwrap_or_else(|e| {
        devlog::warn(
            "secrets",
            format!("Project {id}: its agent runs without its secrets: {e}"),
        );
        Vec::new()
    })
}

/// What the agent of project `id` is told about its secrets. Empty when it has none.
pub fn instructions(ws: &Workspace, id: &str, commands: bool) -> String {
    told(&listed(ws, store().ok(), id).unwrap_or_default(), commands)
}

fn told(all: &[ProjectSecret], commands: bool) -> String {
    if all.is_empty() {
        return String::new();
    }
    let names = |set: bool| -> Vec<String> {
        all.iter()
            .filter(|c| c.set == set)
            .map(|c| format!("{} ({})", c.env, c.name))
            .collect()
    };
    let (here, missing) = (names(true), names(false));
    let mut text = String::from("Your secrets, the keys and passwords your scripts need:");
    if !here.is_empty() {
        text.push_str(&format!(
            " set on this device: {}. {}",
            here.join(", "),
            if commands {
                "Your commands get each as an environment variable of that name."
            } else {
                "Commands are blocked for you on this device, so your scripts can't use them now."
            }
        ));
    }
    if !missing.is_empty() {
        text.push_str(&format!(
            " Not set on this device: {}. A script that needs one can't run here until the \
             person fills it in on your page.",
            missing.join(", ")
        ));
    }
    text
}

fn checked(ws: &Workspace, id: &str, env: &str) -> CmdResult<()> {
    let needed = ws.project_secrets(id).map_err(|_| GONE)?;
    if !needed.iter().any(|c| c.env == env) {
        return Err("The project doesn't need this secret any more.".into());
    }
    Ok(())
}

pub(crate) fn set(ws: &Workspace, store: &Store, id: &str, env: &str, secret: &str) -> CmdResult<()> {
    checked(ws, id, env)?;
    let secret = secret.trim();
    if secret.is_empty() {
        return Err("Fill in the key or password.".into());
    }
    store.set(&home(ws), id, env, secret)?;
    devlog::info("secrets", format!("Project {id}: {env} set on this device"));
    Ok(())
}

/// Project `id` no longer needs the secret `env`: out of its manifest, and
/// its value out of this device's keychain.
pub(crate) fn remove(ws: &Workspace, store: &Store, id: &str, env: &str) -> CmdResult<()> {
    check_env(env)?;
    if !ws.project_exists(id) {
        return Err(GONE.into());
    }
    ws.remove_project_secret(id, env).map_err(text)?;
    store.forget(&home(ws), &[(id.to_string(), env.to_string())])?;
    devlog::info("secrets", format!("Project {id}: {env} removed"));
    Ok(())
}

/// The secrets project `id` needs, and whether each is set here.
#[tauri::command]
pub async fn project_secrets(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<Vec<ProjectSecret>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_secrets", move || {
        listed(&Workspace::new(&root), Some(store()?), &id)
    })
    .await
}

pub(crate) fn add(ws: &Workspace, id: &str, env: &str, name: &str) -> CmdResult<()> {
    let (env, name) = (env.trim(), name.trim());
    check_env(env)?;
    if name.is_empty() {
        return Err("Say what it is, such as “Moneybird API token”.".into());
    }
    let needed = ws.project_secrets(id).map_err(|_| GONE)?;
    if needed.iter().any(|c| c.env == env) {
        return Err(format!("There's a secret {env} already."));
    }
    ws.set_project_secret(id, env, name).map_err(text)
}

/// Project `id` needs the secret `env` from now on, called `name`: into its
/// manifest, as its own `add_secret` tool does. Its value comes with
/// `project_set_secret`.
#[tauri::command]
pub async fn project_add_secret(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
    name: String,
) -> CmdResult<()> {
    state
        .change(&workspace, "project_add_secret", move |engine| {
            add(&Workspace::new(engine.root()), &id, &env, &name)?;
            Ok(())
        })
        .await
}

/// Keep `secret` as project `id`'s `env` in this device's keychain, in place
/// of what was there.
#[tauri::command]
pub async fn project_set_secret(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
    secret: String,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("project_set_secret", move || {
        set(&Workspace::new(&root), store()?, &id, &env, &secret)
    })
    .await
}

/// Project `id` no longer needs the secret `env`. Other devices keep their
/// value until it's removed there too; without the name it goes nowhere.
#[tauri::command]
pub async fn project_remove_secret(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
) -> CmdResult<()> {
    state
        .change(&workspace, "project_remove_secret", move |engine| {
            remove(&Workspace::new(engine.root()), store()?, &id, &env)
        })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (tempfile::TempDir, Workspace, Store, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_project("Books", "Keeps the books").unwrap();
        ws.set_project_secret(&id, "MONEYBIRD_TOKEN", "Moneybird API token")
            .unwrap();
        let store = Store::new("test", Some(dir.path().join("device-secrets.json")));
        (dir, ws, store, id)
    }

    #[test]
    fn a_secret_is_kept_on_the_device_only() {
        let (dir, ws, store, id) = project();
        let listed_here = |store: &Store| listed(&ws, Some(store), &id).unwrap();
        assert!(!listed_here(&store)[0].set);
        set(&ws, &store, &id, "MONEYBIRD_TOKEN", " s3cret\n").unwrap();
        assert_eq!(
            listed_here(&store),
            vec![ProjectSecret {
                env: "MONEYBIRD_TOKEN".into(),
                name: "Moneybird API token".into(),
                set: true
            }]
        );
        // Read back by a new store, as after a restart.
        let again = Store::new("test", store.dev_file.clone());
        let secrets = again
            .secrets(&home(&ws), &id, &["MONEYBIRD_TOKEN".into()])
            .unwrap();
        assert_eq!(secrets[0].1.expose(), "s3cret");
        assert_eq!(format!("{:?}", secrets[0].1), "Secret(…)");
        // Nothing of it in the workspace.
        for entry in walk(&dir.path().join("projects")) {
            assert!(
                !std::fs::read_to_string(entry)
                    .unwrap_or_default()
                    .contains("s3cret")
            );
        }
        // Replaced, then removed: out of the manifest and the keychain.
        set(&ws, &again, &id, "MONEYBIRD_TOKEN", "other").unwrap();
        assert_eq!(
            again
                .secrets(&home(&ws), &id, &["MONEYBIRD_TOKEN".into()])
                .unwrap()[0]
                .1
                .expose(),
            "other"
        );
        remove(&ws, &again, &id, "MONEYBIRD_TOKEN").unwrap();
        assert!(listed_here(&again).is_empty());
        assert!(again.held(&home(&ws)).unwrap().is_empty());
        assert!(
            again
                .secrets(&home(&ws), &id, &["MONEYBIRD_TOKEN".into()])
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn only_a_secret_the_project_needs_is_set() {
        let (_dir, ws, store, id) = project();
        assert!(
            set(&ws, &store, &id, "OTHER_TOKEN", "x")
                .unwrap_err()
                .contains("doesn't need")
        );
        assert!(
            set(&ws, &store, &id, "MONEYBIRD_TOKEN", "  ")
                .unwrap_err()
                .contains("Fill in")
        );
        assert!(
            set(&ws, &store, "gone", "MONEYBIRD_TOKEN", "x")
                .unwrap_err()
                .contains("isn't in")
        );
        assert!(store.held(&home(&ws)).unwrap().is_empty());
    }

    #[test]
    fn a_secret_added_by_hand_is_one_the_project_has() {
        let (_dir, ws, store, id) = project();
        add(&ws, &id, " BANK_KEY ", " Bank API key ").unwrap();
        set(&ws, &store, &id, "BANK_KEY", "s3cret").unwrap();
        let all = listed(&ws, Some(&store), &id).unwrap();
        assert_eq!(all[0].name, "Bank API key");
        assert!(all[0].set);
        assert!(
            add(&ws, &id, "BANK_KEY", "Other")
                .unwrap_err()
                .contains("already")
        );
        assert!(add(&ws, &id, "PATH", "Path").unwrap_err().contains("used by"));
        assert!(add(&ws, &id, "MAIL_KEY", " ").unwrap_err().contains("Say what"));
        assert!(
            add(&ws, "gone", "MAIL_KEY", "Mail")
                .unwrap_err()
                .contains("isn't in")
        );
        assert_eq!(listed(&ws, Some(&store), &id).unwrap().len(), 2);
    }

    #[test]
    fn values_nothing_asks_for_are_taken_out() {
        let (_dir, ws, store, id) = project();
        let here = home(&ws);
        ws.set_project_secret(&id, "BANK_KEY", "Bank API key").unwrap();
        set(&ws, &store, &id, "MONEYBIRD_TOKEN", "one").unwrap();
        set(&ws, &store, &id, "BANK_KEY", "two").unwrap();
        let gone = ws.create_project("Mail", "").unwrap();
        ws.set_project_secret(&gone, "MAIL_KEY", "Mail key").unwrap();
        set(&ws, &store, &gone, "MAIL_KEY", "three").unwrap();
        let unread = ws.create_project("Other", "").unwrap();
        ws.set_project_secret(&unread, "OTHER_KEY", "Other key").unwrap();
        set(&ws, &store, &unread, "OTHER_KEY", "four").unwrap();
        // Another workspace's are none of this one's business.
        store.set("elsewhere", "someone", "THEIR_KEY", "five").unwrap();

        // As after a sync: one secret deleted on another device, one project
        // deleted, and one manifest that can't be read just now.
        ws.remove_project_secret(&id, "BANK_KEY").unwrap();
        ws.delete_project(&gone).unwrap();
        std::fs::write(ws.project_dir(&unread).unwrap().join("project.json"), "<<<<<<<").unwrap();
        let listed = listed(&ws, Some(&store), &id).unwrap();
        assert_eq!(listed.len(), 1);
        assert!(listed[0].set);

        let again = Store::new("test", store.dev_file.clone());
        let held = again.held(&here).unwrap();
        assert_eq!(held.get(&id), Some(&vec!["MONEYBIRD_TOKEN".to_string()]));
        assert_eq!(held.get(&unread), Some(&vec!["OTHER_KEY".to_string()]));
        assert!(!held.contains_key(&gone));
        assert_eq!(again.held("elsewhere").unwrap().len(), 1);
        let kept = std::fs::read_to_string(again.dev_file.as_ref().unwrap()).unwrap();
        assert!(!kept.contains("two") && !kept.contains("three"));
    }

    #[test]
    fn its_agent_is_told_which_are_set_by_name_only() {
        let (_dir, ws, store, id) = project();
        ws.set_project_secret(&id, "BANK_KEY", "Bank API key").unwrap();
        store.set(&home(&ws), &id, "BANK_KEY", "s3cret").unwrap();
        let all = listed(&ws, Some(&store), &id).unwrap();
        let text = told(&all, true);
        assert!(text.contains("set on this device: BANK_KEY (Bank API key). Your commands get each"));
        assert!(text.contains("Not set on this device: MONEYBIRD_TOKEN (Moneybird API token)."));
        assert!(!text.contains("s3cret"));
        assert!(told(&all, false).contains("Commands are blocked"));
        let other = ws.create_project("Other", "").unwrap();
        assert_eq!(instructions(&ws, &other, true), "");
    }

    fn walk(dir: &Path) -> Vec<PathBuf> {
        let mut files = Vec::new();
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                files.extend(walk(&path));
            } else {
                files.push(path);
            }
        }
        files
    }
}
