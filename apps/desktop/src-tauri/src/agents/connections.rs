//! An agent's connections on this device (`docs/agents-design.md`,
//! "Connections"). Which credentials an agent needs is in its manifest,
//! which syncs (`docsync::connections`); the secret of each stays in the
//! system keychain of the device that connected it, and never syncs.
//!
//! All of them are one keychain item, so macOS asks at most once for it
//! after an update: JSON of agent id → variable → secret. Debug builds keep
//! it in a file instead, as the sign-in (`github::init`). It's read the
//! first time an agent needs it, never on the way to the first page.
//!
//! The secret goes one way: from the window into the keychain, and from
//! there into the environment of the harness an agent runs on, for its
//! scripts, when it may use commands. The window only hears whether one is
//! connected; nothing here logs it.

use std::collections::BTreeMap;
use std::fmt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use docsync::Workspace;
use docsync::connections::check_env;
use serde::Serialize;
use tauri::State;

use crate::commands::{self, AppState, CmdResult, text};
use crate::devlog;

/// The keychain item's account name; the service is the app identifier.
const KEYCHAIN_ACCOUNT: &str = "connections";

/// A credential's value. It never shows in a log line or a `{:?}`.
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

/// Agent id → variable → secret.
type Secrets = BTreeMap<String, BTreeMap<String, String>>;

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
        .ok_or_else(|| "There's no keychain to keep connections in here.".into())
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
            devlog::warn("connections", "Ignoring unreadable connections in the keychain");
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

    /// The variables agent `agent` has a secret for here.
    pub fn connected(&self, agent: &str) -> CmdResult<Vec<String>> {
        self.with(false, |s| {
            s.get(agent)
                .map(|m| m.keys().cloned().collect())
                .unwrap_or_default()
        })
    }

    /// The secret of each of `envs` connected here, by its variable.
    pub fn secrets(&self, agent: &str, envs: &[String]) -> CmdResult<Vec<(String, Secret)>> {
        self.with(false, |s| {
            let Some(mine) = s.get(agent) else {
                return Vec::new();
            };
            envs.iter()
                .filter_map(|env| Some((env.clone(), Secret(mine.get(env)?.clone()))))
                .collect()
        })
    }

    pub fn connect(&self, agent: &str, env: &str, secret: &str) -> CmdResult<()> {
        self.with(true, |s| {
            s.entry(agent.to_string())
                .or_default()
                .insert(env.to_string(), secret.to_string());
        })
    }

    pub fn disconnect(&self, agent: &str, env: &str) -> CmdResult<()> {
        if !self.connected(agent)?.iter().any(|e| e == env) {
            return Ok(());
        }
        self.with(true, |s| {
            if let Some(mine) = s.get_mut(agent) {
                mine.remove(env);
                if mine.is_empty() {
                    s.remove(agent);
                }
            }
        })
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

/// A credential an agent needs, as its page shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub env: String,
    pub name: String,
    /// It has a secret on this device.
    pub connected: bool,
}

fn listed(ws: &Workspace, store: Option<&Store>, id: &str) -> CmdResult<Vec<Connection>> {
    let needed = ws.agent_connections(id).map_err(|_| GONE)?;
    let connected = match store {
        Some(store) if !needed.is_empty() => store.connected(id)?,
        _ => Vec::new(),
    };
    Ok(needed
        .into_iter()
        .map(|c| Connection {
            connected: connected.contains(&c.env),
            env: c.env,
            name: c.name,
        })
        .collect())
}

const GONE: &str = "This agent isn't in the workspace any more.";

/// The secrets agent `id` gets here: those of its connections that are
/// connected on this device. None when it has none, or they can't be read.
pub fn secrets(ws: &Workspace, id: &str) -> Vec<(String, Secret)> {
    let needed: Vec<String> = ws
        .agent_connections(id)
        .unwrap_or_default()
        .into_iter()
        .map(|c| c.env)
        .collect();
    if needed.is_empty() {
        return Vec::new();
    }
    let Ok(store) = store() else { return Vec::new() };
    store.secrets(id, &needed).unwrap_or_else(|e| {
        devlog::warn(
            "connections",
            format!("Agent {id} runs without its connections: {e}"),
        );
        Vec::new()
    })
}

