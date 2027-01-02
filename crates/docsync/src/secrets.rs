//! A project's secrets (`docs/agents-design.md`, "Secrets"): the keys,
//! tokens and passwords its scripts need, named in its manifest, which
//! syncs. The value of each is never in the workspace: it stays in the
//! keychain of each device it was set on (the app's `projects/secrets.rs`).
//!
//! ```json
//! "secrets": {
//!   "MONEYBIRD_TOKEN": {"name": "Moneybird API token"}
//! }
//! ```
//!
//! A secret is named by the environment variable its scripts read it from.

use serde_json::{Map, Value, json};

use crate::Result;
use crate::project::PROJECT_MANIFEST;
use crate::workspace::Workspace;

/// The manifest's field.
pub const SECRETS: &str = "secrets";

/// A secret a project needs: which one, never its value.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ProjectSecret {
    /// The environment variable its scripts read it from, such as
    /// `MONEYBIRD_TOKEN`.
    pub env: String,
    /// What it is, in plain words, such as "Moneybird API token".
    pub name: String,
}

/// Variables a secret can't be, as they would change how the programs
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
/// Beginnings a secret's variable can't have, for the same reason.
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

/// Whether `env` can name a secret: capitals, digits and `_`, starting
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
            "“{env}” can't name a secret: use capitals, digits and _, such as MONEYBIRD_TOKEN."
        ));
    }
    if RESERVED.contains(&env) || RESERVED_PREFIXES.iter().any(|p| env.starts_with(p)) {
        return Err(format!(
            "“{env}” is used by the programs on the device: name the secret after its service, such as MONEYBIRD_TOKEN."
        ));
    }
    Ok(())
}

fn listed(manifest: &Value) -> Vec<ProjectSecret> {
    let Some(map) = manifest[SECRETS].as_object() else {
        return Vec::new();
    };
    let mut secrets: Vec<ProjectSecret> = map
        .iter()
        .filter(|(env, _)| check_env(env).is_ok())
        .map(|(env, value)| ProjectSecret {
            env: env.clone(),
            name: value["name"].as_str().unwrap_or_default().trim().to_string(),
        })
        .collect();
    secrets.sort_by(|a, b| a.env.cmp(&b.env));
    secrets
}

impl Workspace {
    /// The secrets project `id` needs, by their variable.
    pub fn project_secrets(&self, id: &str) -> Result<Vec<ProjectSecret>> {
        Ok(listed(&self.read_project_json(id)?))
    }

    /// Add a secret project `id` needs, or rename one it has. Check
    /// `env` with [`check_env`] first.
    pub fn set_project_secret(&self, id: &str, env: &str, name: &str) -> Result<()> {
        self.update_json(&self.project_dir(id)?.join(PROJECT_MANIFEST), |manifest| {
            let secrets = manifest
                .entry(SECRETS)
                .or_insert_with(|| Value::Object(Map::new()));
            if !secrets.is_object() {
                *secrets = Value::Object(Map::new());
            }
            let entry = secrets
                .as_object_mut()
                .expect("an object")
                .entry(env)
                .or_insert_with(|| json!({}));
            if !entry.is_object() {
                *entry = json!({});
            }
            entry["name"] = name.trim().into();
        })
    }

    /// Project `id` no longer needs the secret `env`. Returns whether it did.
    pub fn remove_project_secret(&self, id: &str, env: &str) -> Result<bool> {
        let mut removed = false;
        self.update_json(&self.project_dir(id)?.join(PROJECT_MANIFEST), |manifest| {
            if let Some(secrets) = manifest.get_mut(SECRETS).and_then(Value::as_object_mut) {
                removed = secrets.remove(env).is_some();
                if secrets.is_empty() {
                    manifest.remove(SECRETS);
                }
            }
        })?;
        Ok(removed)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (tempfile::TempDir, Workspace, String) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_project("Books", "Keeps the books").unwrap();
        (dir, ws, id)
    }

    #[test]
    fn secrets_are_named_in_the_manifest_without_their_value() {
        let (_dir, ws, id) = project();
        assert!(ws.project_secrets(&id).unwrap().is_empty());
        ws.set_project_secret(&id, "MONEYBIRD_TOKEN", " Moneybird API token ")
            .unwrap();
        ws.set_project_secret(&id, "BANK_KEY", "Bank").unwrap();
        ws.set_project_secret(&id, "BANK_KEY", "Bank API key").unwrap();
        let listed = ws.project_secrets(&id).unwrap();
        assert_eq!(
            listed,
            vec![
                ProjectSecret {
                    env: "BANK_KEY".into(),
                    name: "Bank API key".into()
                },
                ProjectSecret {
                    env: "MONEYBIRD_TOKEN".into(),
                    name: "Moneybird API token".into()
                },
            ]
        );
        assert_eq!(
            ws.read_project_json(&id).unwrap()[SECRETS]["BANK_KEY"],
            json!({ "name": "Bank API key" })
        );
        assert!(ws.remove_project_secret(&id, "BANK_KEY").unwrap());
        assert!(!ws.remove_project_secret(&id, "BANK_KEY").unwrap());
        assert!(ws.remove_project_secret(&id, "MONEYBIRD_TOKEN").unwrap());
        assert!(ws.read_project_json(&id).unwrap().get(SECRETS).is_none());
    }

    #[test]
    fn a_name_that_is_no_variable_is_kept_and_not_listed() {
        let (_dir, ws, id) = project();
        ws.set_project_field(&id, SECRETS, Some(json!({ "path": {"name": "Path"} })))
            .unwrap();
        ws.set_project_secret(&id, "MAIL_TOKEN", "Mail").unwrap();
        assert_eq!(ws.project_secrets(&id).unwrap().len(), 1);
        assert_eq!(
            ws.read_project_json(&id).unwrap()[SECRETS]["path"]["name"],
            "Path"
        );
    }

    #[test]
    fn a_secret_is_a_variable_of_its_own() {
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
