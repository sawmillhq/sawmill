//! [`LibGit`]: the [`GitBackend`] on libgit2, inside the app's own process,
//! so it also works where an app can't start other programs (iOS).

use std::path::{Path, PathBuf};
use std::sync::{Arc, Once};
use std::time::{Duration, Instant};

use git2::{Repository, RepositoryOpenFlags};

use super::Oid;
use crate::{Error, Result};

mod backend;
mod history;
mod packs;
mod transfer;

/// libgit2 waits this long to connect to a server, then this long for
/// each read, so a dead connection fails a sync instead of hanging it.
const CONNECT_TIMEOUT_MS: i32 = 15_000;
const READ_TIMEOUT_MS: i32 = 20_000;

/// One operation, as reported to a [`LibGit::with_tracer`] callback.
#[derive(Debug, Clone)]
pub struct GitCall {
    /// What was done, such as `fetch origin main`.
    pub operation: String,
    pub duration: Duration,
    /// Why it failed. Never holds a credential.
    pub error: Option<String>,
}

type TraceFn = dyn Fn(&GitCall) + Send + Sync;
type CredentialsFn = dyn Fn(&str) -> Option<(String, String)> + Send + Sync;

/// [`GitBackend`](super::GitBackend) on libgit2.
///
/// The user's own git configuration (global and system) is never read, and
/// a repository's own `.git/config` can't start programs: libgit2 runs no
/// hooks, no fsmonitor and no credential helpers. A symlink in the history
/// is checked out as a plain file holding its target (`core.symlinks`
/// false), so nothing written into a workspace can be led outside it.
#[derive(Clone, Default)]
pub struct LibGit {
    credentials: Option<Arc<CredentialsFn>>,
    tracer: Option<Arc<TraceFn>>,
}

impl std::fmt::Debug for LibGit {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("LibGit")
    }
}

impl LibGit {
    pub fn new() -> Self {
        setup();
        Self::default()
    }

    /// The user name and password for a remote, read when it asks for them:
    /// `source` gets the remote's URL, so it can give a token only to the
    /// host it's for. It's read again on every request, for a token that
    /// changes while the app runs.
    pub fn with_credentials(
        mut self,
        source: impl Fn(&str) -> Option<(String, String)> + Send + Sync + 'static,
    ) -> Self {
        self.credentials = Some(Arc::new(source));
        self
    }

    /// Call `trace` after every operation, for a developer log.
    pub fn with_tracer(mut self, trace: impl Fn(&GitCall) + Send + Sync + 'static) -> Self {
        self.tracer = Some(Arc::new(trace));
        self
    }

    /// Run `work`, naming it `operation` in its error and in the trace.
    fn traced<T>(&self, operation: &str, work: impl FnOnce() -> Result<T>) -> Result<T> {
        let started = Instant::now();
        let result = work().map_err(|e| match e {
            Error::Git {
                command,
                status,
                stderr,
            } if command.is_empty() => Error::Git {
                command: operation.to_string(),
                status,
                stderr,
            },
            other => other,
        });
        if let Some(trace) = &self.tracer {
            trace(&GitCall {
                operation: operation.to_string(),
                duration: started.elapsed(),
                error: result.as_ref().err().map(|e| e.to_string()),
            });
        }
        result
    }

    /// [`LibGit::traced`] with the repository at `repo` open.
    fn with_repo<T>(
        &self,
        operation: &str,
        repo: &Path,
        work: impl FnOnce(&Repository) -> Result<T>,
    ) -> Result<T> {
        self.traced(operation, || work(&open(repo)?))
    }
}

/// Settings for the whole process, made once: no user or system git
/// configuration, and time limits on the network.
fn setup() {
    static SETUP: Once = Once::new();
    SETUP.call_once(|| {
        // SAFETY: these change libgit2's global options; nothing else in
        // the process uses libgit2 while `Once` runs this.
        unsafe {
            for level in [
                git2::ConfigLevel::System,
                git2::ConfigLevel::XDG,
                git2::ConfigLevel::Global,
            ] {
                let _ = git2::opts::set_search_path(level, "");
            }
            let _ = git2::opts::set_server_connect_timeout_in_milliseconds(CONNECT_TIMEOUT_MS);
            let _ = git2::opts::set_server_timeout_in_milliseconds(READ_TIMEOUT_MS);
        }
    });
}

