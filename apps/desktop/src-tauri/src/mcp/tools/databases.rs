//! The tools for databases and their rows: listing databases, creating one
//! with its columns and a page that shows it, adding and changing rows,
//! and querying them by cells named as the user sees them.

use std::cmp::Ordering;

use docsync::database::{ColumnChange, ColumnType, Schema};
use docsync::database_page::DatabasePage;
use docsync::workspace::TITLE_COLUMN;
use serde_json::{Map, Value, json};

use super::cells::{
    CELLS, cell_equals, cell_for_agent, cells_for, column_named, columns_json, compare_cells, schema_of,
};
use super::{Tools, check_parent, limit, optional, required, views};
use crate::commands::{CmdResult, text};
use crate::{databases, tree};

pub(super) fn definitions() -> Vec<Value> {
    vec![
        json!({
            "name": "list_databases",
            "description": "Every database: its id, name, columns (with their types and options), \
                            how many rows it has and the pages that show it.",
            "inputSchema": { "type": "object", "properties": {} },
        }),
        json!({
            "name": "create_database",
            "description": "Create a database, and a page that shows it: as a table, or as a board \
                            with “view”. It has a title column called “Name”; give the other \
                            columns. Returns the ids of the database and of its page.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "columns": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "name": { "type": "string" },
                                "type": {
                                    "type": "string",
                                    "enum": ["text", "number", "checkbox", "select", "multi_select", "date", "url", "relation", "created_time", "edited_time", "title"],
                                    "description": "“text” if left out. “title” renames the title column instead of adding one.",
                                },
                                "options": { "type": "array", "items": { "type": "string" }, "description": "A select or multi-select column's choices." },
                                "linked_database": { "type": "string", "description": "A relation column's: the id of the database it links to." },
                                "finished": super::columns::finished_schema(),
                            },
                            "required": ["name"],
                        },
                    },
                    "parent": { "type": "string", "description": "The id of the page to put the database's page under. Left out: the top level." },
                    "folder": { "type": "string", "description": "For a page at the top level, the id of the folder to put it in (from list_folders). Left out: the first folder." },
                    "view": {
                        "type": "object",
                        "description": "How its page shows it, as set_view takes it. Left out: a table.",
                        "properties": views::view_properties(),
                    },
                },
                "required": ["name"],
            },
        }),
        json!({
            "name": "add_rows",
            "description": "Add rows to a database, in the order given. Returns their ids. A row is \
                            a page: give it text of its own with update_page.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "database": { "type": "string", "description": "The database's id." },
                    "rows": { "type": "array", "items": { "type": "object" }, "description": format!("Each row is {CELLS}") },
                },
                "required": ["database", "rows"],
            },
        }),
        json!({
            "name": "update_row",
            "description": "Change cells of a database row. Cells left out stay as they are.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "row": { "type": "string", "description": "The row's id." },
                    "cells": { "type": "object", "description": format!("The cells to change: {CELLS} null empties a cell.") },
                },
                "required": ["row", "cells"],
            },
        }),
        json!({
            "name": "query_database",
            "description": "A database's columns and rows, each row with its id and its cells by \
                            column name (an empty cell is left out).",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "database": { "type": "string", "description": "The database's id." },
                    "where": { "type": "object", "description": "Only rows whose cells equal these: column name → value (text ignoring case; null for an empty cell)." },
                    "sort_by": { "type": "string", "description": "A column name. Left out: the order the rows were added in." },
                    "descending": { "type": "boolean" },
                    "limit": { "type": "integer", "description": "How many rows at most (100 if left out)." },
                },
                "required": ["database"],
            },
        }),
    ]
}

impl Tools {
    pub(super) fn call_databases(&mut self, name: &str, args: &Value) -> Option<CmdResult<Value>> {
        Some(match name {
            "list_databases" => self.list_databases(),
            "create_database" => self.create_database(args),
            "add_rows" => self.add_rows(args),
            "update_row" => self.update_row(args),
            "query_database" => self.query_database(args),
            _ => return None,
        })
    }

