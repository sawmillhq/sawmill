//! The people of a workspace, as the window shows and changes them
//! (`docsync::people`): everyone's profile and the agents', the profile of
//! the person on this device, which is the same in every workspace on it,
//! and saying this device belongs to someone already there. Who that
//! person is, and the name commits are by, is `person.rs`.

use std::path::PathBuf;

use docsync::people::{Profile, ProfileChange};
use docsync::{SyncEngine, Workspace};
use serde::Serialize;
use tauri::ipc::InvokeBody;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::commands::{AppState, CmdResult, blocking, text, update_settings};
use crate::session::Session;
use crate::{devlog, github, person};

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonInfo {
    pub id: String,
    pub name: String,
    /// One of the page colours by name (`blue`); none for an agent.
    pub color: Option<String>,
    pub email: Option<String>,
    /// Their picture's path in the workspace, for the `page-asset:` protocol.
    pub picture: Option<String>,
    /// An agent's icon, as its page shows it.
    pub agent_icon: Option<String>,
    pub is_agent: bool,
    /// The person on this device.
    pub you: bool,
}

impl PersonInfo {
    fn new(profile: Profile, you: &str) -> Self {
        Self {
            you: profile.id == you,
            id: profile.id,
            name: profile.name,
            color: profile.color,
            email: profile.email,
            picture: profile.picture,
            agent_icon: profile.agent_icon,
            is_agent: profile.is_agent,
        }
    }
}

/// Work out who commits in the workspace of `engine` are by, synced with
/// `remote`, and give the workspace their profile if it has none yet, as
/// it starts with a name: the one chosen on this device, or GitHub's or
/// Git's. Merges in what's kept under the person's former ids. Whether it
/// wrote anything, for the worker to commit.
pub(crate) fn set_up(engine: &SyncEngine, remote: Option<&str>) -> bool {
    let user = github::known_user();
    let linked = person::linked(remote);
    let id = person::id(user.as_ref(), linked);
    let ws = Workspace::new(engine.root());
    let mut wrote = false;
    // Before the device has settled, its id may still change: nothing goes
    // in the workspace under it.
    if person::settled() {
        for former in person::former() {
            match ws.merge_person(&former, &id) {
                Ok(merged) => wrote |= merged,
                Err(e) => devlog::warn("app", format!("Couldn't merge person {former} into {id}: {e}")),
            }
        }
        if ws.profile(&id).is_none()
            && let Some(name) = person::name(user.as_ref())
        {
            wrote = true;
            match new_profile(&ws, &id, name) {
                Ok(()) => devlog::info("app", format!("Made the profile of person {id}")),
                Err(e) => devlog::warn("app", format!("Couldn't make the profile of person {id}: {e}")),
            }
        }
    }
    let name = ws.profile(&id).filter(|p| !p.is_agent).map(|p| p.name);
    engine.set_person(person::person(user.as_ref(), linked, name));
    wrote
}

/// A profile called `name`, with the colour and the picture this device
/// keeps for the person.
fn new_profile(ws: &Workspace, id: &str, name: String) -> docsync::Result<()> {
    ws.set_profile(
        id,
        &ProfileChange {
            name: Some(name),
            color: Some(person::color(id)),
            email: None,
        },
    )?;
    match person::device_picture() {
        Some(jpeg) => ws.set_picture(id, Some(&jpeg)),
        None => Ok(()),
    }
}

/// The person on this device, in the workspace of `session`.
fn you(session: &Session) -> String {
    person::id(github::known_user().as_ref(), person::linked(session.remote()))
}

/// Everyone in the workspace with a profile, then its agents.
#[tauri::command]
pub async fn people_list(state: State<'_, AppState>, workspace: PathBuf) -> CmdResult<Vec<PersonInfo>> {
    let (engine, you) = state.with(&workspace, |s| (s.engine.clone(), you(s)))?;
    blocking("people_list", move || {
        let people = Workspace::new(engine.root()).people().map_err(text)?;
        Ok(people.into_iter().map(|p| PersonInfo::new(p, &you)).collect())
    })
    .await
}

