//! Moving a workspace to a newer format ([`crate::WORKSPACE_FORMAT`]): each
//! step is safe to run again, and on two devices at once.

use std::fs;

use serde_json::{Map, Value, json};

use super::{
    OLD_PAGE_NAME, PAGE_NAME, ROW_FIELD, TITLE_COLUMN, Workspace, list_ids, object_field, row_database,
};
use crate::Result;
use crate::database::{Column, ColumnType};
use crate::error::IoContext;
use crate::layout::{LEGACY_DATABASE_ROWS, PAGE_BODY, PAGE_META};
use crate::skills::PAGE_PROJECT;
use crate::tasks::{By, PAGE_TASK, Said};
use crate::todos;

impl Workspace {
    /// Turn every task's steps into a checklist, and say which project it's
    /// in (`crate::tasks`, workspace format 6). The checklist then moves
    /// into the task's page ([`Workspace::move_checklists_into_pages`]).
    /// Returns how many tasks changed. Safe to run again, and on two devices at once: an item
    /// keeps its step's id, so both write the same.
    ///
    /// - A step becomes an item, ticked if it was done. Who did it, the
    ///   skill it started, what came of it and that it was skipped aren't
    ///   kept: an item only says whether a part is completed.
    /// - A task with one step gets no item: the step was the task.
    /// - A task whose steps were all done or skipped was done by that, and
    ///   now says so, since ticks no longer do.
    /// - Its project is the first of its steps' agents, or else who made
    ///   it: an agent, or the agent of the skill whose schedule did.
    pub fn turn_steps_into_checklists(&self) -> Result<usize> {
        let mut changed = 0;
        for id in self.list_pages()? {
            let Ok(meta) = self.read_page_meta(&id) else {
                continue;
            };
            let Some(steps) = meta[PAGE_TASK]["steps"].as_object() else {
                continue;
            };
            let mut steps: Vec<(&String, &Value)> = steps.iter().collect();
            let position = |step: &Value| step["position"].as_f64().unwrap_or(0.0);
            steps.sort_by(|a, b| position(a.1).total_cmp(&position(b.1)).then_with(|| a.0.cmp(b.0)));

            let by = By::from_json(&meta[PAGE_TASK]["by"]);
            let project = steps
                .iter()
                .find_map(|(_, step)| step["agent"].as_str().map(String::from))
                .or_else(|| match &by {
                    Some(By::Agent(agent)) => Some(agent.clone()),
                    Some(By::Schedule(skill)) => self
                        .read_page_meta(skill)
                        .ok()
                        .and_then(|skill| skill[PAGE_PROJECT].as_str().map(String::from)),
                    _ => None,
                });
            // The last that was said of a step, if every one is closed.
            let closed: Option<Vec<Said>> = steps
                .iter()
                .map(|(_, step)| {
                    let said = |key: &str| {
                        Some(Said {
                            at: step[key]["at"].as_i64()?,
                            by: By::from_json(&step[key]["by"]),
                        })
                    };
                    said("done").or_else(|| said("skipped"))
                })
                .collect();
            let done = closed.and_then(|said| said.into_iter().max_by_key(|said| said.at));
            let mut checklist = Map::new();
            if steps.len() > 1 {
                for (n, (step_id, step)) in steps.iter().enumerate() {
                    let mut item =
                        json!({ "title": step["title"].as_str().unwrap_or_default(), "position": n + 1 });
                    if let Some(at) = step["done"]["at"].as_i64() {
                        let by = By::from_json(&step["done"]["by"]);
                        item["done"] = Said { at, by }.to_json();
                    }
                    checklist.insert((*step_id).clone(), item);
                }
            }
            self.update_json(&self.page_dir(&id)?.join(PAGE_META), |meta| {
                let Some(task) = meta.get_mut(PAGE_TASK).and_then(Value::as_object_mut) else {
                    return;
                };
                task.remove("steps");
                task.entry("checklist").or_insert(checklist.into());
                if let Some(project) = project
                    && !task.contains_key("project")
                {
                    task.insert("project".into(), project.into());
                }
                if let Some(done) = done
                    && !task.contains_key("done")
                {
                    task.insert("done".into(), done.to_json());
                }
            })?;
            changed += 1;
        }
        Ok(changed)
    }

