//! Relations seen from the database they link to: which rows link to each
//! of its rows, and changing that from its side. Only the relation column's
//! side is stored ([`crate::database`]).

use std::collections::BTreeMap;

use serde_json::Value;

use super::Workspace;
use crate::Result;
use crate::database::{ColumnType, backlink_id, parse_backlink_id};

/// A relation column that links to a database, as that database shows it:
/// a column of its own whose cells are the rows that link to each row.
#[derive(Debug, Clone, PartialEq)]
pub struct Backlink {
    /// Its id in the database it links to: [`backlink_id`].
    pub id: String,
    /// The linking database's name, with the column's name when that
    /// database has several such columns (or is the same database).
    pub name: String,
    /// The database whose relation column it is.
    pub database: String,
    /// That relation column's id.
    pub column: String,
    /// For each row linked to, the rows that link to it, in their order.
    pub rows: BTreeMap<String, Vec<String>>,
}

impl Workspace {
    /// The relation columns of every database (`db` too) that link to `db`.
    pub fn backlinks(&self, db: &str) -> Result<Vec<Backlink>> {
        let mut backlinks = Vec::new();
        for source in self.list_databases()? {
            let Ok(schema) = self.read_schema(&source) else {
                continue;
            };
            let columns: Vec<_> = schema
                .columns
                .iter()
                .filter(|c| c.kind == ColumnType::Relation && c.database.as_deref() == Some(db))
                .collect();
            if columns.is_empty() {
                continue;
            }
            let rows = self.read_rows(&source)?;
            for column in &columns {
                let name = if columns.len() == 1 && source != db {
                    schema.name.clone()
                } else {
                    format!("{} ({})", schema.name, column.name)
                };
                let mut linked: BTreeMap<String, Vec<String>> = BTreeMap::new();
                for row in &rows {
                    for target in linked_rows(row.cells.get(&column.id)) {
                        linked.entry(target).or_default().push(row.id.clone());
                    }
                }
                backlinks.push(Backlink {
                    id: backlink_id(&source, &column.id),
                    name,
                    database: source.clone(),
                    column: column.id.clone(),
                    rows: linked,
                });
            }
        }
        Ok(backlinks)
    }

    /// Make `from` the rows that link to `row` of `db` through the relation
    /// column `backlink` stands for ([`backlink_id`]): each row of that
    /// column's database gets `row` in its cell, or loses it. Rows whose
    /// cell stays the same aren't written.
    pub fn set_backlinks(&self, db: &str, row: &str, backlink: &str, from: &[String]) -> Result<()> {
        let missing = || self.schema_error(db, format!("no relation links here as {backlink}"));
        let (source, column) = parse_backlink_id(backlink).ok_or_else(missing)?;
        let links_here = self.read_schema(source).ok().and_then(|schema| {
            let c = schema.column(column)?;
            (c.kind == ColumnType::Relation && c.database.as_deref() == Some(db)).then_some(())
        });
        links_here.ok_or_else(missing)?;
        for other in self.read_rows(source)? {
            let mut links = linked_rows(other.cells.get(column));
            let wanted = from.contains(&other.id);
            if links.iter().any(|l| l == row) == wanted {
                continue;
            }
            if wanted {
                links.push(row.to_string());
            } else {
                links.retain(|l| l != row);
            }
            if links.is_empty() {
                self.clear_page_property(&other.id, column)?;
            } else {
                self.set_page_property(&other.id, column, links.into())?;
            }
        }
        Ok(())
    }
}

/// The row ids in a relation cell; a value of another type has none.
fn linked_rows(cell: Option<&Value>) -> Vec<String> {
    cell.and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|id| id.as_str().map(String::from))
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::{Map, json};

    use super::*;
    use crate::database::ColumnChange;

    #[test]
    fn a_relation_shows_both_ways_and_changes_from_either() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let projects = ws.create_database("Projects", &[]).unwrap();
        let tasks = ws.create_database("Tasks", &[]).unwrap();
        let project = ws.add_column(&tasks, "Project", ColumnType::Relation).unwrap();
        let to_projects = ColumnChange {
            database: Some(projects.clone()),
            ..Default::default()
        };
        ws.update_column(&tasks, &project, &to_projects).unwrap();
        let site = ws.add_row(&projects, Map::new()).unwrap();
        let write = ws.add_row(&tasks, Map::new()).unwrap();
        let test = ws.add_row(&tasks, Map::new()).unwrap();
        ws.set_cell(&tasks, &write, &project, json!([site])).unwrap();

        let backlinks = ws.backlinks(&projects).unwrap();
        assert_eq!(backlinks.len(), 1);
        let backlink = &backlinks[0];
        assert_eq!(backlink.name, "Tasks");
        assert_eq!(backlink.rows[&site], std::slice::from_ref(&write));
        assert!(ws.backlinks(&tasks).unwrap().is_empty());

        // From the projects' side: the tasks' cells change.
        ws.set_backlinks(&projects, &site, &backlink.id, std::slice::from_ref(&test))
            .unwrap();
        assert!(!ws.read_row(&tasks, &write).unwrap().cells.contains_key(&project));
        assert_eq!(ws.read_row(&tasks, &test).unwrap().cells[&project], json!([site]));
        assert!(ws.set_backlinks(&projects, &site, "nope.x", &[]).is_err());
        assert!(ws.set_backlinks(&tasks, &site, &backlink.id, &[]).is_err());
    }

    #[test]
    fn a_relation_to_its_own_database_names_its_column() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let tasks = ws.create_database("Tasks", &[]).unwrap();
        let parent = ws.add_column(&tasks, "Parent", ColumnType::Relation).unwrap();
        let change = ColumnChange {
            database: Some(tasks.clone()),
            ..Default::default()
        };
        ws.update_column(&tasks, &parent, &change).unwrap();
        assert_eq!(ws.backlinks(&tasks).unwrap()[0].name, "Tasks (Parent)");
    }
}
