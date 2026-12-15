//! Automatic updates, for release builds (`tauri.release.conf.json` sets
//! the updater's endpoint and public key; development builds have neither
//! and never update).
//!
//! The app checks shortly after it starts and then every few hours. A newer
//! version is downloaded at once, in the background (the window shows how
//! far, on a small icon), into the app's cache folder, but not installed:
//! the icon opens its release notes, and the person chooses to update.
//! Installing then takes a moment, and the app restarts into it. A failed
//! check only goes to the log; a failed download is shown, to try again.
//!
//! The download outlasts a restart: when the next start's check finds the
//! same version and its file still matches the signature, it's ready at
//! once. (Installing needs that check: the signature comes with it.)
//!
//! "Check for Updates…" in the app menu checks at once, and the window
//! opens the update or says how it went.

use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Emitter, Manager, Runtime};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::devlog;

/// The first check waits until the app has settled.
const FIRST_CHECK: Duration = Duration::from_secs(20);
const CHECK_EVERY: Duration = Duration::from_secs(4 * 60 * 60);
/// Without a size to count percent of, progress is sent this often (bytes).
const PROGRESS_STEP: u64 = 256 * 1024;

/// A newer version, as the window shows it (`AppUpdate` in api.ts).
#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUpdate {
    version: String,
    /// Its release notes, in Markdown (the release's text in latest.json).
    notes: String,
    status: Status,
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
enum Status {
    Downloading {
        downloaded: u64,
        /// The download's size, when the server says it.
        total: Option<u64>,
    },
    /// The download stopped; `download_update` tries again.
    Failed {
        error: String,
    },
    /// Downloaded; waits for the person to choose to update.
    Available,
    Installing,
    /// Installed: runs from the next start.
    Ready,
}

/// A newer version found: the updater's handle (with its download's
/// address and signature) and what the window shows.
struct Found {
    update: Update,
    info: AppUpdate,
}

/// The newer version found, if any, and how far it is.
#[derive(Default)]
pub struct UpdateState {
    found: Mutex<Option<Found>>,
    /// Held while checking, so a check from the menu and the background
    /// one never run at the same time.
    checking: Mutex<()>,
}

impl UpdateState {
    fn info(&self) -> Option<AppUpdate> {
        self.found.lock().unwrap().as_ref().map(|f| f.info.clone())
    }
}

/// Whether this build has an updater configured.
pub fn configured(config: &tauri::Config) -> bool {
    config.plugins.0.contains_key("updater")
}

/// Check now and then for as long as the app runs, on a thread of its own.
pub fn start<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        loop {
            match check(&app) {
                Ok(None) => devlog::debug("update", "No newer version"),
                Ok(Some(_)) => {}
                Err(e) => devlog::warn("update", e),
            }
            std::thread::sleep(CHECK_EVERY);
        }
    });
}

/// What the window says after "Check for Updates…": a notice in its own
/// dialog, or the update itself.
#[derive(Clone, serde::Serialize)]
struct CheckReport {
    title: &'static str,
    text: String,
    /// There's a newer version: open it rather than say anything.
    available: bool,
}

/// Check now, from the menu, and have the window say how it went.
pub fn check_now<R: Runtime>(app: &AppHandle<R>) {
    let app = app.clone();
    // Checking blocks, so not on the main thread.
    std::thread::spawn(move || {
        let name = &crate::menu::display_name(&app);
        let report = |title, text, available| {
            let Some(window) = crate::windows::focused(&app) else {
                return;
            };
            let _ = app.emit_to(
                window.label(),
                "update-checked",
                CheckReport {
                    title,
                    text,
                    available,
                },
            );
        };
        if !configured(app.config()) {
            return report(
                "Check for Updates",
                format!("This build of {name} doesn't update itself. Release builds do."),
                false,
            );
        }
        devlog::info("update", "Checking for updates from the menu");
        match check(&app) {
            Ok(None) => report(
                "You're up to date",
                format!("{name} {} is the newest version.", app.package_info().version),
                false,
            ),
            Ok(Some(_)) => report("", String::new(), true),
            Err(e) => {
                devlog::warn("update", &e);
                report("Couldn't check for updates", e, false);
            }
        }
    });
}