    fn list_databases(&self) -> CmdResult<Value> {
        let ws = self.ws();
        let pages = tree::list_pages(&ws).map_err(text)?;
        let mut all = Vec::new();
        for id in ws.list_databases().map_err(text)? {
            let Ok(schema) = ws.read_schema(&id) else { continue };
            let of_kind = |kind: &'static str| {
                let id = id.clone();
                pages
                    .iter()
                    .filter(move |p| p.kind == kind && p.database.as_deref() == Some(id.as_str()))
            };
            all.push(json!({
                "id": id,
                "name": schema.name,
                "columns": columns_json(&schema),
                "rows": of_kind("row").count(),
                "pages": of_kind("database").map(|p| p.id.as_str()).collect::<Vec<_>>(),
            }));
        }
        Ok(all.into())
    }

    fn create_database(&mut self, args: &Value) -> CmdResult<Value> {
        let name = databases::name_of(required(args, "name")?, "database")?;
        let parent = optional(args, "parent");
        let columns = new_columns(args.get("columns"))?;
        let view_args = args.get("view").filter(|v| !v.is_null()).cloned();
        if view_args.as_ref().is_some_and(|v| !v.is_object()) {
            return Err("“view” is an object: {\"type\": \"board\", \"group_by\": …}.".into());
        }
        if let Some(parent) = parent {
            self.may_change(&self.ws(), parent)?;
        }
        let folder = super::new_page_folder(&self.ws(), args, parent)?;
        let mut owner = None;
        for column in &columns {
            let change = column.change();
            let made = super::columns::new_column(&column.name, column.kind, &change);
            let unowned = Schema::from_json("", &json!({ "name": name }));
            owner = owner.or(self.finished_owner(&unowned, &made, &change)?);
        }
        self.edit(&format!("Create database “{name}”"), |edit| {
            let ws = edit.workspace();
            if let Some(parent) = parent {
                check_parent(ws, parent)?;
            }
            let db = databases::create(ws, &name)?;
            for column in &columns {
                let mut change = column.change();
                let id = if column.kind == ColumnType::Title {
                    change.name = Some(column.name.clone());
                    TITLE_COLUMN.to_string()
                } else {
                    ws.add_column(&db, &column.name, column.kind).map_err(text)?
                };
                databases::check_linked_database(ws, &change)?;
                if change != ColumnChange::default() {
                    ws.update_column(&db, &id, &change).map_err(text)?;
                }
            }
            super::columns::take_table(ws, &db, owner.as_deref())?;
            let page = ws.create_database_page(&name, parent, Some(&db)).map_err(text)?;
            if folder.is_some() {
                ws.set_page_folder(&page, folder).map_err(text)?;
            }
            let schema = ws.read_schema(&db).map_err(text)?;
            if let Some(view_args) = &view_args {
                let meta = ws.read_page_meta(&page).map_err(text)?;
                let shown = DatabasePage::from_meta(&meta).ok_or("The page shows no database.")?;
                let mut view = shown.views[0].clone();
                views::set_up(&mut view, &schema, view_args)?;
                ws.set_page_view(&page, &view.id, Some(&view)).map_err(text)?;
            }
            Ok(json!({ "database": db, "page": page, "columns": columns_json(&schema) }))
        })
    }

    fn add_rows(&mut self, args: &Value) -> CmdResult<Value> {
        let db = required(args, "database")?;
        let schema = schema_of(&self.ws(), db)?;
        let rows = args["rows"]
            .as_array()
            .filter(|rows| !rows.is_empty())
            .ok_or("Give the rows to add in “rows”, each an object of column name → value.")?;
        // Every value is checked before the first row is written.
        let rows = rows
            .iter()
            .map(|row| cells_for(&schema, row))
            .collect::<CmdResult<Vec<_>>>()?;
        let message = match rows.len() {
            1 => format!("Add a row to “{}”", schema.name),
            n => format!("Add {n} rows to “{}”", schema.name),
        };
        self.edit(&message, |edit| {
            let ws = edit.workspace();
            let mut ids = Vec::new();
            for cells in &rows {
                let row = ws.add_row(db, Map::new()).map_err(text)?;
                for (column, value) in cells.iter().filter(|(_, value)| value.is_some()) {
                    databases::write_cell(ws, db, &row, column, value.clone())?;
                }
                ids.push(row);
            }
            Ok(json!({ "rows": ids }))
        })
    }

    fn update_row(&mut self, args: &Value) -> CmdResult<Value> {
        let row = required(args, "row")?;
        let ws = self.ws();
        let db = ws
            .find_row(row)
            .filter(|db| ws.database_exists(db))
            .ok_or_else(|| format!("No row has the id “{row}”. Find rows with query_database."))?;
        let schema = schema_of(&ws, &db)?;
        let cells = cells_for(&schema, &args["cells"])?;
        if cells.is_empty() {
            return Err("Give the cells to change in “cells”, as column name → value.".into());
        }
        self.edit(&format!("Update a row of “{}”", schema.name), |edit| {
            for (column, value) in &cells {
                databases::write_cell(edit.workspace(), &db, row, column, value.clone())?;
            }
            Ok(json!({ "row": row }))
        })
    }

    fn query_database(&self, args: &Value) -> CmdResult<Value> {
        let db = required(args, "database")?;
        let ws = self.ws();
        let schema = schema_of(&ws, db)?;
        let mut wanted = Vec::new();
        if let Some(cells) = args.get("where").and_then(Value::as_object) {
            for (name, value) in cells {
                wanted.push((&column_named(&schema, name)?.id, value));
            }
        }
        let mut rows = ws.read_rows(db).map_err(text)?;
        rows.retain(|row| {
            wanted
                .iter()
                .all(|(column, value)| cell_equals(row.cells.get(*column), value))
        });
        if let Some(name) = optional(args, "sort_by") {
            let column = &column_named(&schema, name)?.id;
            let descending = args["descending"].as_bool().unwrap_or(false);
            // Empty cells last, whichever way round.
            rows.sort_by(|a, b| match (a.cells.get(column), b.cells.get(column)) {
                (None, None) => Ordering::Equal,
                (None, Some(_)) => Ordering::Greater,
                (Some(_), None) => Ordering::Less,
                (Some(a), Some(b)) if descending => compare_cells(b, a),
                (Some(a), Some(b)) => compare_cells(a, b),
            });
        }
        let total = rows.len();
        rows.truncate(limit(args, 100));
        let rows: Vec<Value> = rows
            .iter()
            .map(|row| {
                let cells: Map<String, Value> = schema
                    .columns
                    .iter()
                    .filter_map(|c| Some((c.name.clone(), cell_for_agent(c.kind, row.cells.get(&c.id)?))))
                    .collect();
                json!({ "id": row.id, "cells": cells })
            })
            .collect();
        Ok(json!({
            "database": db,
            "name": schema.name,
            "columns": columns_json(&schema),
            "total": total,
            "rows": rows,
        }))
    }
}

