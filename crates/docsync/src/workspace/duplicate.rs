//! Duplicating a page: a copy of it next to it, with copies of the pages
//! inside it, their text and files, and of the databases only those pages
//! show, with their rows. A database another page shows too stays one: the
//! copy shows the same database.
//!
//! Every copy gets a new id; links between the pages still lead to the
//! originals. Favorites and schedules aren't copied: they name the page.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;

use serde_json::{Map, Value};

use super::{PAGE_NAME, ROW_FIELD, Workspace, new_id, page_name, put_position, row_database};
use crate::database_page::DatabasePage;
use crate::error::IoContext;
use crate::layout::{DATABASE_SCHEMA, PAGE_META, PAGES_DIR, TEMP_SUFFIX};
use crate::skills::page_project;
use crate::{Error, Result};

/// What a copy is called: its original's title, marked.
pub fn copy_title(title: &str) -> String {
    let title = title.trim();
    format!("{} (copy)", if title.is_empty() { "Untitled" } else { title })
}

impl Workspace {
    /// Duplicate page `id` (see the module's description) and return the
    /// copy's id. It goes right after the page, called [`copy_title`].
    /// A database's row isn't duplicated this way.
    pub fn duplicate_page(&self, id: &str) -> Result<String> {
        let metas = self.page_metas()?;
        let Some(meta) = metas.get(id) else {
            return Err(self.page_error(id, "no such page"));
        };
        if row_database(meta).is_some() {
            return Err(self.page_error(id, "a database's row can't be duplicated"));
        }
        let pages = subtree(&metas, id);
        let in_copy: HashSet<&str> = pages.iter().map(String::as_str).collect();

        // The databases only the copied pages show go along, with their rows.
        let mut databases: HashMap<String, String> = HashMap::new();
        for page in &pages {
            let Some(db) = DatabasePage::from_meta(&metas[page]).and_then(|p| p.database) else {
                continue;
            };
            let only_here = metas.iter().all(|(other, meta)| {
                in_copy.contains(other.as_str())
                    || DatabasePage::from_meta(meta).and_then(|p| p.database).as_deref() != Some(&db)
            });
            if only_here && self.database_exists(&db) {
                databases.entry(db).or_insert_with(new_id);
            }
        }
        let rows: HashMap<String, String> = metas
            .iter()
            .filter(|(_, meta)| row_database(meta).is_some_and(|db| databases.contains_key(db)))
            .map(|(row, _)| (row.clone(), new_id()))
            .collect();
        let copies: HashMap<String, String> = pages.iter().map(|p| (p.clone(), new_id())).collect();

        let title = copy_title(page_name(meta));
        let position = self.position_after(&metas, id);
        for page in &pages {
            let mut copy = metas[page].as_object().cloned().unwrap_or_default();
            if page == id {
                copy.insert(PAGE_NAME.into(), title.clone().into());
                copy.remove(super::OLD_PAGE_NAME);
                put_position(&mut copy, position);
            } else if let Some(parent) = copy.get("parent").and_then(Value::as_str) {
                let parent = copies.get(parent).cloned().unwrap_or_else(|| parent.to_string());
                copy.insert("parent".into(), parent.into());
            }
            if let Some(field) = copy.get_mut("database").and_then(Value::as_object_mut)
                && let Some(db) = field.get("id").and_then(Value::as_str)
                && let Some(new) = databases.get(db)
            {
                field.insert("id".into(), new.clone().into());
            }
            self.copy_page(page, &copies[page], copy)?;
        }
        for (old, new) in &databases {
            self.copy_database(old, new, &databases)?;
        }
        // A database page's title is its database's name.
        if let Some(db) = DatabasePage::from_meta(meta).and_then(|p| p.database)
            && let Some(new) = databases.get(&db)
        {
            self.rename_database(new, &title)?;
        }
        for (old, new) in &rows {
            let mut copy = metas[old].as_object().cloned().unwrap_or_default();
            let row = copy.get_mut(ROW_FIELD).and_then(Value::as_object_mut);
            if let Some(row) = row
                && let Some(db) = row.get("database").and_then(Value::as_str)
            {
                let db = databases[db].clone();
                row.insert("database".into(), db.into());
            }
            // A relation to a copied database links to the copies of its rows.
            if let Some(cells) = copy.get_mut("properties").and_then(Value::as_object_mut) {
                for cell in cells.values_mut() {
                    if let Value::Array(linked) = cell {
                        for target in linked.iter_mut() {
                            if let Some(new) = target.as_str().and_then(|t| rows.get(t)) {
                                *target = new.clone().into();
                            }
                        }
                    }
                }
            }
            self.copy_page(old, new, copy)?;
        }
        Ok(copies[id].clone())
    }

