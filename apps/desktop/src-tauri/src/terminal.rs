//! "Open in terminal": a new window of the device's terminal in a workspace's
//! folder, for whoever would rather work there (instead of a terminal built
//! into the app).
//!
//! The folder never goes into the terminal's arguments, only into its
//! working directory: a folder's name can hold what a terminal would read as
//! an option or, for Windows Terminal, a `;` that starts another command.

use std::io;
use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::State;

use crate::commands::{AppState, CmdResult, blocking, text};

/// Open a new terminal window in a workspace's folder.
#[tauri::command]
pub async fn open_workspace_terminal(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<()> {
    let (engine, _) = state.engine(&workspace)?;
    blocking("open_workspace_terminal", move || {
        open_in(&candidates(std::env::var("TERMINAL").ok()), engine.root()).map_err(text)
    })
    .await
}

/// A terminal to try: its program and the arguments that open it in its
/// working directory.
type Candidate = (String, Vec<&'static str>);

fn candidate(program: &str, args: &[&'static str]) -> Candidate {
    (program.to_string(), args.to_vec())
}

/// Terminal on macOS. `open` hands the folder to it, so it opens there even
/// when Terminal was already running.
#[cfg(target_os = "macos")]
fn candidates(_terminal: Option<String>) -> Vec<Candidate> {
    vec![candidate("open", &["-a", "Terminal", "."])]
}

/// Windows Terminal where there is one (Windows 11 has it), else a console
/// of its own (`start` in a `cmd` opens it in the working directory).
#[cfg(windows)]
fn candidates(_terminal: Option<String>) -> Vec<Candidate> {
    vec![
        candidate("wt.exe", &["-d", "."]),
        candidate("cmd.exe", &["/c", "start", "cmd.exe"]),
    ]
}

/// The person's `$TERMINAL`, Debian's chosen one, then the terminals of the
/// common desktops. Each starts in its working directory.
#[cfg(not(any(target_os = "macos", windows)))]
fn candidates(terminal: Option<String>) -> Vec<Candidate> {
    let known = [
        "x-terminal-emulator",
        "gnome-terminal",
        "kgx",
        "konsole",
        "xfce4-terminal",
        "mate-terminal",
        "lxterminal",
        "tilix",
        "alacritty",
        "kitty",
        "wezterm",
        "foot",
        "xterm",
    ];
    terminal
        .filter(|t| !t.trim().is_empty())
        .into_iter()
        .chain(known.iter().map(|k| k.to_string()))
        .map(|program| candidate(&program, &[]))
        .collect()
}

/// Start the first candidate that exists, in `dir`. It isn't waited for (a
/// terminal runs until it's closed), but reaped on a thread of its own.
fn open_in(candidates: &[Candidate], dir: &Path) -> io::Result<()> {
    for (program, args) in candidates {
        match Command::new(program).args(args).current_dir(dir).spawn() {
            Ok(mut child) => {
                std::thread::spawn(move || child.wait());
                return Ok(());
            }
            Err(e) if e.kind() == io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e),
        }
    }
    Err(io::Error::new(
        io::ErrorKind::NotFound,
        "no terminal was found on this device",
    ))
}

#[cfg(all(test, unix))]
mod tests {
    use std::fs;
    use std::os::unix::fs::PermissionsExt;
    use std::time::{Duration, Instant};

    use super::*;

    #[test]
    fn the_first_terminal_found_opens_in_the_folder() {
        let scratch = tempfile::tempdir().unwrap();
        let folder = scratch.path().join("a space; with --odd name");
        fs::create_dir(&folder).unwrap();
        let said = scratch.path().join("said");
        let terminal = scratch.path().join("terminal");
        fs::write(
            &terminal,
            format!("#!/bin/sh\npwd > '{}.tmp'\nmv '{0}.tmp' '{0}'\n", said.display()),
        )
        .unwrap();
        fs::set_permissions(&terminal, fs::Permissions::from_mode(0o755)).unwrap();

        let missing = candidate("no-such-terminal-anywhere", &[]);
        open_in(&[missing, candidate(terminal.to_str().unwrap(), &[])], &folder).unwrap();

        let start = Instant::now();
        while !said.exists() && start.elapsed() < Duration::from_secs(10) {
            std::thread::sleep(Duration::from_millis(20));
        }
        let pwd = fs::read_to_string(&said).unwrap();
        assert_eq!(
            fs::canonicalize(pwd.trim()).unwrap(),
            fs::canonicalize(&folder).unwrap()
        );
    }

    #[test]
    fn no_terminal_says_so() {
        let scratch = tempfile::tempdir().unwrap();
        let e = open_in(&[candidate("no-such-terminal-anywhere", &[])], scratch.path()).unwrap_err();
        assert_eq!(e.kind(), io::ErrorKind::NotFound);
    }

    #[cfg(not(target_os = "macos"))]
    #[test]
    fn terminal_from_the_environment_goes_first() {
        let list = candidates(Some("my-term".into()));
        assert_eq!(list[0].0, "my-term");
        assert_eq!(candidates(Some(" ".into()))[0].0, "x-terminal-emulator");
    }
}