/// Change the profile of the person on this device, in every workspace on
/// it. `None` keeps a field; an empty name goes back to the one from GitHub
/// or Git, and an empty colour or email removes it.
#[tauri::command]
pub async fn set_profile(
    app: AppHandle,
    name: Option<String>,
    color: Option<String>,
    email: Option<String>,
) -> CmdResult<()> {
    blocking("set_profile", move || {
        let name = match name {
            Some(name) => {
                let user = github::known_user();
                let kept = person::set_name(&name, user.as_ref());
                update_settings(&app, |s| s.person_name = kept);
                Some(person::name(user.as_ref()).ok_or("Give yourself a name first.")?)
            }
            None => None,
        };
        if let Some(color) = &color {
            let kept = person::set_color(color);
            update_settings(&app, |s| s.person_color = kept);
        }
        let change = ProfileChange { name, color, email };
        change_everywhere(&app, "profile", |ws, id| ws.set_profile(id, &change))
    })
    .await
}

/// Give the person on this device a picture, in every workspace on it: a
/// JPEG the window made small, or nothing to take it away.
#[tauri::command]
pub async fn set_profile_picture(app: AppHandle, request: tauri::ipc::Request<'_>) -> CmdResult<()> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected the picture's bytes".into());
    };
    let jpeg = Some(bytes.clone()).filter(|b| !b.is_empty());
    blocking("set_profile_picture", move || {
        change_everywhere(&app, "picture", |ws, id| ws.set_picture(id, jpeg.as_deref()))?;
        person::save_device_picture(jpeg.as_deref()).map_err(text)
    })
    .await
}

/// This device belongs to person `id` of the workspace `workspace` from now
/// on: someone who has a profile there, made on another of their devices.
/// What was kept under the person it was goes to them.
#[tauri::command]
pub async fn join_person(app: AppHandle, workspace: PathBuf, id: String) -> CmdResult<()> {
    blocking("join_person", move || {
        let state = app.state::<AppState>();
        let engine = state.with(&workspace, |s| s.engine.clone())?;
        let profile = Workspace::new(engine.root())
            .profile(&id)
            .filter(|p| !p.is_agent)
            .ok_or("That person isn't in this workspace.")?;
        let former = person::join(&id);
        let kept = person::set_name(&profile.name, github::known_user().as_ref());
        let color = person::set_color(profile.color.as_deref().unwrap_or_default());
        let picture = profile.picture.map(|path| engine.root().join(path));
        let jpeg = picture.and_then(|path| std::fs::read(path).ok());
        person::save_device_picture(jpeg.as_deref()).map_err(text)?;
        update_settings(&app, |s| {
            s.person = Some(id.clone());
            s.former_people = former;
            s.person_name = kept;
            s.person_color = color;
        });
        devlog::info("app", format!("This device belongs to person {id} now"));
        state.people_changed();
        // Every window reads its workspace again, as after signing in.
        let _ = app.emit("account-changed", ());
        Ok(())
    })
    .await
}

/// Make sure every workspace on this device has the person's profile, then
/// `change` it in each, and commit. The first failure is the answer, after
/// trying them all.
fn change_everywhere(
    app: &AppHandle,
    what: &str,
    change: impl Fn(&Workspace, &str) -> docsync::Result<()>,
) -> CmdResult<()> {
    if !person::settled() {
        return Err("Sawmill is still finding out who you are. Try again in a moment.".into());
    }
    let mut problem = None;
    app.state::<AppState>().each(|session| {
        session.refresh_person();
        let id = you(session);
        let ws = Workspace::new(session.engine.root());
        let changed = match ws.profile(&id) {
            None => Err("Give yourself a name first.".to_string()),
            Some(_) => change(&ws, &id).map_err(text),
        };
        if let Err(e) = changed {
            devlog::warn(
                "app",
                format!("Couldn't change the {what} in {}: {e}", ws.root().display()),
            );
            problem.get_or_insert(e);
            return;
        }
        session.refresh_person();
        session.worker.edit_notifier()();
    });
    if let Some(problem) = problem {
        return Err(problem);
    }
    devlog::info("app", format!("Changed the person's {what}"));
    Ok(())
}
