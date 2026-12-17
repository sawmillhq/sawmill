//! An agent's connections (`docs/agents-design.md`, "Connections"): the
//! credentials it needs, named in its manifest, which syncs. The secret of
//! each is never in the workspace: it stays in the keychain of each device
//! that connected it (the app's `agents/connections.rs`).
//!
//! ```json
//! "connections": {
//!   "MONEYBIRD_TOKEN": {"kind": "secret", "name": "Moneybird API token"}
//! }
//! ```
//!
//! A `secret` is named by the environment variable its scripts read it
//! from. Other kinds (outside services through MCP servers) are still being
//! designed: they're kept as written and not listed.

use serde_json::{Map, Value, json};

use crate::Result;
use crate::agent::AGENT_MANIFEST;
use crate::workspace::Workspace;

/// The manifest's field.
pub const CONNECTIONS: &str = "connections";
/// The kind of connection that is a secret in an environment variable.
pub const SECRET: &str = "secret";

/// A credential an agent needs.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Connection {
    /// The environment variable its scripts read it from, such as
    /// `MONEYBIRD_TOKEN`.
    pub env: String,
    /// What it is, in plain words, such as "Moneybird API token".
    pub name: String,
}

/// Variables a connection can't be, as they would change how the programs
/// an agent starts behave, or who the harness works for.
const RESERVED: [&str; 22] = [
    "PATH",
    "HOME",
    "SHELL",
    "USER",
    "LOGNAME",
    "TMPDIR",
    "TEMP",
    "TMP",
    "TERM",
    "LANG",
    "PWD",
    "EDITOR",
    "VISUAL",
    "PAGER",
    "SSH_AUTH_SOCK",
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "NO_PROXY",
    "BROWSER",
    "IFS",
    "ENV",
];
/// Beginnings a connection's variable can't have, for the same reason.
const RESERVED_PREFIXES: [&str; 16] = [
    "ANTHROPIC",
    "CLAUDE",
    "OPENAI",
    "CODEX",
    "SAWMILL",
    "DOCSYNC",
    "DYLD_",
    "LD_",
    "NODE_",
    "NPM_",
    "PYTHON",
    "GIT_",
    "XDG_",
    "LC_",
    "BASH_",
    "ZDOTDIR",
];

/// Whether `env` can name a connection: capitals, digits and `_`, starting
/// with a capital, and none the programs it starts read for themselves.
/// The error says why not, to the AI or the person.
pub fn check_env(env: &str) -> std::result::Result<(), String> {
    let well_formed = env.len() >= 2
        && env.len() <= 64
        && env.starts_with(|c: char| c.is_ascii_uppercase())
        && env
            .chars()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit() || c == '_');
    if !well_formed {
        return Err(format!(
            "“{env}” can't name a connection: use capitals, digits and _, such as MONEYBIRD_TOKEN."
        ));
    }
    if RESERVED.contains(&env) || RESERVED_PREFIXES.iter().any(|p| env.starts_with(p)) {
        return Err(format!(
            "“{env}” is used by the programs on the device: name the connection after its service, such as MONEYBIRD_TOKEN."
        ));
    }
    Ok(())
}

fn listed(manifest: &Value) -> Vec<Connection> {
    let Some(map) = manifest[CONNECTIONS].as_object() else {
        return Vec::new();
    };
    let mut connections: Vec<Connection> = map
        .iter()
        .filter(|(env, value)| value["kind"].as_str().unwrap_or(SECRET) == SECRET && check_env(env).is_ok())
        .map(|(env, value)| Connection {
            env: env.clone(),
            name: value["name"].as_str().unwrap_or_default().trim().to_string(),
        })
        .collect();
    connections.sort_by(|a, b| a.env.cmp(&b.env));
    connections
}

impl Workspace {
    /// The credentials agent `id` needs, by their variable.
    pub fn agent_connections(&self, id: &str) -> Result<Vec<Connection>> {
        Ok(listed(&self.read_agent_json(id)?))
    }