    /// Move every task's checklist into its page (`crate::todos`, workspace
    /// format 8): a to-do list at the top of the page's text, over what
    /// was there, in the order the checklist showed and ticked as it was.
    /// Who ticked an item and when isn't kept: the history has it. Returns
    /// how many tasks changed. Safe to run again, and on two devices at
    /// once, which write the same lines. After a crash halfway too: the
    /// page is written before its checklist goes, and a page that starts
    /// with the list already isn't given it again.
    pub fn move_checklists_into_pages(&self) -> Result<usize> {
        let mut changed = 0;
        for id in self.list_pages()? {
            let Ok(meta) = self.read_page_meta(&id) else {
                continue;
            };
            let Some(checklist) = meta[PAGE_TASK].get("checklist") else {
                continue;
            };
            let mut items: Vec<(&String, &Value)> = checklist.as_object().into_iter().flatten().collect();
            let position = |item: &Value| item["position"].as_f64().filter(|p| p.is_finite()).unwrap_or(0.0);
            items.sort_by(|a, b| position(a.1).total_cmp(&position(b.1)).then_with(|| a.0.cmp(b.0)));
            let list: String = items
                .iter()
                .map(|(_, item)| {
                    todos::line(
                        item["title"].as_str().unwrap_or_default(),
                        item["done"]["at"].is_i64(),
                    )
                })
                .collect();
            let body = self.read_body(&id).unwrap_or_default();
            if !list.is_empty() && !body.starts_with(&list) {
                let rest = body.trim_start_matches('\n');
                let body = if rest.is_empty() {
                    list
                } else {
                    format!("{list}\n{rest}")
                };
                self.write_file(&self.page_dir(&id)?.join(PAGE_BODY), body.as_bytes())?;
            }
            self.update_json(&self.page_dir(&id)?.join(PAGE_META), |meta| {
                if let Some(task) = meta.get_mut(PAGE_TASK).and_then(Value::as_object_mut) {
                    task.remove("checklist");
                }
            })?;
            changed += 1;
        }
        Ok(changed)
    }

    /// Rename every page's `title` field to `name` ([`PAGE_NAME`], workspace
    /// format 3). A page with both keeps its `name`. Returns how many pages
    /// changed. Safe to run again, and on two devices at once.
    pub fn rename_title_fields(&self) -> Result<usize> {
        let mut changed = 0;
        for id in self.list_pages()? {
            let Ok(meta) = self.read_page_meta(&id) else {
                continue;
            };
            if meta.get(OLD_PAGE_NAME).is_none() {
                continue;
            }
            self.update_json(&self.page_dir(&id)?.join(PAGE_META), |meta| {
                if let Some(title) = meta.remove(OLD_PAGE_NAME)
                    && !meta.get(PAGE_NAME).is_some_and(Value::is_string)
                {
                    meta.insert(PAGE_NAME.into(), title);
                }
            })?;
            changed += 1;
        }
        Ok(changed)
    }