/// What agent `id` is told about its connections. Empty when it has none.
pub fn instructions(ws: &Workspace, id: &str, commands: bool) -> String {
    told(&listed(ws, store().ok(), id).unwrap_or_default(), commands)
}

fn told(all: &[Connection], commands: bool) -> String {
    if all.is_empty() {
        return String::new();
    }
    let names = |connected: bool| -> Vec<String> {
        all.iter()
            .filter(|c| c.connected == connected)
            .map(|c| format!("{} ({})", c.env, c.name))
            .collect()
    };
    let (here, missing) = (names(true), names(false));
    let mut text = String::from("Your connections, the credentials your scripts need:");
    if !here.is_empty() {
        text.push_str(&format!(
            " connected on this device: {}. {}",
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
            " Not connected on this device: {}. A script that needs one can't run here until the \
             person connects it on your page.",
            missing.join(", ")
        ));
    }
    text
}

fn checked(ws: &Workspace, id: &str, env: &str) -> CmdResult<()> {
    let needed = ws.agent_connections(id).map_err(|_| GONE)?;
    if !needed.iter().any(|c| c.env == env) {
        return Err("The agent doesn't need this connection any more.".into());
    }
    Ok(())
}

pub(crate) fn connect(ws: &Workspace, store: &Store, id: &str, env: &str, secret: &str) -> CmdResult<()> {
    checked(ws, id, env)?;
    let secret = secret.trim();
    if secret.is_empty() {
        return Err("Fill in what it should connect with.".into());
    }
    store.connect(id, env, secret)?;
    devlog::info(
        "connections",
        format!("Agent {id}: connected {env} on this device"),
    );
    Ok(())
}

pub(crate) fn disconnect(store: &Store, id: &str, env: &str) -> CmdResult<()> {
    check_env(env)?;
    store.disconnect(id, env)?;
    devlog::info(
        "connections",
        format!("Agent {id}: disconnected {env} on this device"),
    );
    Ok(())
}

/// The credentials agent `id` needs, and whether each is connected here.
#[tauri::command]
pub async fn agent_connections(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<Vec<Connection>> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("agent_connections", move || {
        listed(&Workspace::new(&root), Some(store()?), &id)
    })
    .await
}

/// Keep `secret` for agent `id`'s connection `env` in this device's keychain.
#[tauri::command]
pub async fn agent_connect(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
    secret: String,
) -> CmdResult<()> {
    let root = state.engine(&workspace)?.0.root().to_path_buf();
    commands::blocking("agent_connect", move || {
        connect(&Workspace::new(&root), store()?, &id, &env, &secret)
    })
    .await
}

/// Forget agent `id`'s secret for `env` on this device.
#[tauri::command]
pub async fn agent_disconnect(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
) -> CmdResult<()> {
    // Only for a workspace that's open here.
    let _ = state.engine(&workspace)?;
    commands::blocking("agent_disconnect", move || disconnect(store()?, &id, &env)).await
}

pub(crate) fn add(ws: &Workspace, id: &str, env: &str, name: &str) -> CmdResult<()> {
    let (env, name) = (env.trim(), name.trim());
    check_env(env)?;
    if name.is_empty() {
        return Err("Say what it is, such as “Moneybird API token”.".into());
    }
    let needed = ws.agent_connections(id).map_err(|_| GONE)?;
    if needed.iter().any(|c| c.env == env) {
        return Err(format!("There's a connection {env} already."));
    }
    ws.set_agent_connection(id, env, name).map_err(text)
}

/// Agent `id` needs the credential `env` from now on, called `name`: into
/// its manifest, as its own `add_connection` tool does. Its secret comes
/// with `agent_connect`.
#[tauri::command]
pub async fn agent_add_connection(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
    name: String,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_add_connection", move || {
        add(&Workspace::new(engine.root()), &id, &env, &name)?;
        edited();
        Ok(())
    })
    .await
}