/// Look for a newer version, announce it and start downloading it. Once
/// one is found, that's the one until a restart; only a failed download
/// looks again.
fn check<R: Runtime>(app: &AppHandle<R>) -> Result<Option<AppUpdate>, String> {
    let state = app.state::<UpdateState>();
    let _checking = state.checking.lock().unwrap();
    if let Some(info) = state
        .info()
        .filter(|i| !matches!(i.status, Status::Failed { .. }))
    {
        return Ok(Some(info));
    }
    let updater = app.updater().map_err(|e| format!("Updater unavailable: {e}"))?;
    let update = tauri::async_runtime::block_on(updater.check())
        .map_err(|e| format!("Checking for updates failed: {e}"))?;
    let folder = folder(app)?;
    let Some(update) = update else {
        clear(&folder, None); // what an earlier start downloaded is older
        if state.found.lock().unwrap().take().is_some() {
            let _ = app.emit("update-status", None::<AppUpdate>);
        }
        return Ok(None);
    };
    // Downloaded before the last restart, and still the one to install?
    let saved = file_for(&folder, &update.version)?;
    let downloaded = fs::read(&saved).is_ok_and(|bytes| update.verify(&bytes).is_ok());
    clear(&folder, downloaded.then_some(saved.as_path()));
    let info = AppUpdate {
        version: update.version.clone(),
        notes: update.body.clone().unwrap_or_default(),
        status: if downloaded {
            Status::Available
        } else {
            Status::Downloading {
                downloaded: 0,
                total: None,
            }
        },
    };
    *state.found.lock().unwrap() = Some(Found {
        update,
        info: info.clone(),
    });
    let _ = app.emit("update-status", Some(info.clone()));
    if downloaded {
        devlog::info(
            "update",
            format!("Version {} is downloaded already", info.version),
        );
    } else {
        tauri::async_runtime::spawn(download(app.clone()));
    }
    Ok(Some(info))
}

/// Download the version found, telling the window how far it is.
async fn download<R: Runtime>(app: AppHandle<R>) {
    let Some(update) = app
        .state::<UpdateState>()
        .found
        .lock()
        .unwrap()
        .as_ref()
        .map(|f| f.update.clone())
    else {
        return;
    };
    let version = update.version.clone();
    devlog::info("update", format!("Downloading version {version}"));
    let mut downloaded = 0u64;
    let mut sent = 0u64;
    let result = update
        .download(
            |chunk, total| {
                downloaded += chunk as u64;
                // Every percent, so the window isn't flooded.
                let step = total.map_or(PROGRESS_STEP, |t| (t / 100).max(1));
                if downloaded / step != sent / step {
                    sent = downloaded;
                    set_status(&app, Status::Downloading { downloaded, total });
                }
            },
            || {},
        )
        .await;
    let saved = result.map_err(|e| e.to_string()).and_then(|bytes| {
        let file = file_for(&folder(&app)?, &version)?;
        save(&file, &bytes).map_err(|e| format!("couldn't save it: {e}"))
    });
    match saved {
        Ok(()) => {
            devlog::info("update", format!("Downloaded version {version}"));
            set_status(&app, Status::Available);
        }
        Err(e) => {
            let error = format!("Downloading version {version} failed: {e}");
            devlog::warn("update", &error);
            set_status(&app, Status::Failed { error });
        }
    }
}

/// Move the update on to `status` and tell the window.
fn set_status<R: Runtime>(app: &AppHandle<R>, status: Status) {
    let state = app.state::<UpdateState>();
    let mut found = state.found.lock().unwrap();
    if let Some(found) = found.as_mut() {
        found.info.status = status;
        let _ = app.emit("update-status", Some(found.info.clone()));
    }
}

/// The newer version found, if any, and how far it is.
#[tauri::command]
pub fn update_status(state: tauri::State<'_, UpdateState>) -> Option<AppUpdate> {
    state.info()
}

/// Try a failed download again.
#[tauri::command]
pub fn download_update<R: Runtime>(app: AppHandle<R>) {
    let failed = app
        .state::<UpdateState>()
        .info()
        .is_some_and(|i| matches!(i.status, Status::Failed { .. }));
    if failed {
        set_status(
            &app,
            Status::Downloading {
                downloaded: 0,
                total: None,
            },
        );
        tauri::async_runtime::spawn(download(app));
    }
}

