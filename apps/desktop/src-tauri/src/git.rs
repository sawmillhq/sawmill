//! The app's Git: libgit2, inside the app's own process (docsync's
//! [`LibGit`]).

use docsync::LibGit;
use docsync::git::{GitBackend, GitCall};

use crate::devlog;

/// The Git in use, e.g. "libgit2 1.9.7", for the developer panel.
pub fn description() -> Option<String> {
    LibGit::new().version().ok()
}

/// Every Git operation goes to the developer log. Successful ones are debug
/// entries (a sync does about ten); failures say why. Some failures are
/// normal, such as resolving a branch that doesn't exist yet.
fn trace(call: &GitCall) {
    let ms = call.duration.as_millis();
    match &call.error {
        None => devlog::debug("git", format!("{} ({ms} ms)", call.operation)),
        Some(error) => devlog::info(
            "git",
            format!(
                "{} failed ({ms} ms): {}",
                call.operation,
                devlog::short(error, 400)
            ),
        ),
    }
}

/// Git signed in to GitHub when the user is.
pub fn git() -> LibGit {
    local_git().with_credentials(crate::github::git_credentials)
}

/// [`git`] for work that stays on this device (the MCP server, which
/// commits but never syncs): it doesn't read the sign-in from the keychain.
pub fn local_git() -> LibGit {
    LibGit::new().with_tracer(trace)
}
