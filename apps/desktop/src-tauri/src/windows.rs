//! The app's windows, each showing one workspace (product-design.md, "One
//! workspace in a window"). The main window is made at start, and "Open in
//! new window" makes more. Every workspace on the device stays open in the
//! Rust side whichever window shows it, so it keeps syncing.
//!
//! Kept here: which window shows which workspace, in the order they were
//! opened. A workspace shown in one window is brought forward rather than
//! shown in a second, and the window opened first runs the schedules of
//! every workspace (schedules.ts). The window hears of changes through
//! "windows-changed".

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewWindow, WebviewWindowBuilder};

use crate::commands::{AppState, CmdResult, text};
use crate::{devlog, new_windows, workspaces};

/// The window made at start.
pub const MAIN: &str = "main";
/// How the labels of the windows after it start (capabilities/default.json).
const MORE: &str = "space-";

/// A window and the workspace it shows (none yet while it starts).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub label: String,
    pub workspace: Option<PathBuf>,
}

/// The windows open, the first opened first.
#[derive(Default)]
pub struct Windows {
    list: Mutex<Vec<Shown>>,
    /// How many windows were made after the main one, for the next's label.
    made: Mutex<u32>,
}

impl Windows {
    fn add(&self, label: &str, workspace: Option<PathBuf>) {
        let mut list = self.list.lock().unwrap();
        list.retain(|w| w.label != label);
        list.push(Shown {
            label: label.into(),
            workspace,
        });
    }

    fn remove(&self, label: &str) {
        self.list.lock().unwrap().retain(|w| w.label != label);
    }

    /// The window other than `except` that shows `workspace`.
    fn showing(&self, workspace: &Path, except: Option<&str>) -> Option<String> {
        self.list
            .lock()
            .unwrap()
            .iter()
            .find(|w| {
                Some(w.label.as_str()) != except
                    && w.workspace
                        .as_deref()
                        .is_some_and(|p| workspaces::same(p, workspace))
            })
            .map(|w| w.label.clone())
    }

    /// `label` shows `workspace` now; false when another window does already.
    fn show(&self, label: &str, workspace: &Path) -> bool {
        if self.showing(workspace, Some(label)).is_some() {
            return false;
        }
        let mut list = self.list.lock().unwrap();
        match list.iter_mut().find(|w| w.label == label) {
            Some(w) => w.workspace = Some(workspace.to_path_buf()),
            None => list.push(Shown {
                label: label.into(),
                workspace: Some(workspace.to_path_buf()),
            }),
        }
        true
    }

    fn next_label(&self) -> String {
        let mut made = self.made.lock().unwrap();
        *made += 1;
        format!("{MORE}{made}")
    }

    fn list(&self) -> Vec<Shown> {
        self.list.lock().unwrap().clone()
    }
}

/// The main window, at start. Made here rather than by the config, to
/// answer the windows its pages ask for (new_windows.rs).
pub fn open_main<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    build(app, MAIN)?;
    app.state::<Windows>().add(MAIN, None);
    Ok(())
}

/// A window like the main one, labelled `label`.
fn build<R: Runtime>(app: &AppHandle<R>, label: &str) -> tauri::Result<WebviewWindow<R>> {
    let mut config = app
        .config()
        .app
        .windows
        .iter()
        .find(|w| w.label == MAIN)
        .expect("the config has the main window")
        .clone();
    config.label = label.into();
    let handle = app.clone();
    let mut builder = WebviewWindowBuilder::from_config(app, &config)?
        .on_new_window(move |url, _| new_windows::handle(&handle, url));
    // A little below and right of the window it's opened from, so both show.
    if label != MAIN
        && let Some(from) = focused(app)
        && let (Ok(at), Ok(scale)) = (from.outer_position(), from.scale_factor())
    {
        let at = at.to_logical::<f64>(scale);
        builder = builder.position(at.x + 28.0, at.y + 28.0);
        if let Ok(size) = from.inner_size() {
            let size = size.to_logical::<f64>(scale);
            builder = builder.inner_size(size.width, size.height);
        }
    }
    builder.build()
}

/// The window in front, for what the menu bar asks: the focused one, or the main one.
pub fn focused<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    let windows = app.webview_windows();
    windows
        .values()
        .find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| windows.get(MAIN))
        .or_else(|| windows.values().next())
        .cloned()
}

fn bring_forward<R: Runtime>(app: &AppHandle<R>, label: &str) {
    if let Some(window) = app.get_webview_window(label) {
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn changed<R: Runtime>(app: &AppHandle<R>) {
    let _ = app.emit("windows-changed", app.state::<Windows>().list());
}

/// A window closed: it shows nothing any more.
pub fn closed<R: Runtime>(app: &AppHandle<R>, label: &str) {
    app.state::<Windows>().remove(label);
    changed(app);
}

/// The windows open and what each shows, the first opened first.
#[tauri::command]
pub fn window_list(windows: State<'_, Windows>) -> Vec<Shown> {
    windows.list()
}

/// The window that asks shows `workspace` from now on. When another window
/// shows it already, that one comes forward instead, and the answer is false.
#[tauri::command]
pub fn window_show(
    app: AppHandle,
    window: WebviewWindow,
    windows: State<'_, Windows>,
    workspace: PathBuf,
) -> bool {
    if let Some(other) = windows.showing(&workspace, Some(window.label())) {
        bring_forward(&app, &other);
        return false;
    }
    windows.show(window.label(), &workspace);
    changed(&app);
    true
}

/// "Open in new window": a window of its own for `workspace`, or the one
/// that shows it already, brought forward.
#[tauri::command]
pub fn window_open(
    app: AppHandle,
    state: State<'_, AppState>,
    windows: State<'_, Windows>,
    workspace: PathBuf,
) -> CmdResult<()> {
    state.with(&workspace, |_| ())?;
    if let Some(other) = windows.showing(&workspace, None) {
        bring_forward(&app, &other);
        return Ok(());
    }
    let label = windows.next_label();
    // Listed before it loads, so it finds what it shows.
    windows.add(&label, Some(workspace.clone()));
    if let Err(e) = build(&app, &label) {
        windows.remove(&label);
        return Err(text(e));
    }
    devlog::info("app", format!("Opened {} in a new window", workspace.display()));
    changed(&app);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_workspace_shows_in_one_window_only() {
        let windows = Windows::default();
        windows.add(MAIN, None);
        assert!(windows.show(MAIN, Path::new("/a")));
        let second = windows.next_label();
        assert_eq!(second, "space-1");
        windows.add(&second, Some("/b".into()));
        // The second window can't take what the first shows, nor the first the second's.
        assert!(!windows.show(&second, Path::new("/a")));
        assert!(!windows.show(MAIN, Path::new("/b")));
        assert_eq!(windows.showing(Path::new("/b"), None).as_deref(), Some("space-1"));
        // A window may show again what it shows.
        assert!(windows.show(MAIN, Path::new("/a")));
        // Once the first moves on, the second can take its workspace.
        assert!(windows.show(MAIN, Path::new("/c")));
        assert!(windows.show(&second, Path::new("/a")));
    }

    #[test]
    fn windows_stay_in_the_order_they_opened() {
        let windows = Windows::default();
        windows.add(MAIN, None);
        let second = windows.next_label();
        windows.add(&second, Some("/b".into()));
        windows.remove(MAIN);
        let third = windows.next_label();
        windows.add(&third, Some("/c".into()));
        let labels: Vec<_> = windows.list().into_iter().map(|w| w.label).collect();
        assert_eq!(labels, ["space-1", "space-2"]);
        assert_eq!(windows.showing(Path::new("/a"), None), None);
    }
}
