//! When a project's skills start by themselves (`docs/agents-design.md`,
//! "Schedules"): the `schedule` list in its `project.json`, which syncs, so
//! every device knows each one and which device runs it.
//!
//! ```json
//! "schedule": [
//!   {"skill": "<page id>", "days": ["mon", "tue", "wed", "thu", "fri"],
//!    "times": ["08:00", "16:00"], "device": "<device id>", "device_name": "Anna's Mac mini",
//!    "prompt": "Only the mail from customers."}
//! ]
//! ```
//!
//! `prompt` is optional: what a scheduled start tells the agent besides
//! doing the skill.
//!
//! A skill has one schedule at most. The device is the id sync gives it
//! (`SyncConfig::device_id`), so two devices with one name are told apart;
//! its name is kept beside it for the other devices to show, and the
//! device itself writes it again after a rename. Times are the running
//! device's own clock. Entries this version can't read stay as written.

use serde_json::{Map, Value, json};

use crate::layout::PROJECTS_DIR;
use crate::workspace::Workspace;
use crate::{Error, Result};

/// The field of `project.json` that holds its schedules.
pub const PROJECT_SCHEDULE: &str = "schedule";

/// The days of the week, Monday first, as a schedule names them.
pub const DAYS: [&str; 7] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

/// When one skill starts by itself, and on which device.
#[derive(Debug, Clone, PartialEq)]
pub struct Schedule {
    /// The skill, by its page's id.
    pub skill: String,
    /// Some of [`DAYS`], in their order.
    pub days: Vec<String>,
    /// "HH:MM", 24-hour, earliest first.
    pub times: Vec<String>,
    /// The id of the device that runs it.
    pub device: String,
    /// What that device was called when it last wrote this.
    pub device_name: String,
    /// What a start sends along with the skill; empty for nothing.
    pub prompt: String,
}

impl Schedule {
    /// A schedule as given: days and times in order, each once. An error
    /// says what's wrong with it, for the person who set it.
    pub fn new(
        skill: &str,
        days: &[String],
        times: &[String],
        device: &str,
        device_name: &str,
    ) -> std::result::Result<Schedule, String> {
        let days: Vec<String> = DAYS
            .iter()
            .filter(|day| days.iter().any(|d| d == *day))
            .map(|day| day.to_string())
            .collect();
        if days.is_empty() {
            return Err("Pick at least one day.".into());
        }
        let mut clean = Vec::new();
        for time in times {
            clean.push(time_of(time).ok_or_else(|| format!("“{time}” isn't a time like 08:00."))?);
        }
        clean.sort();
        clean.dedup();
        if clean.is_empty() {
            return Err("Add at least one time.".into());
        }
        Ok(Schedule {
            skill: skill.to_string(),
            days,
            times: clean,
            device: device.to_string(),
            device_name: device_name.trim().to_string(),
            prompt: String::new(),
        })
    }

    /// The same schedule, sending `prompt` along when it starts.
    pub fn with_prompt(self, prompt: &str) -> Schedule {
        Schedule {
            prompt: prompt.trim().to_string(),
            ..self
        }
    }

    /// Read an entry. `None` when it isn't one: no skill, no device, or no
    /// day or time this version can read. "weekdays" and "daily" stand for
    /// their days, as written by hand.
    pub fn from_json(value: &Value) -> Option<Schedule> {
        let text = |key: &str| value[key].as_str().map(str::trim).filter(|t| !t.is_empty());
        let days: Vec<String> = match &value["days"] {
            Value::String(days) if days == "weekdays" => DAYS[..5].iter().map(|d| d.to_string()).collect(),
            Value::String(days) if days == "daily" => DAYS.iter().map(|d| d.to_string()).collect(),
            Value::Array(days) => days
                .iter()
                .filter_map(|d| d.as_str().map(str::to_string))
                .collect(),
            _ => Vec::new(),
        };
        let times: Vec<String> = value["times"]
            .as_array()?
            .iter()
            .filter_map(|t| t.as_str().map(str::to_string))
            .collect();
        let times: Vec<String> = times.iter().filter(|t| time_of(t).is_some()).cloned().collect();
        Schedule::new(
            text("skill")?,
            &days,
            &times,
            text("device")?,
            text("device_name").unwrap_or_default(),
        )
        .ok()
        .map(|s| s.with_prompt(text("prompt").unwrap_or_default()))
    }

    fn to_json(&self) -> Value {
        let mut entry = json!({
            "skill": self.skill,
            "days": self.days,
            "times": self.times,
            "device": self.device,
            "device_name": self.device_name,
        });
        if !self.prompt.is_empty() {
            entry["prompt"] = json!(self.prompt);
        }
        entry
    }
}

