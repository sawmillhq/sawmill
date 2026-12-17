//! What the database tools share: a database's schema, its columns named as
//! the user sees them, and cells checked against their column's type.

use std::cmp::Ordering;

use docsync::Workspace;
use docsync::database::{Column, ColumnType, Schema};
use serde_json::{Value, json};

use super::is_id;
use crate::commands::{CmdResult, text};

/// How the tools that set cells describe a row's cells.
pub(super) const CELLS: &str = "an object of column name → value. Text, select and url values \
    are strings, a number is a number, a checkbox true or false, a date \"YYYY-MM-DD\". A \
    multi-select is a list of strings, a relation a list of ids of rows of the database it \
    links to. A select value that isn't an option yet becomes one. Created and edited times \
    can't be set.";

pub(super) fn schema_of(ws: &Workspace, db: &str) -> CmdResult<Schema> {
    if !is_id(db) || !ws.database_exists(db) {
        return Err(format!(
            "No database has the id “{db}”. Find databases with list_databases."
        ));
    }
    ws.read_schema(db).map_err(text)
}

pub(super) fn columns_json(schema: &Schema) -> Value {
    schema
        .columns
        .iter()
        .map(|column| {
            let mut entry = json!({ "name": column.name, "type": column.kind.as_str() });
            if !column.options.is_empty() {
                entry["options"] = column.options.clone().into();
            }
            if let Some(database) = &column.database {
                entry["linked_database"] = database.clone().into();
            }
            if !column.finished.is_empty() {
                entry["finished"] = column.finished.clone().into();
            }
            entry
        })
        .collect()
}

/// The column the agent means: by name, ignoring case, or by id.
pub(super) fn column_named<'a>(schema: &'a Schema, name: &str) -> CmdResult<&'a Column> {
    column_in(&schema.columns, name).ok_or_else(|| {
        format!(
            "“{}” has no column “{name}”. {}",
            schema.name,
            column_list(&schema.columns)
        )
    })
}

/// The column of `columns` named `name`, ignoring case, or with that id.
pub(super) fn column_in<'a>(columns: &'a [Column], name: &str) -> Option<&'a Column> {
    let wanted = name.trim().to_lowercase();
    columns
        .iter()
        .find(|c| c.name.to_lowercase() == wanted)
        .or_else(|| columns.iter().find(|c| c.id == name))
}

/// "Its columns: “Name”, “Status”." to say which there are.
pub(super) fn column_list(columns: &[Column]) -> String {
    let names: Vec<String> = columns.iter().map(|c| format!("“{}”", c.name)).collect();
    format!("Its columns: {}.", names.join(", "))
}

/// A row's cells as given (column name → value) by column id, each checked
/// against its column's type. `None` empties the cell.
pub(super) fn cells_for(schema: &Schema, row: &Value) -> CmdResult<Vec<(String, Option<Value>)>> {
    let cells = row
        .as_object()
        .ok_or("A row's cells are an object of column name → value.")?;
    let mut out = Vec::new();
    for (name, value) in cells {
        let column = column_named(schema, name)?;
        if column.kind.is_computed() {
            return Err(format!("“{}” is kept by Sawmill and can't be set.", column.name));
        }
        let value = Some(value.clone())
            .filter(|v| !v.is_null() && v.as_str() != Some("") && v.as_array().is_none_or(|a| !a.is_empty()));
        if let Some(value) = value.as_ref().filter(|value| !column.kind.accepts(value)) {
            return Err(format!(
                "{value} doesn't fit “{}”, which takes {}.",
                column.name,
                expected(column.kind)
            ));
        }
        out.push((column.id.clone(), value));
    }
    Ok(out)
}

/// What a column of this type takes, to say when a value doesn't fit.
pub(super) fn expected(kind: ColumnType) -> &'static str {
    match kind {
        ColumnType::Text | ColumnType::Title => "text",
        ColumnType::Url => "a web address, as text",
        ColumnType::Select => "one choice, as text",
        ColumnType::Number => "a number (not in quotes)",
        ColumnType::Checkbox => "true or false (not in quotes)",
        ColumnType::Date => "a date as \"YYYY-MM-DD\"",
        ColumnType::MultiSelect => "a list of different choices, as text",
        ColumnType::Relation => "a list of ids of rows of the database it links to",
        ColumnType::CreatedTime | ColumnType::EditedTime => "nothing: Sawmill keeps it",
    }
}

/// A cell as an agent reads it: times as dates (UTC), the rest as stored.
pub(super) fn cell_for_agent(kind: ColumnType, value: &Value) -> Value {
    match (kind, value.as_i64()) {
        (ColumnType::CreatedTime | ColumnType::EditedTime, Some(ms)) => {
            super::inbox::utc(ms.div_euclid(1000)).into()
        }
        _ => value.clone(),
    }
}

/// Whether a cell is what a query asks for. Text ignores case, null (or
/// "") asks for an empty cell, and an unticked checkbox is often empty. A
/// list (tags, links) matches one of its items.
pub(super) fn cell_equals(cell: Option<&Value>, wanted: &Value) -> bool {
    match (cell, wanted) {
        (Some(Value::Array(items)), wanted) if !wanted.is_array() => {
            items.iter().any(|item| cell_equals(Some(item), wanted))
        }
        (None, Value::Null | Value::Bool(false)) => true,
        (None, Value::String(wanted)) => wanted.is_empty(),
        (Some(Value::String(cell)), Value::String(wanted)) => cell.to_lowercase() == wanted.to_lowercase(),
        (Some(cell), wanted) => match (cell.as_f64(), wanted.as_f64()) {
            (Some(cell), Some(wanted)) => cell == wanted,
            _ => cell == wanted,
        },
        (None, _) => false,
    }
}

/// The order of two cells: numbers by size, text ignoring case.
pub(super) fn compare_cells(a: &Value, b: &Value) -> Ordering {
    match (a, b) {
        (Value::Number(a), Value::Number(b)) => a
            .as_f64()
            .unwrap_or_default()
            .total_cmp(&b.as_f64().unwrap_or_default()),
        (Value::String(a), Value::String(b)) => a.to_lowercase().cmp(&b.to_lowercase()),
        (Value::Bool(a), Value::Bool(b)) => a.cmp(b),
        _ => a.to_string().cmp(&b.to_string()),
    }
}