    /// Every page's meta.json, by id; one that doesn't parse as an empty object.
    fn page_metas(&self) -> Result<HashMap<String, Value>> {
        Ok(self
            .list_pages()?
            .into_iter()
            .map(|id| {
                let meta = self
                    .read_page_meta(&id)
                    .unwrap_or_else(|_| Value::Object(Map::new()));
                (id, meta)
            })
            .collect())
    }

    /// Where a copy of `id` goes among the pages next to it: between it and
    /// the next one, when it has a place of its own. Without one it sorts by
    /// title, which puts the copy after it.
    fn position_after(&self, metas: &HashMap<String, Value>, id: &str) -> Option<f64> {
        let position = |meta: &Value| meta["position"].as_f64().filter(|p| p.is_finite());
        let meta = &metas[id];
        let here = position(meta)?;
        let parent = meta["parent"].as_str();
        let project = page_project(meta);
        let next = metas
            .iter()
            .filter(|(other, m)| {
                *other != id
                    && row_database(m).is_none()
                    && m["parent"].as_str() == parent
                    && (parent.is_some() || page_project(m) == project)
            })
            .filter_map(|(_, m)| position(m))
            .filter(|p| *p > here)
            .fold(None, |min: Option<f64>, p| Some(min.map_or(p, |m| m.min(p))));
        Some(next.map_or(here + 1.0, |next| (here + next) / 2.0))
    }

    /// Copy page `from`'s folder (text, files) as page `to`, with `meta`.
    fn copy_page(&self, from: &str, to: &str, mut meta: Map<String, Value>) -> Result<()> {
        copy_dir(&self.page_dir(from)?, &self.page_dir(to)?)?;
        meta.insert("id".into(), to.into());
        self.write_json(&self.page_dir(to)?.join(PAGE_META), &Value::Object(meta))
    }

    /// Copy database `from` as `to`; its relation columns to databases
    /// copied with it (`copies`) link to the copies.
    fn copy_database(&self, from: &str, to: &str, copies: &HashMap<String, String>) -> Result<()> {
        copy_dir(&self.database_dir(from)?, &self.database_dir(to)?)?;
        self.update_json(&self.database_dir(to)?.join(DATABASE_SCHEMA), |schema| {
            schema.insert("id".into(), to.into());
            if let Some(columns) = schema.get_mut("columns").and_then(Value::as_object_mut) {
                for column in columns.values_mut() {
                    if let Some(new) = column["database"].as_str().and_then(|db| copies.get(db)) {
                        column["database"] = new.clone().into();
                    }
                }
            }
        })
    }

    fn page_error(&self, id: &str, message: &str) -> Error {
        Error::InvalidData {
            path: format!("{PAGES_DIR}/{id}/{PAGE_META}"),
            message: message.into(),
        }
    }
}

/// `id` and the pages inside it, at any depth, parents first; rows aren't
/// inside a page.
fn subtree(metas: &HashMap<String, Value>, id: &str) -> Vec<String> {
    let mut out = vec![id.to_string()];
    let mut seen: HashSet<String> = out.iter().cloned().collect();
    let mut at = 0;
    while at < out.len() {
        let parent = out[at].clone();
        let mut kids: Vec<&String> = metas
            .iter()
            .filter(|(_, m)| row_database(m).is_none() && m["parent"].as_str() == Some(parent.as_str()))
            .map(|(kid, _)| kid)
            .collect();
        kids.sort();
        for kid in kids {
            // A hand edit can make pages each other's parents.
            if seen.insert(kid.clone()) {
                out.push(kid.clone());
            }
        }
        at += 1;
    }
    out
}

