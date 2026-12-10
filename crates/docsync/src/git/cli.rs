use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::AtomicU64;

use super::GitBackend;
use crate::error::IoContext;
use crate::{Error, Result};

mod backend;

/// `merge-file --object-id` needs 2.43; `merge-tree --write-tree` needs 2.38.
const MIN_VERSION: (u32, u32) = (2, 43);

#[cfg(windows)]
const NULL_DEVICE: &str = "NUL";
#[cfg(not(windows))]
const NULL_DEVICE: &str = "/dev/null";

/// Settings applied to every command, so behaviour does not depend on the
/// user's own git configuration.
const FIXED_CONFIG: &[(&str, &str)] = &[
    ("core.autocrlf", "false"),
    ("core.safecrlf", "false"),
    ("core.quotepath", "false"),
    ("core.hooksPath", NULL_DEVICE),
    // A symlink in the history is checked out as a plain file holding its
    // target, so nothing written into the workspace can be led outside it.
    ("core.symlinks", "false"),
    ("merge.renames", "false"),
    ("merge.conflictStyle", "merge"),
    ("init.defaultBranch", "main"),
    ("user.name", "docsync"),
    ("user.email", "docsync@localhost"),
];

/// Environment variables that would redirect git to another repository,
/// index or configuration if inherited from the parent process.
const SCRUBBED_ENV: &[&str] = &[
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES",
    "GIT_NAMESPACE",
    "GIT_CONFIG",
    "GIT_CONFIG_PARAMETERS",
    "GIT_AUTHOR_NAME",
    "GIT_AUTHOR_EMAIL",
    "GIT_AUTHOR_DATE",
    "GIT_COMMITTER_NAME",
    "GIT_COMMITTER_EMAIL",
    "GIT_COMMITTER_DATE",
];

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// [`GitBackend`] that runs a specific `git` executable, normally the one
/// bundled with the application.
///
/// The user's global and system git configuration is ignored. Use
/// [`CliGit::with_config`] for anything the app needs to add, such as an
/// authentication header; values are passed via the environment, not the
/// command line, so they do not show up in process listings.
#[derive(Debug, Clone)]
pub struct CliGit {
    binary: PathBuf,
    extra_config: Vec<(String, String)>,
    extra_env: Vec<(std::ffi::OsString, std::ffi::OsString)>,
    config_source: Option<ConfigSource>,
    tracer: Option<Tracer>,
}

/// One git command, as reported to a [`CliGit::with_tracer`] callback.
#[derive(Debug, Clone)]
pub struct GitCall {
    pub args: Vec<String>,
    /// The exit code, or `None` when git couldn't be started or was killed.
    pub exit_code: Option<i32>,
    pub duration: std::time::Duration,
    /// What git wrote to stderr (trimmed). Never contains stdin or config
    /// values, so tokens passed through [`CliGit::with_config`] stay out.
    pub stderr: String,
}

type TraceFn = dyn Fn(&GitCall) + Send + Sync;

#[derive(Clone)]
struct Tracer(std::sync::Arc<TraceFn>);

impl std::fmt::Debug for Tracer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Tracer")
    }
}

type ConfigFn = dyn Fn(&[&str]) -> Vec<(String, String)> + Send + Sync;

#[derive(Clone)]
struct ConfigSource(std::sync::Arc<ConfigFn>);

impl std::fmt::Debug for ConfigSource {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("ConfigSource")
    }
}

impl CliGit {
    pub fn new(binary: impl Into<PathBuf>) -> Self {
        Self {
            binary: binary.into(),
            extra_config: Vec::new(),
            extra_env: Vec::new(),
            config_source: None,
            tracer: None,
        }
    }

    /// The `git` found on `PATH`. Meant for development and tests; the app
    /// should point [`CliGit::new`] at its bundled binary.
    pub fn from_path() -> Self {
        Self::new("git")
    }

    pub fn with_config(mut self, key: impl Into<String>, value: impl Into<String>) -> Self {
        self.extra_config.push((key.into(), value.into()));
        self
    }

    /// Set an environment variable for every command. A git that is not
    /// installed in the usual place needs a few, such as `GIT_EXEC_PATH`.
    pub fn with_env(
        mut self,
        key: impl Into<std::ffi::OsString>,
        value: impl Into<std::ffi::OsString>,
    ) -> Self {
        self.extra_env.push((key.into(), value.into()));
        self
    }

