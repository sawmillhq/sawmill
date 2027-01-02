//! A project's code in the space (`docs/agents-design.md`, "Built-in
//! skills"): `projects/<id>/scripts/<name>/`, which syncs like any file
//! so every device and everyone in the space has it. Two kinds of file in
//! there stay on the device that made them:
//!
//! - **The runtime** (installed packages, virtual environments, caches,
//!   build output): its folders are ignored ([`RUNTIME_DIRS`]), through the
//!   repository's own `.git/info/exclude`, which never syncs.
//! - **What's held back:** a file larger than [`MAX_SCRIPT_FILE`], or one
//!   that looks like it holds a secret (a key, a token, a `.env`). It is
//!   never committed, so it can't reach another device or the history.
//!   One that was committed before keeps that version.
//!
//! The engine applies both before every commit ([`crate::SyncEngine`]).

use std::fs;
use std::path::{Component, Path, PathBuf};

use crate::Result;
use crate::error::IoContext;
use crate::layout::PROJECTS_DIR;
use crate::workspace::Workspace;

/// The folder of a project's code, beside its skills.
pub const PROJECT_SCRIPTS: &str = "scripts";
/// A file in a project's scripts larger than this, in bytes, stays on the
/// device: code is small, and an export or a model doesn't belong in git.
pub const MAX_SCRIPT_FILE: u64 = 1024 * 1024;

/// Folders in a project's scripts that hold its runtime, never its code.
pub const RUNTIME_DIRS: [&str; 13] = [
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    ".pytest_cache",
    ".mypy_cache",
    ".ruff_cache",
    ".cache",
    ".next",
    "target",
    "dist",
    "build",
    "out",
];

/// Why a file in a project's scripts stays on the device.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Reason {
    TooLarge,
    Secret,
}

/// A file in a project's scripts that isn't committed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HeldBack {
    /// From the space's top, with `/` between folders.
    pub path: String,
    pub reason: Reason,
}

/// Whether `path` (from the space's top) is in a runtime folder of an
/// project's scripts, which never syncs. For a watcher, so a package
/// install isn't taken for edits.
pub fn is_runtime(path: &Path) -> bool {
    let parts: Vec<&str> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(name) => name.to_str(),
            _ => None,
        })
        .collect();
    parts.windows(3).enumerate().any(|(at, w)| {
        w[0] == PROJECTS_DIR
            && w[2] == PROJECT_SCRIPTS
            && parts[at + 3..].iter().any(|dir| RUNTIME_DIRS.contains(dir))
    })
}

/// The ignore rules for the runtime folders and the files held back, as
/// `.git/info/exclude` takes them.
pub(crate) fn exclude_rules(held: &[HeldBack]) -> String {
    let mut rules = String::new();
    for dir in RUNTIME_DIRS {
        rules.push_str(&format!("/{PROJECTS_DIR}/*/{PROJECT_SCRIPTS}/**/{dir}/\n"));
    }
    rules.push_str(&format!("/{PROJECTS_DIR}/*/{PROJECT_SCRIPTS}/**/*.pyc\n"));
    for file in held {
        rules.push('/');
        for c in file.path.chars() {
            if matches!(c, '*' | '?' | '[' | ']' | '\\' | '!' | '#') {
                rules.push('\\');
            }
            rules.push(c);
        }
        rules.push('\n');
    }
    rules
}

impl Workspace {
    /// Where project `project` keeps its code.
    pub fn project_scripts_dir(&self, project: &str) -> Result<PathBuf> {
        Ok(self.project_dir(project)?.join(PROJECT_SCRIPTS))
    }

    /// The files in every project's scripts that stay on this device, by
    /// path. Runtime folders aren't looked in, nor what a symlink leads to.
    pub fn held_back_scripts(&self) -> Result<Vec<HeldBack>> {
        let mut held = Vec::new();
        for project in self.list_projects()? {
            let dir = self.project_scripts_dir(&project)?;
            let top = format!("{PROJECTS_DIR}/{project}/{PROJECT_SCRIPTS}");
            check_folder(&dir, &top, &mut held)?;
        }
        held.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(held)
    }
}

fn check_folder(dir: &Path, prefix: &str, held: &mut Vec<HeldBack>) -> Result<()> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(e) => return Err(e).at(dir),
    };
    for entry in entries {
        let entry = entry.at(dir)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        let path = format!("{prefix}/{name}");
        let kind = entry.file_type().at(entry.path())?;
        if kind.is_dir() {
            if !RUNTIME_DIRS.contains(&name.as_str()) {
                check_folder(&entry.path(), &path, held)?;
            }
        } else if kind.is_file() {
            let size = entry.metadata().at(entry.path())?.len();
            let reason = if size > MAX_SCRIPT_FILE {
                Some(Reason::TooLarge)
            } else if secret_name(&name) || fs::read(entry.path()).is_ok_and(|bytes| secret_text(&bytes)) {
                Some(Reason::Secret)
            } else {
                None
            };
            if let Some(reason) = reason {
                held.push(HeldBack { path, reason });
            }
        }
    }
    Ok(())
}

/// A file whose name says it holds credentials: `.env` (but not
/// `.env.example`), keys and certificates with their private parts, and
/// the files sign-in libraries keep tokens in.
fn secret_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    let example = ["example", "sample", "template"]
        .iter()
        .any(|w| lower.contains(w));
    let env = lower == ".env" || (lower.starts_with(".env.") && !example);
    let key = [".pem", ".key", ".p12", ".pfx", ".keystore"]
        .iter()
        .any(|ext| lower.ends_with(ext));
    let ssh = ["id_rsa", "id_dsa", "id_ecdsa", "id_ed25519"]
        .iter()
        .any(|k| lower.starts_with(k) && !lower.ends_with(".pub"));
    let tokens = lower.ends_with(".json")
        && [
            "credentials",
            "client_secret",
            "token",
            "service-account",
            "service_account",
        ]
        .iter()
        .any(|w| lower.contains(w));
    env || key || ssh || tokens || lower == ".netrc" || lower == ".npmrc" || lower == ".pypirc"
}