struct NewColumn {
    name: String,
    kind: ColumnType,
    options: Vec<String>,
    /// A relation's database.
    database: Option<String>,
    finished: Option<Vec<String>>,
}

impl NewColumn {
    /// What it sets besides its name and type.
    fn change(&self) -> ColumnChange {
        ColumnChange {
            options: Some(self.options.clone()).filter(|o| !o.is_empty()),
            database: self.database.clone(),
            finished: self.finished.clone(),
            ..ColumnChange::default()
        }
    }
}

/// The “columns” argument of create_database. A title column renames the
/// one every database has.
fn new_columns(value: Option<&Value>) -> CmdResult<Vec<NewColumn>> {
    let Some(value) = value.filter(|v| !v.is_null()) else {
        return Ok(Vec::new());
    };
    let wrong = "“columns” is a list of {\"name\": …, \"type\": …}.";
    let mut columns: Vec<NewColumn> = Vec::new();
    for column in value.as_array().ok_or(wrong)? {
        let name = databases::name_of(column["name"].as_str().ok_or(wrong)?, "column")?;
        let kind = match column["type"].as_str() {
            None => ColumnType::Text,
            Some(kind) => ColumnType::parse(kind).ok_or_else(|| {
                let kinds: Vec<&str> = ColumnType::ALL.iter().map(|k| k.as_str()).collect();
                format!("“{kind}” isn't a column type. The types: {}.", kinds.join(", "))
            })?,
        };
        if kind == ColumnType::Title && columns.iter().any(|c| c.kind == ColumnType::Title) {
            return Err("A database has one title column.".into());
        }
        let options = column["options"]
            .as_array()
            .map(|options| {
                options
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();
        let database = column["linked_database"].as_str().map(String::from);
        let finished = super::columns::finished(column)?;
        if kind == ColumnType::Relation && database.is_none() {
            return Err(format!(
                "Say which database “{name}” links to, with its id in “linked_database”."
            ));
        }
        columns.push(NewColumn {
            name,
            kind,
            options: databases::clean_options(options),
            database,
            finished,
        });
    }
    Ok(columns)
}