    /// Settings read again before every command, for values that change
    /// while the app runs, such as an access token that expires. `source`
    /// gets the command's arguments, so it can give settings only to the
    /// commands that need them. They come after [`CliGit::with_config`]
    /// settings and, like them, are passed through the environment.
    pub fn with_config_source(
        mut self,
        source: impl Fn(&[&str]) -> Vec<(String, String)> + Send + Sync + 'static,
    ) -> Self {
        self.config_source = Some(ConfigSource(std::sync::Arc::new(source)));
        self
    }

    /// Call `trace` after every git command, for a developer log.
    pub fn with_tracer(mut self, trace: impl Fn(&GitCall) + Send + Sync + 'static) -> Self {
        self.tracer = Some(Tracer(std::sync::Arc::new(trace)));
        self
    }

    pub fn binary(&self) -> &Path {
        &self.binary
    }

    /// Fail unless the binary is recent enough for the engine.
    pub fn check_version(&self) -> Result<String> {
        let version = self.version()?;
        match parse_version(&version) {
            Some(found) if found >= MIN_VERSION => Ok(version),
            _ => Err(Error::UnsupportedGitVersion {
                found: version,
                required: format!("{}.{}", MIN_VERSION.0, MIN_VERSION.1),
            }),
        }
    }

    fn command(&self, repo: Option<&Path>, args: &[&str]) -> Command {
        let mut cmd = Command::new(&self.binary);
        if let Some(repo) = repo {
            cmd.arg("-C").arg(repo);
        }
        for var in SCRUBBED_ENV {
            cmd.env_remove(var);
        }
        cmd.env("LC_ALL", "C")
            .env("LANGUAGE", "C")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", NULL_DEVICE);
        for (key, value) in &self.extra_env {
            cmd.env(key, value);
        }

        let dynamic = self
            .config_source
            .as_ref()
            .map(|s| (s.0)(args))
            .unwrap_or_default();
        let config: Vec<(&str, &str)> = FIXED_CONFIG
            .iter()
            .copied()
            .chain(self.extra_config.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .chain(dynamic.iter().map(|(k, v)| (k.as_str(), v.as_str())))
            .collect();
        cmd.env("GIT_CONFIG_COUNT", config.len().to_string());
        for (i, (key, value)) in config.iter().enumerate() {
            cmd.env(format!("GIT_CONFIG_KEY_{i}"), key)
                .env(format!("GIT_CONFIG_VALUE_{i}"), value);
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        cmd
    }

    /// Run a command and return its output whatever the exit status.
    fn exec(
        &self,
        repo: Option<&Path>,
        args: &[&str],
        stdin: Option<&[u8]>,
        env: &[(&str, &str)],
    ) -> Result<Output> {
        let Some(tracer) = &self.tracer else {
            return self.exec_untraced(repo, args, stdin, env);
        };
        let started = std::time::Instant::now();
        let result = self.exec_untraced(repo, args, stdin, env);
        let (exit_code, stderr) = match &result {
            Ok(out) => (out.status.code(), stderr_of(out)),
            Err(e) => (None, e.to_string()),
        };
        (tracer.0)(&GitCall {
            args: args.iter().map(|a| a.to_string()).collect(),
            exit_code,
            duration: started.elapsed(),
            stderr,
        });
        result
    }

    fn exec_untraced(
        &self,
        repo: Option<&Path>,
        args: &[&str],
        stdin: Option<&[u8]>,
        env: &[(&str, &str)],
    ) -> Result<Output> {
        let mut cmd = self.command(repo, args);
        cmd.args(args);
        for (key, value) in env {
            cmd.env(key, value);
        }
        if stdin.is_some() {
            cmd.stdin(Stdio::piped());
        }
        let mut child = cmd.spawn().at(&self.binary)?;
        if let Some(data) = stdin {
            let mut pipe = child.stdin.take().expect("stdin is piped");
            let data = data.to_vec();
            // Write from another thread so a full stdout pipe cannot deadlock us.
            let writer = std::thread::spawn(move || pipe.write_all(&data));
            let output = child.wait_with_output().at(&self.binary)?;
            writer
                .join()
                .map_err(|_| Error::Other("stdin writer panicked".into()))?
                .at(&self.binary)?;
            Ok(output)
        } else {
            child.wait_with_output().at(&self.binary)
        }
    }

    /// Run a command that must succeed and return its stdout.
    fn run(
        &self,
        repo: Option<&Path>,
        args: &[&str],
        stdin: Option<&[u8]>,
        env: &[(&str, &str)],
    ) -> Result<Vec<u8>> {
        let output = self.exec(repo, args, stdin, env)?;
        if output.status.success() {
            Ok(output.stdout)
        } else {
            Err(git_error(args, &output))
        }
    }

    fn run_str(&self, repo: &Path, args: &[&str]) -> Result<String> {
        let out = self.run(Some(repo), args, None, &[])?;
        Ok(String::from_utf8_lossy(&out).trim().to_string())
    }
}

fn git_error(args: &[&str], output: &Output) -> Error {
    Error::Git {
        command: args.join(" "),
        status: output.status.code(),
        stderr: String::from_utf8_lossy(&output.stderr).trim().to_string(),
    }
}

fn stderr_of(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).trim().to_string()
}

fn fs_create_dir(path: &Path) -> Result<()> {
    std::fs::create_dir_all(path).at(path)
}

fn path_str(path: &Path) -> Result<&str> {
    path.to_str()
        .ok_or_else(|| Error::InvalidState(format!("path is not UTF-8: {}", path.display())))
}

pub(crate) fn parse_version(version: &str) -> Option<(u32, u32)> {
    let token = version
        .split_whitespace()
        .find(|t| t.starts_with(|c: char| c.is_ascii_digit()))?;
    let mut parts = token.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    Some((major, minor))
}

/// Split NUL-terminated output into UTF-8 records.
fn nul_records(out: &[u8]) -> impl Iterator<Item = String> + '_ {
    out.split(|b| *b == 0)
        .filter(|r| !r.is_empty())
        .map(|r| String::from_utf8_lossy(r).into_owned())
}