    /// Add a credential agent `id` needs, or rename one it has. Check
    /// `env` with [`check_env`] first.
    pub fn set_agent_connection(&self, id: &str, env: &str, name: &str) -> Result<()> {
        self.update_json(&self.agent_dir(id).join(AGENT_MANIFEST), |manifest| {
            let connections = manifest
                .entry(CONNECTIONS)
                .or_insert_with(|| Value::Object(Map::new()));
            if !connections.is_object() {
                *connections = Value::Object(Map::new());
            }
            let entry = connections
                .as_object_mut()
                .expect("an object")
                .entry(env)
                .or_insert_with(|| json!({ "kind": SECRET }));
            if !entry.is_object() {
                *entry = json!({ "kind": SECRET });
            }
            entry["name"] = name.trim().into();
        })
    }

    /// Agent `id` no longer needs the credential `env`. Returns whether it did.
    pub fn remove_agent_connection(&self, id: &str, env: &str) -> Result<bool> {
        let mut removed = false;
        self.update_json(&self.agent_dir(id).join(AGENT_MANIFEST), |manifest| {
            if let Some(connections) = manifest.get_mut(CONNECTIONS).and_then(Value::as_object_mut) {
                removed = connections.remove(env).is_some();
                if connections.is_empty() {
                    manifest.remove(CONNECTIONS);
                }
            }
        })?;
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn agent() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Books", "Keeps the books").unwrap();
        (dir, ws, id)
    }

    #[test]
    fn connections_are_named_in_the_manifest_without_their_secret() {
        let (_dir, ws, id) = agent();
        assert!(ws.agent_connections(&id).unwrap().is_empty());
        ws.set_agent_connection(&id, "MONEYBIRD_TOKEN", " Moneybird API token ")
            .unwrap();
        ws.set_agent_connection(&id, "BANK_KEY", "Bank").unwrap();
        ws.set_agent_connection(&id, "BANK_KEY", "Bank API key").unwrap();
        let listed = ws.agent_connections(&id).unwrap();
        assert_eq!(
            listed,
            vec![
                Connection {
                    env: "BANK_KEY".into(),
                    name: "Bank API key".into()
                },
                Connection {
                    env: "MONEYBIRD_TOKEN".into(),
                    name: "Moneybird API token".into()
                },
            ]
        );
        assert_eq!(
            ws.read_agent_json(&id).unwrap()[CONNECTIONS]["BANK_KEY"],
            json!({ "kind": "secret", "name": "Bank API key" })
        );
        assert!(ws.remove_agent_connection(&id, "BANK_KEY").unwrap());
        assert!(!ws.remove_agent_connection(&id, "BANK_KEY").unwrap());
        assert!(ws.remove_agent_connection(&id, "MONEYBIRD_TOKEN").unwrap());
        assert!(ws.read_agent_json(&id).unwrap().get(CONNECTIONS).is_none());
    }

    #[test]
    fn kinds_still_being_designed_are_kept_and_not_listed() {
        let (_dir, ws, id) = agent();
        let mail = json!({ "kind": "mcp", "server": "gmail", "scopes": ["read"] });
        ws.set_agent_field(
            &id,
            CONNECTIONS,
            Some(json!({ "mail": mail, "path": {"kind": "secret"} })),
        )
        .unwrap();
        ws.set_agent_connection(&id, "MAIL_TOKEN", "Mail").unwrap();
        // "path" is no variable a connection can be, "mail" no secret.
        assert_eq!(ws.agent_connections(&id).unwrap().len(), 1);
        assert_eq!(ws.read_agent_json(&id).unwrap()[CONNECTIONS]["mail"], mail);
    }

    #[test]
    fn a_connection_is_a_variable_of_its_own() {
        assert!(check_env("MONEYBIRD_TOKEN").is_ok());
        assert!(check_env("S3_KEY").is_ok());
        for bad in ["", "X", "token", "MY-TOKEN", "1PASSWORD", "MY TOKEN", "TOKEN€"] {
            assert!(check_env(bad).unwrap_err().contains("capitals"), "{bad}");
        }
        for taken in [
            "PATH",
            "HOME",
            "ANTHROPIC_API_KEY",
            "CLAUDE_CONFIG_DIR",
            "DYLD_INSERT_LIBRARIES",
            "NODE_OPTIONS",
            "GIT_DIR",
        ] {
            assert!(check_env(taken).unwrap_err().contains("used by"), "{taken}");
        }
    }
}
