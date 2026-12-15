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
//!
//! Also kept, in `windows.json` beside the settings: the same list with each
//! window's place on the screen and its zoom (zoom.ts), written as it
//! changes and as the app quits, so the windows open again as they were at
//! the next start.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, State, WebviewWindow, WebviewWindowBuilder, Window};

use crate::commands::{AppState, CmdResult, load_settings, text};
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
    /// Where the window is, once known; the window doesn't need it.
    #[serde(skip)]
    place: Option<Place>,
    /// How far its page is zoomed (1 is actual size); none until it's set.
    pub zoom: Option<f64>,
}

/// A window's place on the screen, in logical pixels: its outer corner and
/// the size of what it shows.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Place {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Place {
    /// Whether the top of the window, where it's dragged, is on one of
    /// `screens` (each a `Place` too): a screen unplugged since leaves it
    /// out of reach.
    fn on(&self, screens: &[Place]) -> bool {
        let (x, y) = (self.x + self.width / 2.0, self.y + 16.0);
        screens
            .iter()
            .any(|s| x >= s.x && x < s.x + s.width && y >= s.y && y < s.y + s.height)
    }
}

/// A window as `windows.json` keeps it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
struct Saved {
    workspace: PathBuf,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    place: Option<Place>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    zoom: Option<f64>,
}

/// The windows open, the first opened first.
#[derive(Default)]
pub struct Windows {
    list: Mutex<Vec<Shown>>,
    /// How many windows were made after the main one, for the next's label.
    made: Mutex<u32>,
    /// Held while `windows.json` is written; true once the app quits, as
    /// the windows closing then aren't closed by the person.
    saving: Mutex<bool>,
}

impl Windows {
    fn add(&self, label: &str, workspace: Option<PathBuf>, zoom: Option<f64>) {
        let mut list = self.list.lock().unwrap();
        let place = list.iter().find(|w| w.label == label).and_then(|w| w.place);
        list.retain(|w| w.label != label);
        list.push(Shown {
            label: label.into(),
            workspace,
            place,
            zoom,
        });
    }

    fn zoom_of(&self, label: &str) -> Option<f64> {
        self.list.lock().unwrap().iter().find(|w| w.label == label)?.zoom
    }

    fn set_zoom(&self, label: &str, zoom: f64) {
        if let Some(w) = self.list.lock().unwrap().iter_mut().find(|w| w.label == label) {
            w.zoom = Some(zoom);
        }
    }

    fn place(&self, label: &str, place: Place) {
        if let Some(w) = self.list.lock().unwrap().iter_mut().find(|w| w.label == label) {
            w.place = Some(place);
        }
    }