/// Install the downloaded version. It runs from the next start: the window
/// restarts into it right after.
#[tauri::command]
pub async fn install_update<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    let update = {
        let state = app.state::<UpdateState>();
        let found = state.found.lock().unwrap();
        match found.as_ref() {
            Some(Found { update, info }) if info.status == Status::Available => update.clone(),
            Some(Found { info, .. }) if info.status == Status::Ready => return Ok(()),
            _ => return Err("The update isn't downloaded yet.".into()),
        }
    };
    set_status(&app, Status::Installing);
    let version = update.version.clone();
    let file = file_for(&folder(&app)?, &version)?;
    // Unpacking the app takes a moment: not on a thread that runs others' tasks.
    let result = tauri::async_runtime::spawn_blocking(move || {
        let bytes = fs::read(&file).map_err(|e| e.to_string())?;
        let installed = update.install(bytes).map_err(|e| e.to_string());
        // Installed, or not worth trying again: download it anew.
        let _ = fs::remove_file(&file);
        installed
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    if let Err(e) = result {
        let error = format!("Installing version {version} failed: {e}");
        devlog::warn("update", &error);
        set_status(&app, Status::Failed { error: error.clone() });
        return Err(error);
    }
    devlog::info(
        "update",
        format!("Installed version {version}; it runs from the next start"),
    );
    set_status(&app, Status::Ready);
    Ok(())
}

/// Restart into the installed update. Pending edits are on disk already
/// (the window saves before calling this), and the sync worker commits
/// them on the next start.
#[tauri::command]
pub fn restart_to_update<R: Runtime>(app: AppHandle<R>) {
    devlog::info("update", "Restarting to update");
    app.restart();
}

/// Where a downloaded update waits to be installed.
fn folder<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let cache = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("No cache folder for the update: {e}"))?;
    Ok(cache.join("update"))
}

/// The file a version's download is kept in. The version comes from the
/// server, so it has to look like one before it names a file.
fn file_for(folder: &Path, version: &str) -> Result<PathBuf, String> {
    let fine = !version.is_empty()
        && !version.starts_with('.')
        && version
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '+'));
    if !fine {
        return Err(format!("\"{version}\" isn't a version"));
    }
    Ok(folder.join(format!("{version}.update")))
}

/// Write a download whole, or not at all: a file cut off by a crash would
/// only fail its signature later.
fn save(file: &Path, bytes: &[u8]) -> io::Result<()> {
    let folder = file.parent().expect("a file in the update folder");
    fs::create_dir_all(folder)?;
    let part = file.with_extension("part");
    fs::write(&part, bytes)?;
    fs::rename(&part, file)
}

/// Remove every download in the folder but `keep`.
fn clear(folder: &Path, keep: Option<&Path>) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    for entry in entries.flatten() {
        if Some(entry.path().as_path()) != keep {
            let _ = fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_download_is_kept_by_its_version_and_older_ones_go() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("update");
        let old = file_for(&folder, "1.1.0").unwrap();
        let new = file_for(&folder, "1.2.0").unwrap();
        save(&old, b"old").unwrap();
        save(&new, b"new").unwrap();
        assert_eq!(fs::read(&new).unwrap(), b"new");

        clear(&folder, Some(&new));
        assert!(!old.exists());
        assert!(new.exists());
        clear(&folder, None);
        assert!(!new.exists());
    }

    #[test]
    fn only_a_version_names_a_file() {
        let folder = Path::new("/cache/update");
        assert_eq!(
            file_for(folder, "1.2.0-beta+3").unwrap(),
            folder.join("1.2.0-beta+3.update")
        );
        for bad in ["", "../x", "..", "1/2", "a b"] {
            assert!(file_for(folder, bad).is_err(), "{bad}");
        }
    }

    /// The shape the window reads (`AppUpdate` in api.ts).
    #[test]
    fn the_window_reads_the_status_by_its_state() {
        let info = AppUpdate {
            version: "1.2.0".into(),
            notes: "- New".into(),
            status: Status::Downloading {
                downloaded: 5,
                total: Some(10),
            },
        };
        assert_eq!(
            serde_json::to_value(&info).unwrap(),
            serde_json::json!({
                "version": "1.2.0",
                "notes": "- New",
                "status": { "state": "downloading", "downloaded": 5, "total": 10 },
            })
        );
        assert_eq!(
            serde_json::to_value(Status::Ready).unwrap(),
            serde_json::json!({ "state": "ready" })
        );
        assert_eq!(
            serde_json::to_value(Status::Failed {
                error: "Offline".into()
            })
            .unwrap(),
            serde_json::json!({ "state": "failed", "error": "Offline" })
        );
    }
}
