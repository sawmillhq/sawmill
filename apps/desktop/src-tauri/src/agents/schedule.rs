//! Setting an agent's schedules from a skill's page (`docsync::schedule`).
//! The window starts a skill at its times on the device the schedule names
//! (`schedules.ts`); here a schedule is set, removed or taken over.

use std::path::PathBuf;

use docsync::Workspace;
use docsync::schedule::Schedule;
use serde::Serialize;
use tauri::State;

use crate::commands::{self, AppState, CmdResult, text};
use crate::devlog;

/// A schedule as the window shows it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleInfo {
    pub skill: String,
    /// "mon" to "sun", Monday first.
    pub days: Vec<String>,
    /// "HH:MM", earliest first.
    pub times: Vec<String>,
    /// The device that runs it, by id, and what it was called.
    pub device: String,
    pub device_name: String,
}

impl From<Schedule> for ScheduleInfo {
    fn from(s: Schedule) -> Self {
        ScheduleInfo {
            skill: s.skill,
            days: s.days,
            times: s.times,
            device: s.device,
            device_name: s.device_name,
        }
    }
}

/// This device as a schedule names it: its id and its name.
pub struct Device {
    pub id: String,
    pub name: String,
}

/// Check that `skill` is one of agent `id`'s, both from the window.
fn check_skill(ws: &Workspace, id: &str, skill: &str) -> CmdResult<()> {
    super::read(ws, id).ok_or("This agent isn't in the workspace any more.")?;
    match ws.list_skills(id).map_err(text)?.iter().any(|s| s.id == skill) {
        true => Ok(()),
        false => Err("This skill isn't the agent's any more.".into()),
    }
}

/// Give skill `skill` of agent `id` its days and times, or no schedule with
/// none. A new schedule is this device's; a changed one stays on the device
/// it was on.
pub fn set(
    ws: &Workspace,
    id: &str,
    skill: &str,
    when: Option<(&[String], &[String])>,
    here: &Device,
) -> CmdResult<()> {
    check_skill(ws, id, skill)?;
    let Some((days, times)) = when else {
        return ws.set_schedule(id, skill, None).map_err(text);
    };
    let had = ws
        .schedules(id)
        .map_err(text)?
        .into_iter()
        .find(|s| s.skill == skill);
    let (device, name) = match &had {
        Some(had) => (had.device.as_str(), had.device_name.as_str()),
        None => (here.id.as_str(), here.name.as_str()),
    };
    let schedule = Schedule::new(skill, days, times, device, name)?;
    ws.set_schedule(id, skill, Some(&schedule)).map_err(text)
}

/// Run the schedule of skill `skill` of agent `id` on this device from now
/// on; also how this device writes its new name after a rename.
pub fn take(ws: &Workspace, id: &str, skill: &str, here: &Device) -> CmdResult<()> {
    check_skill(ws, id, skill)?;
    let had = ws
        .schedules(id)
        .map_err(text)?
        .into_iter()
        .find(|s| s.skill == skill)
        .ok_or("This skill has no schedule any more.")?;
    let schedule = Schedule::new(skill, &had.days, &had.times, &here.id, &here.name)?;
    ws.set_schedule(id, skill, Some(&schedule)).map_err(text)
}

/// This device, as the space's engine knows it.
fn here(engine: &docsync::SyncEngine) -> Device {
    let writer = engine.writer();
    Device {
        id: writer.device_id.unwrap_or_default(),
        name: engine.device_name(),
    }
}

/// Set when skill `skill` of agent `id` starts by itself: on `days` at
/// `times`, or never with no days.
#[tauri::command]
pub async fn agent_set_schedule(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
    days: Vec<String>,
    times: Vec<String>,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_set_schedule", move || {
        let when = (!days.is_empty()).then_some((days.as_slice(), times.as_slice()));
        set(&Workspace::new(engine.root()), &id, &skill, when, &here(&engine))?;
        devlog::debug("app", format!("Agent {id}: set the schedule of skill {skill}"));
        edited();
        Ok(())
    })
    .await
}

/// Run the schedule of skill `skill` of agent `id` on this device instead.
#[tauri::command]
pub async fn agent_take_schedule(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    skill: String,
) -> CmdResult<()> {
    let (engine, edited) = state.engine(&workspace)?;
    commands::blocking("agent_take_schedule", move || {
        take(&Workspace::new(engine.root()), &id, &skill, &here(&engine))?;
        devlog::info(
            "app",
            format!("Agent {id}: skill {skill} runs on this device now"),
        );
        edited();
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_schedule_is_made_on_one_device_and_taken_over_on_another() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Email", "").unwrap();
        let skill = ws.create_skill(&id, "Triage", "").unwrap();
        let mac = Device {
            id: "mac".into(),
            name: "Mac".into(),
        };
        let mini = Device {
            id: "mini".into(),
            name: "Mac mini".into(),
        };
        let (days, times) = (strings(&["mon"]), strings(&["8:00"]));

        set(&ws, &id, &skill, Some((&days, &times)), &mac).unwrap();
        // Changed elsewhere, it stays where it runs.
        let later = strings(&["09:00"]);
        set(&ws, &id, &skill, Some((&days, &later)), &mini).unwrap();
        let shown: Vec<ScheduleInfo> = ws.schedules(&id).unwrap().into_iter().map(Into::into).collect();
        assert_eq!(
            shown,
            vec![ScheduleInfo {
                skill: skill.clone(),
                days: days.clone(),
                times: later,
                device: "mac".into(),
                device_name: "Mac".into(),
            }]
        );

        take(&ws, &id, &skill, &mini).unwrap();
        assert_eq!(ws.schedules(&id).unwrap()[0].device_name, "Mac mini");
        set(&ws, &id, &skill, None, &mini).unwrap();
        assert!(ws.schedules(&id).unwrap().is_empty());
        assert!(take(&ws, &id, &skill, &mini).is_err());
    }

    #[test]
    fn only_the_agents_own_skills_get_a_schedule() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let id = ws.create_agent("Email", "").unwrap();
        let page = ws.create_page("Notes", None).unwrap();
        let here = Device {
            id: "mac".into(),
            name: "Mac".into(),
        };
        let (days, times) = (strings(&["mon"]), strings(&["08:00"]));
        assert!(set(&ws, &id, &page, Some((&days, &times)), &here).is_err());
        assert!(set(&ws, "nobody", &page, Some((&days, &times)), &here).is_err());
        let skill = ws.create_skill(&id, "Triage", "").unwrap();
        assert!(set(&ws, &id, &skill, Some((&[], &times)), &here).is_err());
    }
}
