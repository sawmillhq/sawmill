//! Git-backed synchronization for document workspaces.
//!
//! A workspace is a directory of plain files (Markdown pages, JSON metadata
//! and database rows) inside a git repository. [`SyncEngine::sync`] commits
//! local edits, merges in what other devices pushed, resolves every conflict
//! automatically and pushes the result. Users never see git.
//!
//! See `docs/sync-design.md` in the repository for the design and the
//! guarantees the test suite checks.

// The app's MCP server calls it, and its stdout is the protocol.
#![deny(clippy::print_stdout)]

pub mod agent;
pub mod clock;
pub mod conflicts;
pub mod database;
pub mod database_page;
mod engine;
mod error;
pub mod folders;
pub mod front_matter;
pub mod git;
pub mod import;
pub mod inbox;
pub mod json_merge;
pub mod keep;
pub mod layout;
pub mod links;
mod merge;
pub mod people;
pub mod schedule;
pub mod scripts;
pub mod secrets;
pub mod skills;
pub mod tasks;
pub mod text_merge;
pub mod trash;
pub mod workspace;

pub use clock::{Clock, ManualClock, SystemClock};
pub use engine::{
    DEVICE_REFS, Editing, OTHER_CHANGES_LABEL, PERSON_ID_TRAILER, PageWrite, Person, RemoteCheck,
    RemoteLayout, SyncConfig, SyncEngine, SyncReport, WORKSPACE_FORMAT, prepare_folder_remote,
};
pub use error::{Error, Result};
pub use git::{GitBackend, LibGit};
pub use merge::{Resolution, ResolvedConflict};
pub use text_merge::{VersionLabel, Writer};
pub use workspace::Workspace;