/// Text that holds what only a secret looks like: a private key, or a
/// token in a well-known service's format.
fn secret_text(bytes: &[u8]) -> bool {
    let text = String::from_utf8_lossy(bytes);
    if text.contains("PRIVATE KEY-----") {
        return true;
    }
    // A prefix, and how many token characters follow it at least.
    const TOKENS: [(&str, usize); 9] = [
        ("AKIA", 16),
        ("ghp_", 30),
        ("gho_", 30),
        ("github_pat_", 30),
        ("glpat-", 20),
        ("sk-ant-", 30),
        ("sk_live_", 20),
        ("xoxb-", 20),
        ("AIza", 35),
    ];
    TOKENS.iter().any(|(prefix, length)| {
        text.match_indices(prefix).any(|(at, _)| {
            let starts_word = text[..at]
                .chars()
                .next_back()
                .is_none_or(|c| !c.is_ascii_alphanumeric());
            let rest = &text[at + prefix.len()..];
            starts_word
                && rest
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .count()
                    >= *length
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::project::PROJECT_SKILLS;

    #[test]
    fn runtime_folders_are_known_by_their_place() {
        for path in [
            "projects/a1/scripts/node_modules/x/index.js",
            "projects/a1/scripts/report/.venv/bin/python",
            "projects/a1/scripts/report/__pycache__/main.cpython-313.pyc",
        ] {
            assert!(is_runtime(Path::new(path)), "{path}");
        }
        for path in [
            "projects/a1/scripts/report/main.py",
            "projects/a1/scripts/build.py",
            "projects/a1/skills/build/SKILL.md",
            "pages/node_modules/page.md",
            "projects/a1/scripts",
        ] {
            assert!(!is_runtime(Path::new(path)), "{path}");
        }
        // As the watcher has them: from the top of the disk.
        assert!(is_runtime(Path::new(
            "/Users/me/Space/projects/a1/scripts/x/node_modules/y"
        )));
    }

    #[test]
    fn secrets_are_known_by_name_or_by_what_they_hold() {
        for name in [
            ".env",
            ".env.local",
            "server.pem",
            "id_ed25519",
            "credentials.json",
            "token.json",
            ".netrc",
        ] {
            assert!(secret_name(name), "{name}");
        }
        for name in [
            ".env.example",
            "id_ed25519.pub",
            "main.py",
            "package.json",
            "tokenizer.py",
            "keys.md",
        ] {
            assert!(!secret_name(name), "{name}");
        }
        for text in [
            "-----BEGIN OPENSSH PRIVATE KEY-----\nabc",
            "KEY = \"AKIAABCDEFGHIJKLMNOP\"",
            "token: ghp_abcdefghijklmnopqrstuvwxyz0123456789",
            "client = Anthropic(api_key=\"sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123\")",
        ] {
            assert!(secret_text(text.as_bytes()), "{text}");
        }
        for text in [
            "api_key = os.environ[\"ANTHROPIC_API_KEY\"]",
            "AKIA is how AWS keys start",
            "task-ghp_short",
            "def risk_ant_colony(): pass",
        ] {
            assert!(!secret_text(text.as_bytes()), "{text}");
        }
    }

    #[test]
    fn held_back_files_are_escaped_in_the_rules() {
        let held = [HeldBack {
            path: "projects/a1/scripts/x/[draft] #1.env".into(),
            reason: Reason::Secret,
        }];
        let rules = exclude_rules(&held);
        assert!(rules.contains("/projects/*/scripts/**/node_modules/\n"));
        assert!(rules.ends_with("/projects/a1/scripts/x/\\[draft\\] \\#1.env\n"));
    }

    #[test]
    fn large_files_and_secrets_in_scripts_are_held_back() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let project = ws.create_project("Videos", "").unwrap();
        let scripts = ws.project_scripts_dir(&project).unwrap();
        fs::create_dir_all(scripts.join("stats/node_modules/big")).unwrap();
        fs::write(scripts.join("stats/main.py"), "print('hi')").unwrap();
        fs::write(scripts.join("stats/.env"), "TOKEN=1").unwrap();
        fs::write(
            scripts.join("stats/export.csv"),
            vec![b'x'; MAX_SCRIPT_FILE as usize + 1],
        )
        .unwrap();
        fs::write(
            scripts.join("stats/node_modules/big/huge.bin"),
            vec![0u8; MAX_SCRIPT_FILE as usize + 1],
        )
        .unwrap();
        // Not a project's scripts: none of this applies.
        fs::create_dir_all(ws.project_dir(&project).unwrap().join(PROJECT_SKILLS)).unwrap();
        fs::write(
            ws.project_dir(&project)
                .unwrap()
                .join(PROJECT_SKILLS)
                .join(".env"),
            "x",
        )
        .unwrap();

        let top = format!("projects/{project}/scripts/stats");
        assert_eq!(
            ws.held_back_scripts().unwrap(),
            [
                HeldBack {
                    path: format!("{top}/.env"),
                    reason: Reason::Secret
                },
                HeldBack {
                    path: format!("{top}/export.csv"),
                    reason: Reason::TooLarge
                },
            ]
        );
    }
}