/// "8:00" or "08:00" as "08:00"; `None` for anything that isn't a time of day.
fn time_of(text: &str) -> Option<String> {
    let (hours, minutes) = text.trim().split_once(':')?;
    let digits = |s: &str| !s.is_empty() && s.len() <= 2 && s.bytes().all(|b| b.is_ascii_digit());
    if !digits(hours) || minutes.len() != 2 || !digits(minutes) {
        return None;
    }
    let (hours, minutes): (u32, u32) = (hours.parse().ok()?, minutes.parse().ok()?);
    (hours < 24 && minutes < 60).then(|| format!("{hours:02}:{minutes:02}"))
}

impl Workspace {
    /// The project's schedules that this version can read.
    pub fn schedules(&self, project: &str) -> Result<Vec<Schedule>> {
        let manifest = self.read_project_json(project)?;
        Ok(manifest[PROJECT_SCHEDULE]
            .as_array()
            .map(|entries| entries.iter().filter_map(Schedule::from_json).collect())
            .unwrap_or_default())
    }

    /// Give `skill` of `project` its schedule, in place of the one it had, or
    /// none with `None`. Other skills' entries stay as they are.
    pub fn set_schedule(&self, project: &str, skill: &str, schedule: Option<&Schedule>) -> Result<()> {
        if !self.project_exists(project) {
            return Err(Error::InvalidData {
                path: format!("{PROJECTS_DIR}/{project}"),
                message: format!("there's no project {project:?}"),
            });
        }
        let path = self.project_dir(project)?.join(crate::project::PROJECT_MANIFEST);
        self.update_json(&path, |manifest: &mut Map<String, Value>| {
            let mut entries: Vec<Value> = manifest
                .get(PROJECT_SCHEDULE)
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let at = entries.iter().position(|e| e["skill"].as_str() == Some(skill));
            match (at, schedule) {
                (Some(at), Some(schedule)) => entries[at] = schedule.to_json(),
                (None, Some(schedule)) => entries.push(schedule.to_json()),
                (Some(at), None) => {
                    entries.remove(at);
                }
                (None, None) => {}
            }
            if entries.is_empty() {
                manifest.remove(PROJECT_SCHEDULE);
            } else {
                manifest.insert(PROJECT_SCHEDULE.into(), Value::Array(entries));
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn strings(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn a_schedule_is_kept_in_order_and_once() {
        let schedule = Schedule::new(
            "triage",
            &strings(&["fri", "mon", "mon"]),
            &strings(&["16:00", "8:00", "08:00"]),
            "3f9a",
            " Mac mini ",
        )
        .unwrap();
        assert_eq!(schedule.days, strings(&["mon", "fri"]));
        assert_eq!(schedule.times, strings(&["08:00", "16:00"]));
        assert_eq!(schedule.device_name, "Mac mini");
    }

    #[test]
    fn a_schedule_needs_a_day_and_a_real_time() {
        let new =
            |days: &[&str], times: &[&str]| Schedule::new("s", &strings(days), &strings(times), "d", "D");
        assert!(new(&[], &["08:00"]).is_err());
        assert!(new(&["mon"], &[]).is_err());
        assert!(new(&["mon"], &["24:00"]).is_err());
        assert!(new(&["mon"], &["8"]).is_err());
        assert!(new(&["mon"], &["08:5"]).is_err());
        assert!(new(&["mon"], &["23:59"]).is_ok());
    }

    #[test]
    fn schedules_are_set_per_skill_and_keep_what_this_version_cannot_read() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let project = ws.create_project("Email", "").unwrap();
        ws.set_project_field(
            &project,
            PROJECT_SCHEDULE,
            Some(json!([
                {"skill": "old", "days": "weekdays", "times": ["08:00"], "device": "mini"},
                {"skill": "odd", "when": "at dawn"},
            ])),
        )
        .unwrap();
        let read = ws.schedules(&project).unwrap();
        assert_eq!(read.len(), 1);
        assert_eq!(read[0].days, strings(&["mon", "tue", "wed", "thu", "fri"]));
        assert_eq!(read[0].device_name, "");

        let triage = Schedule::new("triage", &strings(&["sat"]), &strings(&["09:30"]), "mac", "Mac")
            .unwrap()
            .with_prompt(" Only the mail from customers. ");
        ws.set_schedule(&project, "triage", Some(&triage)).unwrap();
        let entry = &ws.read_project_json(&project).unwrap()[PROJECT_SCHEDULE][2];
        assert_eq!(entry["prompt"], "Only the mail from customers.");
        let moved = Schedule {
            device: "mac".into(),
            ..read[0].clone()
        };
        ws.set_schedule(&project, "old", Some(&moved)).unwrap();
        assert_eq!(ws.schedules(&project).unwrap(), vec![moved, triage]);

        ws.set_schedule(&project, "old", None).unwrap();
        ws.set_schedule(&project, "triage", None).unwrap();
        let manifest = ws.read_project_json(&project).unwrap();
        assert_eq!(
            manifest[PROJECT_SCHEDULE],
            json!([{"skill": "odd", "when": "at dawn"}])
        );
        assert!(ws.set_schedule("nobody", "triage", None).is_err());
    }
}