    /// Give every database a title column, as databases made before there
    /// was one don't have (workspace format 3): its first text column
    /// becomes the title column, or a new one called "Name" (id
    /// [`TITLE_COLUMN`]) comes first. Then a row's cell of the title column
    /// becomes its page's title, replacing it. Returns how many files
    /// changed. Safe to run again, and on two devices at once: both make
    /// the same change.
    pub fn give_databases_titles(&self) -> Result<usize> {
        let mut changed = 0;
        let mut titles: std::collections::HashMap<String, String> = Default::default();
        for db in self.list_databases()? {
            let Ok(schema) = self.read_schema(&db) else {
                continue;
            };
            let column = match schema.title_column() {
                Some(c) => c.clone(),
                None => {
                    let column = match schema.columns.iter().find(|c| c.kind == ColumnType::Text) {
                        Some(text) => Column {
                            kind: ColumnType::Title,
                            ..text.clone()
                        },
                        None => {
                            let first = schema
                                .columns
                                .iter()
                                .filter_map(|c| c.position)
                                .fold(0.0, f64::min);
                            let mut id = TITLE_COLUMN.to_string();
                            for n in 2.. {
                                if schema.column(&id).is_none() {
                                    break;
                                }
                                id = format!("{TITLE_COLUMN}-{n}");
                            }
                            Column {
                                id,
                                name: "Name".into(),
                                kind: ColumnType::Title,
                                position: Some(first - 1.0),
                                options: Vec::new(),
                                colors: Default::default(),
                                database: None,
                                finished: Vec::new(),
                            }
                        }
                    };
                    self.edit_columns(&db, |columns| {
                        columns.insert(column.id.clone(), column.to_json());
                    })?;
                    changed += 1;
                    column
                }
            };
            titles.insert(db, column.id);
        }
        // One pass over the pages, rather than one per database.
        for row in self.list_pages()? {
            let Ok(meta) = self.read_page_meta(&row) else {
                continue;
            };
            let Some(column) = row_database(&meta).and_then(|db| titles.get(db)) else {
                continue;
            };
            let Some(cell) = meta["properties"].get(column) else {
                continue;
            };
            let title = match cell {
                Value::String(s) => s.clone(),
                Value::Null => String::new(),
                other => other.to_string(),
            };
            self.update_json(&self.page_dir(&row)?.join(PAGE_META), |meta| {
                meta.insert(PAGE_NAME.into(), title.into());
                meta.remove(OLD_PAGE_NAME);
                object_field(meta, "properties").remove(column);
            })?;
            changed += 1;
        }
        Ok(changed)
    }

    /// Move rows from the first layout (`databases/<db>/rows/<row>.json`
    /// and `.md`) into pages of their own. Returns how many were moved.
    /// Safe to run again, and after a crash halfway: a row's page is
    /// written before its old files are removed.
    pub fn move_rows_into_pages(&self) -> Result<usize> {
        let mut moved = 0;
        for db in self.list_databases()? {
            let dir = self.database_dir(&db)?.join(LEGACY_DATABASE_ROWS);
            for row in list_ids(&dir, None)? {
                let json_path = dir.join(format!("{row}.json"));
                let body_path = dir.join(format!("{row}.md"));
                let Ok(old) = self.read_json(&json_path) else {
                    continue;
                };
                let mut meta = json!({
                    "id": row,
                    PAGE_NAME: "",
                    "parent": null,
                    "properties": old["cells"].as_object().cloned().unwrap_or_default(),
                    ROW_FIELD: { "database": db },
                });
                if let Some(position) = old["position"].as_f64() {
                    meta[ROW_FIELD]["position"] = json!(position);
                }
                if old["display"].is_object() {
                    meta["display"] = old["display"].clone();
                }
                let body = match fs::read_to_string(&body_path) {
                    Ok(body) => body,
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => String::new(),
                    Err(e) => return Err(e).at(&body_path),
                };
                self.write_file(&self.page_dir(&row)?.join(PAGE_BODY), body.as_bytes())?;
                self.write_json(&self.page_dir(&row)?.join(PAGE_META), &meta)?;
                if body_path.is_file() {
                    fs::remove_file(&body_path).at(&body_path)?;
                }
                fs::remove_file(&json_path).at(&json_path)?;
                moved += 1;
            }
            // Gone once empty; whatever else is left (a conflict copy) stays.
            let _ = fs::remove_dir(&dir);
        }
        Ok(moved)
    }
}