/// Agent `id` no longer needs the connection `env`: out of its manifest,
/// and its secret out of this device's keychain. Other devices keep theirs
/// until it's connected there again or they remove it too.
#[tauri::command]
pub async fn agent_remove_connection(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    env: String,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_remove_connection", move || {
        let ws = Workspace::new(engine.root());
        if !ws.agent_exists(&id) {
            return Err(GONE.into());
        }
        ws.remove_agent_connection(&id, &env).map_err(text)?;
        edited();
        disconnect(store()?, &id, &env)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn agent() -> (tempfile::TempDir, Workspace, Store, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Books", "Keeps the books").unwrap();
        ws.set_agent_connection(&id, "MONEYBIRD_TOKEN", "Moneybird API token")
            .unwrap();
        let store = Store::new("test", Some(dir.path().join("device-connections.json")));
        (dir, ws, store, id)
    }

    #[test]
    fn a_connected_secret_is_kept_on_the_device_only() {
        let (dir, ws, store, id) = agent();
        let listed_here = |store: &Store| listed(&ws, Some(store), &id).unwrap();
        assert!(!listed_here(&store)[0].connected);
        connect(&ws, &store, &id, "MONEYBIRD_TOKEN", " s3cret\n").unwrap();
        assert_eq!(
            listed_here(&store),
            vec![Connection {
                env: "MONEYBIRD_TOKEN".into(),
                name: "Moneybird API token".into(),
                connected: true
            }]
        );
        // Read back by a new store, as after a restart.
        let again = Store::new("test", store.dev_file.clone());
        let secrets = again.secrets(&id, &["MONEYBIRD_TOKEN".into()]).unwrap();
        assert_eq!(secrets[0].1.expose(), "s3cret");
        assert_eq!(format!("{:?}", secrets[0].1), "Secret(…)");
        // Nothing of it in the workspace.
        for entry in walk(&dir.path().join("agents")) {
            assert!(
                !std::fs::read_to_string(entry)
                    .unwrap_or_default()
                    .contains("s3cret")
            );
        }
        disconnect(&again, &id, "MONEYBIRD_TOKEN").unwrap();
        assert!(!listed_here(&again)[0].connected);
        assert!(
            again
                .secrets(&id, &["MONEYBIRD_TOKEN".into()])
                .unwrap()
                .is_empty()
        );
    }

    #[test]
    fn only_a_connection_the_agent_needs_is_connected() {
        let (_dir, ws, store, id) = agent();
        assert!(
            connect(&ws, &store, &id, "OTHER_TOKEN", "x")
                .unwrap_err()
                .contains("doesn't need")
        );
        assert!(
            connect(&ws, &store, &id, "MONEYBIRD_TOKEN", "  ")
                .unwrap_err()
                .contains("Fill in")
        );
        assert!(
            connect(&ws, &store, "gone", "MONEYBIRD_TOKEN", "x")
                .unwrap_err()
                .contains("isn't in")
        );
        assert!(store.connected(&id).unwrap().is_empty());
    }

    #[test]
    fn a_connection_added_by_hand_is_one_the_agent_has() {
        let (_dir, ws, store, id) = agent();
        add(&ws, &id, " BANK_KEY ", " Bank API key ").unwrap();
        connect(&ws, &store, &id, "BANK_KEY", "s3cret").unwrap();
        let all = listed(&ws, Some(&store), &id).unwrap();
        assert_eq!(all[0].name, "Bank API key");
        assert!(all[0].connected);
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
    fn the_agent_is_told_which_are_connected_by_name_only() {
        let (_dir, ws, store, id) = agent();
        ws.set_agent_connection(&id, "BANK_KEY", "Bank API key").unwrap();
        store.connect(&id, "BANK_KEY", "s3cret").unwrap();
        let all = listed(&ws, Some(&store), &id).unwrap();
        let text = told(&all, true);
        assert!(text.contains("connected on this device: BANK_KEY (Bank API key). Your commands get each"));
        assert!(text.contains("Not connected on this device: MONEYBIRD_TOKEN (Moneybird API token)."));
        assert!(!text.contains("s3cret"));
        assert!(told(&all, false).contains("Commands are blocked"));
        let other = ws.create_agent("Other", "").unwrap();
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
