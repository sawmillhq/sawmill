//! The desktop app's Rust side: opens a workspace with docsync, decides
//! when to commit and sync, and answers the window's commands.

mod ai;
mod chat;
mod cloud;
mod commands;
mod database_pages;
mod databases;
mod devlog;
mod folders;
mod git;
mod github;
mod inbox;
mod locations;
mod mcp;
mod menu;
mod new_windows;
mod page_assets;
mod page_properties;
mod pages;
mod people;
mod person;
mod projects;
mod search;
mod session;
mod show;
mod tasks;
mod terminal;
mod trash;
mod tree;
mod updater;
mod util;
mod windows;
mod worker;
mod workspaces;

use tauri::{Emitter, Manager, WindowEvent};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    util::install_tls_provider();
    commands::app_started();
    let mut context = tauri::generate_context!();
    // Release builds only: see updater.rs.
    let updates = updater::configured(context.config());
    // Release builds take their version from the tag (release.yml); the
    // version in tauri.conf.json is a placeholder, so other builds say what
    // git says (build.rs).
    if !updates && let Ok(version) = env!("SAWMILL_GIT_VERSION").parse() {
        context.package_info_mut().version = version;
    }
    // `sawmill mcp [workspace] [--agent <id>]`: an MCP server on stdin and
    // stdout for an AI agent, instead of the window (see mcp.rs).
    if let Some(request) = mcp::requested() {
        if let Err(e) = mcp::run(&context.config().identifier, request) {
            eprintln!("{e}");
            std::process::exit(1);
        }
        return;
    }
    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init());
    if updates {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }
    builder
        .register_asynchronous_uri_scheme_protocol(page_assets::PROTOCOL, page_assets::serve)
        .menu(menu::build)
        .on_menu_event(menu::handle)
        .manage(commands::AppState::default())
        .manage(ai::AiState::default())
        .manage(updater::UpdateState::default())
        .manage(windows::Windows::default())
        .setup(move |app| {
            windows::open_at_start(app.handle())?;
            if let Ok(dir) = app.path().app_log_dir()
                && let Err(e) = devlog::set_file(&dir.join("sawmill.log"))
            {
                eprintln!("Can't write the log file in {}: {e}", dir.display());
            }
            let default_hook = std::panic::take_hook();
            std::panic::set_hook(Box::new(move |info| {
                devlog::error("app", format!("Crashed: {info}"));
                default_hook(info);
            }));
            let handle = app.handle().clone();
            devlog::set_sink(move |entry| {
                let _ = handle.emit("dev-log", entry);
            });
            devlog::info(
                "app",
                format!(
                    "Started {} {} ({})",
                    app.package_info().name,
                    app.package_info().version,
                    app.config().identifier
                ),
            );
            if updates {
                updater::start(app.handle());
            }
            if let Ok(dir) = app.path().app_config_dir() {
                session::init_install_id(&dir);
            }
            commands::load_identity(app.handle());
            let handle = app.handle().clone();
            // Debug builds keep the sign-in in a file: see github::init.
            let dev_file = cfg!(debug_assertions)
                .then(|| app.path().app_config_dir().ok())
                .flatten()
                .map(|dir| dir.join("dev-sign-in.json"));
            // Projects' secrets too, beside it.
            projects::secrets::init(
                &app.config().identifier,
                dev_file
                    .as_ref()
                    .map(|file| file.with_file_name("dev-secrets.json")),
            );
            github::init(&app.config().identifier, dev_file, move || {
                handle.state::<commands::AppState>().account_changed();
                let _ = handle.emit("account-changed", ());
            });
            commands::settle_person(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::Moved(_) | WindowEvent::Resized(_) = event {
                windows::moved(window);
            }
            if let WindowEvent::Destroyed = event {
                windows::closed(window.app_handle(), window.label());
            }
            if let WindowEvent::Focused(focused) = event {
                devlog::debug(
                    "app",
                    if *focused {
                        "Window focused"
                    } else {
                        "Window lost focus"
                    },
                );
                if *focused {
                    window.state::<commands::AppState>().window_focused();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::open_workspaces,
            menu::video_fullscreen,
            commands::workspace_asks_trust,
            commands::open_workspace,
            commands::clone_workspace,
            commands::create_workspace,
            commands::join_workspace,
            commands::show_workspace_folder,
            terminal::open_workspace_terminal,
            commands::workspace_info,
            commands::rename_workspace,
            commands::set_workspace_icon,
            commands::set_workspace_keep,
            commands::set_device_name,
            people::people_list,
            people::set_profile,
            people::set_profile_picture,
            people::join_person,
            commands::close_workspace,
            commands::list_workspaces,
            commands::forget_workspace,
            commands::set_favorite,
            commands::locate_workspace,
            commands::move_workspace,
            commands::cloud_folders,
            commands::create_folder_workspace,
            commands::folder_remote_place,
            commands::folder_place,
            commands::workspaces_in_folder,
            commands::sync_through_folder,
            commands::locate_sync_folder,
            commands::move_out_of_cloud,
            commands::workspace_deletion_info,
            commands::delete_workspace,
            commands::set_remote,
            commands::github_account,
            commands::github_sign_in_mode,
            commands::github_sign_in_browser,
            commands::github_workspaces,
            commands::create_github_workspace,
            commands::github_sign_in_start,
            commands::github_sign_in_finish,
            commands::github_sign_in_cancel,
            commands::github_sign_out,
            commands::github_access,
            commands::github_create_repo,
            commands::sync_status,
            commands::sync_now,
            commands::workspace_shown,
            windows::window_list,
            windows::window_show,
            windows::window_open,
            windows::window_zoom,
            pages::list_pages,
            pages::read_page,
            pages::import_markdown,
            pages::search_text,
            pages::backlinks,
            pages::write_page,
            pages::create_page,
            pages::rename_page,
            pages::duplicate_page,
            pages::move_page,
            pages::set_page_display,
            pages::set_page_icon,
            pages::delete_page,
            folders::list_folders,
            folders::create_folder,
            folders::rename_folder,
            folders::set_folder_icon,
            folders::reorder_folders,
            folders::delete_folder,
            trash::trash_list,
            trash::trash_restore,
            trash::trash_forget,
            pages::resolve_conflict,
            page_assets::add_page_asset,
            page_assets::save_page_asset,
            page_assets::save_page_download,
            page_assets::remove_unused_page_assets,
            database_pages::create_database_page,
            database_pages::set_page_database,
            database_pages::set_page_view,
            page_properties::add_page_property,
            page_properties::update_page_property,
            page_properties::delete_page_property,
            page_properties::set_page_property_value,
            databases::list_databases,
            databases::read_database,
            databases::create_database,
            databases::rename_database,
            databases::delete_database,
            databases::add_column,
            databases::update_column,
            databases::delete_column,
            databases::add_row,
            databases::set_cell,
            databases::change_option,
            databases::set_option_color,
            databases::set_row_positions,
            databases::delete_row,
            ai::ai_providers,
            ai::ai_connect,
            ai::ai_disconnect,
            ai::ai_set_models,
            ai::ai_set_favorites,
            ai::ai_sign_in,
            ai::ai_sign_in_cancel,
            ai::ai_ask,
            ai::ai_stop,
            ai::writing::ai_write,
            chat::chat_list,
            chat::chat_read,
            chat::chat_ask,
            chat::name::chat_name,
            chat::chat_stop,
            chat::join::chat_join_task,
            chat::done::chat_done,
            chat::chat_answer,
            chat::chat_steer,
            ai::device::sawyer_device,
            ai::device::sawyer_set_device,
            chat::chat_delete,
            projects::project_list,
            projects::project_read,
            projects::project_set,
            projects::project_new_skill,
            projects::project_delete,
            projects::project_write_notes,
            projects::device::project_device,
            projects::files::project_files,
            projects::files::project_file,
            projects::files::project_file_save,
            projects::files::project_file_reveal,
            projects::device::project_set_device,
            projects::secrets::project_secrets,
            projects::secrets::project_add_secret,
            projects::secrets::project_set_secret,
            projects::secrets::project_remove_secret,
            projects::schedule::project_set_schedule,
            projects::schedule::project_take_schedule,
            projects::summary::project_summarize,
            inbox::inbox_list,
            inbox::inbox_done,
            inbox::inbox_skip,
            inbox::inbox_answer,
            tasks::task_list,
            tasks::task_start,
            tasks::task_finish,
            tasks::task_reopen,
            commands::dev_info,
            commands::dev_log_entries,
            commands::dev_log_clear,
            commands::dev_log_add,
            commands::show_log_file,
            updater::update_status,
            updater::download_update,
            updater::install_update,
            updater::restart_to_update,
        ])
        .build(context)
        .expect("error while building the app")
        .run(|app, event| {
            // Quitting: the windows as they are now, for the next start.
            if let tauri::RunEvent::Exit = event {
                windows::quit(app);
            }
        });
}