/// Open the repository at `path` (its working tree, or a bare one), never
/// one above it.
fn open(path: &Path) -> Result<Repository> {
    let repo = Repository::open_ext(path, RepositoryOpenFlags::NO_SEARCH, std::iter::empty::<&str>())?;
    if !repo.is_bare() {
        keep_symlinks_off(&repo)?;
    }
    Ok(repo)
}

/// Make `core.symlinks` false in the repository's own config, once.
fn keep_symlinks_off(repo: &Repository) -> Result<()> {
    let mut config = repo.config()?;
    if !matches!(config.get_bool("core.symlinks"), Ok(false)) {
        config.set_bool("core.symlinks", false)?;
    }
    Ok(())
}

impl From<git2::Error> for Error {
    /// The operation's name is filled in by [`LibGit::traced`].
    fn from(e: git2::Error) -> Self {
        Error::Git {
            command: String::new(),
            status: Some(e.raw_code()),
            stderr: e.message().to_string(),
        }
    }
}

fn to_git2(oid: &Oid) -> Result<git2::Oid> {
    git2::Oid::from_str(oid.as_str())
        .map_err(|_| Error::InvalidState(format!("not an object id: {}", oid.as_str())))
}

fn from_git2(oid: git2::Oid) -> Oid {
    Oid::new(oid.to_string())
}

/// A file mode as git writes it, e.g. `100644`.
fn mode_string(mode: u32) -> String {
    format!("{mode:06o}")
}

fn is_within(path: &str, prefix: &str) -> bool {
    path == prefix || (path.starts_with(prefix) && path.as_bytes().get(prefix.len()) == Some(&b'/'))
}

/// The person's own name and email from their git configuration
/// (`~/.gitconfig`, or `~/.config/git/config`), for naming their edits
/// before they sign in. Read from the files themselves: [`LibGit`] keeps
/// libgit2 away from them.
pub fn user_identity() -> (Option<String>, Option<String>) {
    let Some(home) = std::env::home_dir() else {
        return (None, None);
    };
    let xdg = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".config"));
    let Ok(mut config) = git2::Config::new() else {
        return (None, None);
    };
    for (file, level) in [
        (xdg.join("git").join("config"), git2::ConfigLevel::XDG),
        (home.join(".gitconfig"), git2::ConfigLevel::Global),
    ] {
        if file.is_file() {
            let _ = config.add_file(&file, level, false);
        }
    }
    let read = |key: &str| {
        config
            .get_string(key)
            .ok()
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty())
    };
    (read("user.name"), read("user.email"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::GitBackend;

    #[test]
    fn prefix_matching_respects_path_components() {
        assert!(is_within("pages/abc/meta.json", "pages/abc"));
        assert!(is_within("pages/abc", "pages/abc"));
        assert!(!is_within("pages/abcd/meta.json", "pages/abc"));
    }

    #[test]
    fn reading_the_status_leaves_the_index_alone() {
        let dir = tempfile::tempdir().unwrap();
        let git = LibGit::new();
        git.init(dir.path(), "main").unwrap();
        let file = dir.path().join("page.md");
        std::fs::write(&file, "text").unwrap();
        git.stage_all(dir.path()).unwrap();
        // The same text with another time: libgit2 would refresh its entry.
        let earlier = std::time::SystemTime::now() - Duration::from_secs(3600);
        std::fs::File::options()
            .write(true)
            .open(&file)
            .unwrap()
            .set_modified(earlier)
            .unwrap();
        let index = dir.path().join(".git").join("index");
        let before = std::fs::read(&index).unwrap();
        assert!(git.has_changes(dir.path()).unwrap());
        assert!(std::fs::read(&index).unwrap() == before, "the index was written");
    }
}