    /// What `windows.json` keeps: the windows that show a workspace.
    fn saved(&self) -> Vec<Saved> {
        self.list
            .lock()
            .unwrap()
            .iter()
            .filter_map(|w| {
                Some(Saved {
                    workspace: w.workspace.clone()?,
                    place: w.place,
                    zoom: w.zoom,
                })
            })
            .collect()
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
                place: None,
                zoom: None,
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

/// The windows at start: those open when the app quit, each on its
/// workspace, where it was and zoomed as it was, the first as the main window. A workspace
/// no longer on this device's list, or whose folder has gone, is left out;
/// with none left, the main window opens on its own. Made here rather than
/// by the config, to answer the windows their pages ask for
/// (new_windows.rs).
pub fn open_at_start(app: &AppHandle) -> tauri::Result<()> {
    let known: Vec<PathBuf> = load_settings(app)
        .workspaces
        .into_iter()
        .map(|w| w.path)
        .collect();
    let mut saved = to_reopen(read_saved(app), &known, &screens(app), workspaces::is_workspace).into_iter();
    let windows = app.state::<Windows>();
    let first = saved.next();
    windows.add(
        MAIN,
        first.as_ref().map(|w| w.workspace.clone()),
        first.as_ref().and_then(|w| w.zoom),
    );
    build(app, MAIN, first.as_ref().and_then(|w| w.place))?;
    for w in saved {
        let label = windows.next_label();
        windows.add(&label, Some(w.workspace.clone()), w.zoom);
        if let Err(e) = build(app, &label, w.place) {
            windows.remove(&label);
            devlog::warn(
                "app",
                format!("Couldn't open {} again: {e}", w.workspace.display()),
            );
        }
    }
    Ok(())
}

/// Of the windows saved, those to open again: each on a workspace still
/// `known` whose folder `is_there`, and where it was only when that's on
/// one of the `screens`.
fn to_reopen(
    saved: Vec<Saved>,
    known: &[PathBuf],
    screens: &[Place],
    is_there: impl Fn(&Path) -> bool,
) -> Vec<Saved> {
    saved
        .into_iter()
        .filter(|w| known.iter().any(|k| workspaces::same(k, &w.workspace)) && is_there(&w.workspace))
        .map(|w| Saved {
            place: w.place.filter(|p| p.on(screens)),
            // Only a level the window offers (zoom.ts); another starts at actual size.
            zoom: w.zoom.filter(|z| (0.5..=2.0).contains(z)),
            ..w
        })
        .collect()
}

/// The screens, each as the place it covers.
fn screens(app: &AppHandle) -> Vec<Place> {
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let at = m.position().to_logical::<f64>(m.scale_factor());
            let size = m.size().to_logical::<f64>(m.scale_factor());
            Place {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect()
}

fn saved_path<R: Runtime>(app: &AppHandle<R>) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("windows.json"))
}

fn read_saved(app: &AppHandle) -> Vec<Saved> {
    saved_path(app)
        .and_then(|p| fs::read(p).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

/// Writes the windows open to `windows.json`, for the next start. With none
/// open the file keeps what it had: the last window, saved as it closed.
fn save<R: Runtime>(app: &AppHandle<R>) {
    let windows = app.state::<Windows>();
    let quit = windows.saving.lock().unwrap();
    let saved = windows.saved();
    let Some(path) = saved_path(app) else { return };
    if *quit || saved.is_empty() {
        return;
    }
    let written = fs::create_dir_all(path.parent().expect("has a parent"))
        .and_then(|()| fs::write(&path, serde_json::to_vec_pretty(&saved).expect("serializable")));
    if let Err(e) = written {
        devlog::warn("app", format!("Couldn't save {}: {e}", path.display()));
    }
}

/// A window moved or changed size: noted, to be saved with the rest. Not
/// while it's full screen or minimized, which isn't where it goes back to.
pub fn moved<R: Runtime>(window: &Window<R>) {
    if window.is_fullscreen().unwrap_or(false) || window.is_minimized().unwrap_or(false) {
        return;
    }
    if let Some(place) = place_of(window) {
        window.state::<Windows>().place(window.label(), place);
    }
}

fn place_of<R: Runtime>(window: &Window<R>) -> Option<Place> {
    let scale = window.scale_factor().ok()?;
    let at = window.outer_position().ok()?.to_logical::<f64>(scale);
    let size = window.inner_size().ok()?.to_logical::<f64>(scale);
    Some(Place {
        x: at.x,
        y: at.y,
        width: size.width,
        height: size.height,
    })
}

/// A window like the main one, labelled `label`, at `place` when given.
fn build<R: Runtime>(
    app: &AppHandle<R>,
    label: &str,
    place: Option<Place>,
) -> tauri::Result<WebviewWindow<R>> {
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
    if let Some(p) = place {
        builder = builder.position(p.x, p.y).inner_size(p.width, p.height);
    }
    // A little below and right of the window it's opened from, so both show.
    else if label != MAIN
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
    let window = builder.build()?;
    if let Some(place) = place_of(&window.as_ref().window()) {
        app.state::<Windows>().place(label, place);
    }
    Ok(window)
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
    save(app);
}

/// The app quits: the windows as they are now are kept for the next start.
pub fn quit<R: Runtime>(app: &AppHandle<R>) {
    save(app);
    *app.state::<Windows>().saving.lock().unwrap() = true;
}

/// A window closed: it shows nothing any more. The last one is saved as it
/// was, where it was moved to since the last save too.
pub fn closed<R: Runtime>(app: &AppHandle<R>, label: &str) {
    let windows = app.state::<Windows>();
    if windows.list().iter().all(|w| w.label == label) {
        save(app);
    }
    windows.remove(label);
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

/// The window that asks is zoomed to `level` now (zoom.ts): kept for the
/// next start.
#[tauri::command]
pub fn window_zoom(app: AppHandle, window: WebviewWindow, windows: State<'_, Windows>, level: f64) {
    windows.set_zoom(window.label(), level);
    save(&app);
}

/// "Open in new window": a window of its own for `workspace`, or the one
/// that shows it already, brought forward. It's zoomed as the window it's
/// opened from.
#[tauri::command]
pub fn window_open(
    app: AppHandle,
    window: WebviewWindow,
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
    windows.add(&label, Some(workspace.clone()), windows.zoom_of(window.label()));
    if let Err(e) = build(&app, &label, None) {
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
        windows.add(MAIN, None, None);
        assert!(windows.show(MAIN, Path::new("/a")));
        let second = windows.next_label();
        assert_eq!(second, "space-1");
        windows.add(&second, Some("/b".into()), None);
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

    fn place(x: f64, y: f64) -> Place {
        Place {
            x,
            y,
            width: 1200.0,
            height: 800.0,
        }
    }

    #[test]
    fn only_windows_that_show_a_workspace_are_saved_with_their_place() {
        let windows = Windows::default();
        windows.add(MAIN, Some("/a".into()), None);
        windows.place(MAIN, place(10.0, 20.0));
        windows.set_zoom(MAIN, 1.25);
        let second = windows.next_label();
        windows.add(&second, Some("/b".into()), None);
        let third = windows.next_label();
        windows.add(&third, None, None);
        // Showing another workspace keeps the window where it is, zoomed as it is.
        assert!(windows.show(MAIN, Path::new("/c")));
        let saved = windows.saved();
        assert_eq!(
            saved,
            [
                Saved {
                    workspace: "/c".into(),
                    place: Some(place(10.0, 20.0)),
                    zoom: Some(1.25),
                },
                Saved {
                    workspace: "/b".into(),
                    place: None,
                    zoom: None,
                },
            ]
        );
        let json = serde_json::to_vec(&saved).unwrap();
        assert_eq!(serde_json::from_slice::<Vec<Saved>>(&json).unwrap(), saved);
    }

    #[test]
    fn reopens_known_workspaces_in_order_and_on_screen_only() {
        let saved = vec![
            Saved {
                workspace: "/gone".into(),
                place: Some(place(0.0, 0.0)),
                zoom: None,
            },
            Saved {
                workspace: "/b".into(),
                place: Some(place(3000.0, 0.0)),
                zoom: Some(9.0),
            },
            Saved {
                workspace: "/forgotten".into(),
                place: None,
                zoom: None,
            },
            Saved {
                workspace: "/a".into(),
                place: Some(place(100.0, 50.0)),
                zoom: Some(1.5),
            },
        ];
        let known: Vec<PathBuf> = ["/a", "/b", "/gone"].map(PathBuf::from).into();
        let screens = [Place {
            x: 0.0,
            y: 0.0,
            width: 1728.0,
            height: 1117.0,
        }];
        let reopened = to_reopen(saved, &known, &screens, |p| p != Path::new("/gone"));
        assert_eq!(
            reopened,
            [
                // Its screen is unplugged: placed afresh; a zoom it can't have: actual size.
                Saved {
                    workspace: "/b".into(),
                    place: None,
                    zoom: None,
                },
                Saved {
                    workspace: "/a".into(),
                    place: Some(place(100.0, 50.0)),
                    zoom: Some(1.5),
                },
            ]
        );
    }

    #[test]
    fn windows_stay_in_the_order_they_opened() {
        let windows = Windows::default();
        windows.add(MAIN, None, None);
        let second = windows.next_label();
        windows.add(&second, Some("/b".into()), None);
        windows.remove(MAIN);
        let third = windows.next_label();
        windows.add(&third, Some("/c".into()), None);
        let labels: Vec<_> = windows.list().into_iter().map(|w| w.label).collect();
        assert_eq!(labels, ["space-1", "space-2"]);
        assert_eq!(windows.showing(Path::new("/a"), None), None);
    }
}