/// Copy the files in `from`, and its folders', to `to`; half-written ones stay behind.
fn copy_dir(from: &Path, to: &Path) -> Result<()> {
    fs::create_dir_all(to).at(to)?;
    for entry in fs::read_dir(from).at(from)? {
        let entry = entry.at(from)?;
        let path = entry.path();
        let target = to.join(entry.file_name());
        if entry.file_type().at(&path)?.is_dir() {
            copy_dir(&path, &target)?;
        } else if !entry.file_name().to_string_lossy().ends_with(TEMP_SUFFIX) {
            fs::copy(&path, &target).at(&path)?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use serde_json::{Map, json};

    use super::*;
    use crate::database::ColumnType;

    fn ws() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        (dir, ws)
    }

    fn children(ws: &Workspace, parent: &str) -> Vec<String> {
        let mut kids: Vec<String> = ws
            .list_pages()
            .unwrap()
            .into_iter()
            .filter(|p| ws.read_page_meta(p).unwrap()["parent"].as_str() == Some(parent))
            .collect();
        kids.sort();
        kids
    }

    #[test]
    fn a_page_is_copied_with_its_text_files_and_pages() {
        let (_dir, ws) = ws();
        let page = ws.create_page("Plan", None).unwrap();
        ws.write_body(&page, "Some text ![](assets/a.png)").unwrap();
        ws.add_page_asset(&page, "a.png", b"png").unwrap();
        let under = ws.create_page("Notes", Some(&page)).unwrap();
        ws.write_body(&under, "More").unwrap();
        let deeper = ws.create_page("Deeper", Some(&under)).unwrap();

        let copy = ws.duplicate_page(&page).unwrap();

        let meta = ws.read_page_meta(&copy).unwrap();
        assert_eq!(
            (meta["id"].as_str(), page_name(&meta)),
            (Some(copy.as_str()), "Plan (copy)")
        );
        assert_eq!(meta["parent"], Value::Null);
        assert_eq!(ws.read_body(&copy).unwrap(), "Some text ![](assets/a.png)");
        assert_eq!(
            fs::read(ws.page_assets_dir(&copy).unwrap().join("a.png")).unwrap(),
            b"png"
        );
        let copied = children(&ws, &copy);
        assert_eq!(copied.len(), 1);
        assert_ne!(copied[0], under);
        assert_eq!(ws.read_body(&copied[0]).unwrap(), "More");
        assert_eq!(page_name(&ws.read_page_meta(&copied[0]).unwrap()), "Notes");
        assert_eq!(children(&ws, &copied[0]).len(), 1);
        // The original is as it was.
        assert_eq!(children(&ws, &page), vec![under.clone()]);
        assert_eq!(children(&ws, &under), vec![deeper]);
        assert_eq!(ws.list_pages().unwrap().len(), 6);
    }

    #[test]
    fn the_copy_goes_right_after_the_page() {
        let (_dir, ws) = ws();
        let parent = ws.create_page("Parent", None).unwrap();
        let first = ws.create_page("B", Some(&parent)).unwrap();
        let second = ws.create_page("A", Some(&parent)).unwrap();
        ws.set_page_position(&first, Some(1.0)).unwrap();
        ws.set_page_position(&second, Some(2.0)).unwrap();
        let copy = ws.duplicate_page(&first).unwrap();
        let meta = ws.read_page_meta(&copy).unwrap();
        assert_eq!(meta["position"], json!(1.5));
        assert_eq!(meta["parent"].as_str(), Some(parent.as_str()));
        // The last one: after it.
        let last = ws.duplicate_page(&second).unwrap();
        assert_eq!(ws.read_page_meta(&last).unwrap()["position"], json!(3.0));
        // Sorted by title: none, so the title puts it after.
        let plain = ws.create_page("", None).unwrap();
        let copy = ws.duplicate_page(&plain).unwrap();
        let meta = ws.read_page_meta(&copy).unwrap();
        assert_eq!(
            (page_name(&meta), meta.get("position")),
            ("Untitled (copy)", None)
        );
    }

    #[test]
    fn a_skill_stays_its_projects() {
        let (_dir, ws) = ws();
        let skill = ws.create_page("Check", None).unwrap();
        let path = ws.page_dir(&skill).unwrap().join(PAGE_META);
        ws.update_json(&path, |meta| {
            meta.insert("project".into(), "bot".into());
        })
        .unwrap();
        let copy = ws.duplicate_page(&skill).unwrap();
        assert_eq!(ws.read_page_meta(&copy).unwrap()["project"], json!("bot"));
    }

    #[test]
    fn a_database_only_the_pages_show_is_copied_with_its_rows() {
        let (_dir, ws) = ws();
        let db = ws.create_database("Tasks", &[]).unwrap();
        let page = ws.create_database_page("Tasks", None, Some(&db)).unwrap();
        let links = ws.add_column(&db, "Blocks", ColumnType::Relation).unwrap();
        ws.update_column(
            &db,
            &links,
            &crate::database::ColumnChange {
                database: Some(db.clone()),
                ..Default::default()
            },
        )
        .unwrap();
        let one = ws
            .add_row(&db, Map::from_iter([("title".into(), json!("One"))]))
            .unwrap();
        let two = ws
            .add_row(&db, Map::from_iter([("title".into(), json!("Two"))]))
            .unwrap();
        ws.set_cell(&db, &two, &links, json!([one])).unwrap();
        ws.write_body(&one, "Row text").unwrap();
        // Another database shown elsewhere too: the copy shows the same one.
        let shared = ws.create_database("Shared", &[]).unwrap();
        let view = ws
            .create_database_page("View", Some(&page), Some(&shared))
            .unwrap();
        ws.create_database_page("Elsewhere", None, Some(&shared)).unwrap();

        let copy = ws.duplicate_page(&page).unwrap();

        let copied_db = DatabasePage::from_meta(&ws.read_page_meta(&copy).unwrap())
            .and_then(|p| p.database)
            .unwrap();
        assert_ne!(copied_db, db);
        let schema = ws.read_schema(&copied_db).unwrap();
        assert_eq!(schema.name, "Tasks (copy)");
        assert_eq!(
            schema.column(&links).unwrap().database.as_deref(),
            Some(copied_db.as_str())
        );
        let rows = ws.read_rows(&copied_db).unwrap();
        assert_eq!(rows.len(), 2);
        let copy_of = |title: &str| {
            rows.iter()
                .find(|r| page_name(&ws.read_page_meta(&r.id).unwrap()) == title)
                .unwrap()
                .id
                .clone()
        };
        let (one_copy, two_copy) = (copy_of("One"), copy_of("Two"));
        assert!(![one.as_str(), two.as_str()].contains(&one_copy.as_str()));
        assert_eq!(ws.read_body(&one_copy).unwrap(), "Row text");
        assert_eq!(
            ws.read_row(&copied_db, &two_copy).unwrap().cells[&links],
            json!([one_copy])
        );
        // The original's rows are as they were.
        assert_eq!(ws.read_rows(&db).unwrap().len(), 2);
        assert_eq!(ws.read_row(&db, &two).unwrap().cells[&links], json!([one]));
        // The page under it shows the shared database still.
        let under = children(&ws, &copy);
        assert_eq!(under.len(), 1);
        assert_ne!(under[0], view);
        let shows = DatabasePage::from_meta(&ws.read_page_meta(&under[0]).unwrap()).and_then(|p| p.database);
        assert_eq!(shows.as_deref(), Some(shared.as_str()));
        assert_eq!(ws.list_databases().unwrap().len(), 3);
    }

    #[test]
    fn a_row_or_a_missing_page_is_refused() {
        let (_dir, ws) = ws();
        let db = ws.create_database("Tasks", &[]).unwrap();
        let row = ws.add_row(&db, Map::new()).unwrap();
        assert!(ws.duplicate_page(&row).is_err());
        assert!(ws.duplicate_page("nope").is_err());
    }
}
