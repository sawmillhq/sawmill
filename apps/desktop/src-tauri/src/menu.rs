//! The app's menu bar. Tauri's default menu, except that on macOS the app
//! menu's items say the app's name ("About Sawmill Beta", "Quit Sawmill
//! Beta").
//! Left to themselves they take the running process's name, which is the
//! Cargo binary's when the app runs unbundled with `tauri dev`. The About
//! panel also shows the app icon, which an unbundled app doesn't have.
//! The app menu also has "What's New…", "Check for Updates…" and
//! "Settings…" (⌘,). The View menu has "Exit Video Full Screen", which
//! takes Escape while a video in a page fills the screen.

#[cfg(target_os = "macos")]
use tauri::Manager;
#[cfg(target_os = "macos")]
use tauri::menu::{AboutMetadata, MenuItem, MenuItemKind, PredefinedMenuItem, Submenu};
use tauri::menu::{Menu, MenuEvent};
use tauri::{AppHandle, Emitter, Runtime};

use crate::updater;

const WHATS_NEW: &str = "whats-new";
const CHECK_FOR_UPDATES: &str = "check-for-updates";
const SETTINGS: &str = "settings";
const EXIT_VIDEO_FULLSCREEN: &str = "exit-video-fullscreen";

/// The app's name as people see it: the product name, a beta for now
/// ("Sawmill Beta", "Sawmill Beta Dev"). The release build's Info.plist says
/// the same (`Info.release.plist`).
pub fn display_name<R: Runtime>(app: &AppHandle<R>) -> String {
    app.package_info().name.replacen("Sawmill", "Sawmill Beta", 1)
}

/// "Exit Video Full Screen" in the View menu, kept to turn its Escape on and
/// off (`video_fullscreen`).
#[cfg(target_os = "macos")]
struct ExitVideoFullscreen<R: Runtime>(MenuItem<R>);

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    let menu = Menu::default(app)?;
    #[cfg(target_os = "macos")]
    {
        let name = display_name(app);
        let about = AboutMetadata {
            name: Some(name.clone()),
            version: Some(app.package_info().version.to_string()),
            copyright: app.config().bundle.copyright.clone(),
            icon: app.default_window_icon().cloned(),
            ..Default::default()
        };
        let app_menu = Submenu::with_items(
            app,
            &name,
            true,
            &[
                &PredefinedMenuItem::about(app, Some(&format!("About {name}")), Some(about))?,
                &MenuItem::with_id(app, WHATS_NEW, "What's New…", true, None::<&str>)?,
                &MenuItem::with_id(app, CHECK_FOR_UPDATES, "Check for Updates…", true, None::<&str>)?,
                &PredefinedMenuItem::separator(app)?,
                &MenuItem::with_id(app, SETTINGS, "Settings…", true, Some("CmdOrCtrl+,"))?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::services(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::hide(app, Some(&format!("Hide {name}")))?,
                &PredefinedMenuItem::hide_others(app, None)?,
                &PredefinedMenuItem::show_all(app, None)?,
                &PredefinedMenuItem::separator(app)?,
                &PredefinedMenuItem::quit(app, Some(&format!("Quit {name}")))?,
            ],
        )?;
        // The default menu's first submenu is the app menu: swap it.
        menu.remove_at(0)?;
        menu.insert(&app_menu, 0)?;

        let exit = MenuItem::with_id(
            app,
            EXIT_VIDEO_FULLSCREEN,
            "Exit Video Full Screen",
            false,
            None::<&str>,
        )?;
        for item in menu.items()? {
            if let MenuItemKind::Submenu(view) = item
                && view.text()? == "View"
            {
                view.append(&PredefinedMenuItem::separator(app)?)?;
                view.append(&exit)?;
            }
        }
        app.manage(ExitVideoFullscreen(exit));
    }
    Ok(menu)
}

/// A video in a page (an embed's frame) started or stopped filling the
/// screen. While it does, Escape belongs to "Exit Video Full Screen", and
/// the window leaves full screen itself ("exit-video-fullscreen"): WebKit's
/// own way out is the player's, and the window can't count on it.
#[tauri::command]
pub fn video_fullscreen<R: Runtime>(app: AppHandle<R>, on: bool) {
    #[cfg(target_os = "macos")]
    if let Some(exit) = app.try_state::<ExitVideoFullscreen<R>>() {
        let _ = exit.0.set_enabled(on);
        let _ = exit.0.set_accelerator(on.then_some("Escape"));
    }
    #[cfg(not(target_os = "macos"))]
    let _ = (app, on);
}

/// The window opens Settings on "open-settings" (the menu's ⌘, takes the
/// key before the window sees it) and the release notes on "open-whats-new".
pub fn handle<R: Runtime>(app: &AppHandle<R>, event: MenuEvent) {
    match event.id().as_ref() {
        WHATS_NEW => {
            let _ = app.emit("open-whats-new", ());
        }
        CHECK_FOR_UPDATES => updater::check_now(app),
        SETTINGS => {
            let _ = app.emit("open-settings", ());
        }
        EXIT_VIDEO_FULLSCREEN => {
            let _ = app.emit("exit-video-fullscreen", ());
        }
        _ => {}
    }
}