fn is_within(path: &str, prefix: &str) -> bool {
    path == prefix || (path.starts_with(prefix) && path.as_bytes().get(prefix.len()) == Some(&b'/'))
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::Ordering;

    use super::*;

    #[test]
    fn reports_every_command_to_the_tracer() {
        let calls = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let seen = calls.clone();
        let git = CliGit::from_path().with_tracer(move |call| seen.lock().unwrap().push(call.clone()));
        git.version().unwrap();
        let dir = std::env::temp_dir();
        // Fails inside git (no such directory); resolve() reports that as "not found".
        assert_eq!(
            git.resolve(&dir.join("not-a-repo-docsync-test"), "HEAD").unwrap(),
            None
        );

        let calls = calls.lock().unwrap();
        assert_eq!(calls.len(), 2);
        assert_eq!(calls[0].args, ["--version"]);
        assert_eq!(calls[0].exit_code, Some(0));
        assert!(
            calls[1].exit_code != Some(0) && !calls[1].stderr.is_empty(),
            "{:?}",
            calls[1]
        );
    }

    #[test]
    fn reads_the_config_source_before_every_command() {
        let counter = std::sync::Arc::new(AtomicU64::new(0));
        let seen = counter.clone();
        let git = CliGit::from_path().with_config_source(move |args| {
            let n = seen.fetch_add(1, Ordering::SeqCst) + 1;
            vec![("docsync.test".into(), format!("value-{n} for {}", args[0]))]
        });
        let read = || {
            let out = git
                .exec(None, &["config", "--get", "docsync.test"], None, &[])
                .unwrap();
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        };
        assert_eq!(read(), "value-1 for config");
        assert_eq!(read(), "value-2 for config");
    }

    #[test]
    fn passes_extra_environment_variables() {
        // GIT_CONFIG_PARAMETERS is scrubbed from the inherited environment,
        // but one set with with_env must reach git.
        let git = CliGit::from_path().with_env("GIT_CONFIG_PARAMETERS", "'docsync.fromenv'='yes'");
        let out = git
            .exec(None, &["config", "--get", "docsync.fromenv"], None, &[])
            .unwrap();
        assert_eq!(String::from_utf8(out.stdout).unwrap().trim(), "yes");
    }

    #[test]
    fn parses_versions() {
        assert_eq!(parse_version("2.56.1"), Some((2, 56)));
        assert_eq!(parse_version("2.39.5 (Apple Git-154)"), Some((2, 39)));
        assert_eq!(parse_version("2.45.2.windows.1"), Some((2, 45)));
        assert_eq!(parse_version("garbage"), None);
    }

    #[test]
    fn prefix_matching_respects_path_components() {
        assert!(is_within("pages/abc/meta.json", "pages/abc"));
        assert!(is_within("pages/abc", "pages/abc"));
        assert!(!is_within("pages/abcd/meta.json", "pages/abc"));
    }
}
