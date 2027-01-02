//! Databases for the window: list, read and edit them (the developer
//! panel's Databases section for now). The format is in
//! `docsync::database`; values are checked against their column's type here,
//! so the window can't write a cell the table view would misread.

use std::collections::BTreeMap;
use std::path::PathBuf;

use docsync::Workspace;
use docsync::database::{Column, ColumnChange, ColumnType, Schema, parse_backlink_id};
use docsync::workspace::Backlink;
use serde::Serialize;
use serde_json::{Map, Value};
use tauri::State;

use crate::commands::{AppState, CmdResult, blocking, text};
use crate::{devlog, trash};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseSummary {
    id: String,
    name: String,
    columns: usize,
    rows: usize,
}

#[derive(Debug, Serialize)]
pub struct ColumnInfo {
    pub(crate) id: String,
    pub(crate) name: String,
    #[serde(rename = "type")]
    pub(crate) kind: &'static str,
    /// Sort key for the column order, for moving a column between two others.
    pub(crate) position: Option<f64>,
    pub(crate) options: Vec<String>,
    /// The colours chosen for choices, by choice.
    pub(crate) colors: BTreeMap<String, String>,
    /// The database whose rows a relation column's cells are.
    pub(crate) database: Option<String>,
    /// A select column's choices that finish a row, in a project's own table.
    pub(crate) finished: Vec<String>,
    /// A relation column of another database (or this one), shown here
    /// with the rows that link to each row ([`docsync::workspace::Backlink`]).
    /// Its cells can be set; its name and type are changed over there.
    pub(crate) backlink: bool,
}

/// A database that relation columns link to: its rows' titles, for
/// showing the links and choosing them.
#[derive(Debug, Serialize)]
pub struct Related {
    name: String,
    rows: Vec<RelatedRow>,
}

#[derive(Debug, Serialize)]
pub struct RelatedRow {
    id: String,
    name: String,
}

#[derive(Debug, Serialize)]
pub struct RowInfo {
    id: String,
    /// Sort key for the row order (the order `rows` is in).
    position: Option<f64>,
    /// Sort keys in views ordered by hand (a board's cards), by view id.
    positions: BTreeMap<String, f64>,
    /// Keyed by column id. May hold cells of removed columns, and values of
    /// another type than their column's (after a type change).
    cells: Map<String, Value>,
}

#[derive(Debug, Serialize)]
pub struct Database {
    id: String,
    name: String,
    columns: Vec<ColumnInfo>,
    rows: Vec<RowInfo>,
    /// The databases its relation columns link to, by id.
    related: BTreeMap<String, Related>,
    /// The project whose own table this is, if any: only such a table's
    /// select columns have finished choices.
    project: Option<String>,
    /// Where it is on disk, for the developer panel.
    path: String,
}

pub(crate) fn columns_info(columns: &[docsync::database::Column]) -> Vec<ColumnInfo> {
    columns
        .iter()
        .map(|c| ColumnInfo {
            id: c.id.clone(),
            name: c.name.clone(),
            kind: c.kind.as_str(),
            position: c.position,
            options: c.options.clone(),
            colors: c.colors.clone(),
            database: c.database.clone(),
            finished: c.finished.clone(),
            backlink: false,
        })
        .collect()
}

/// The columns that show the relations linking to `db`, after its own.
pub(crate) fn backlink_columns(backlinks: &[Backlink]) -> Vec<ColumnInfo> {
    backlinks
        .iter()
        .map(|b| ColumnInfo {
            id: b.id.clone(),
            name: b.name.clone(),
            kind: ColumnType::Relation.as_str(),
            position: None,
            options: Vec::new(),
            colors: BTreeMap::new(),
            database: Some(b.database.clone()),
            finished: Vec::new(),
            backlink: true,
        })
        .collect()
}

/// A row's cells in the backlink columns: the rows that link to it.
pub(crate) fn backlink_cells(backlinks: &[Backlink], row: &str, cells: &mut Map<String, Value>) {
    for backlink in backlinks {
        if let Some(from) = backlink.rows.get(row) {
            cells.insert(backlink.id.clone(), from.clone().into());
        }
    }
}

/// The databases `columns` link to, with their rows' titles. A database
/// that's gone is left out, and its links aren't shown.
pub(crate) fn related(ws: &Workspace, columns: &[ColumnInfo]) -> BTreeMap<String, Related> {
    let mut related = BTreeMap::new();
    for db in columns.iter().filter(|c| c.kind == ColumnType::Relation.as_str()) {
        let Some(id) = db.database.as_ref().filter(|id| !related.contains_key(*id)) else {
            continue;
        };
        let (Ok(schema), Ok(rows)) = (ws.read_schema(id), ws.read_rows(id)) else {
            continue;
        };
        let title = schema.title_column().map(|c| c.id.clone()).unwrap_or_default();
        let rows = rows
            .into_iter()
            .map(|row| RelatedRow {
                name: row
                    .cells
                    .get(&title)
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string(),
                id: row.id,
            })
            .collect();
        related.insert(
            id.clone(),
            Related {
                name: schema.name,
                rows,
            },
        );
    }
    related
}

fn list(ws: &Workspace) -> CmdResult<Vec<DatabaseSummary>> {
    let mut all = Vec::new();
    // One pass over the pages, rather than one per database.
    let mut rows: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for page in ws.list_pages().map_err(text)? {
        if let Some(db) = ws.find_row(&page) {
            *rows.entry(db).or_default() += 1;
        }
    }
    for id in ws.list_databases().map_err(text)? {
        // A schema that doesn't parse still lists, so it can be opened and deleted.
        let schema = ws
            .read_schema(&id)
            .unwrap_or_else(|_| Schema::from_json(&id, &Value::Null));
        all.push(DatabaseSummary {
            columns: schema.columns.len(),
            rows: rows.get(&id).copied().unwrap_or_default(),
            name: schema.name,
            id,
        });
    }
    all.sort_by(|a, b| (a.name.to_lowercase(), &a.id).cmp(&(b.name.to_lowercase(), &b.id)));
    Ok(all)
}

fn read(ws: &Workspace, id: &str) -> CmdResult<Database> {
    if !ws.database_exists(id) {
        return Err("This database no longer exists.".into());
    }
    let schema = ws.read_schema(id).map_err(text)?;
    let rows = ws.read_rows(id).map_err(text)?;
    let backlinks = ws.backlinks(id).map_err(text)?;
    let mut columns = columns_info(&schema.columns);
    columns.extend(backlink_columns(&backlinks));
    Ok(Database {
        id: id.to_string(),
        name: schema.name.clone(),
        related: related(ws, &columns),
        project: schema.project.clone(),
        columns,
        rows: rows
            .into_iter()
            .map(|mut r| {
                backlink_cells(&backlinks, &r.id, &mut r.cells);
                RowInfo {
                    id: r.id,
                    position: r.position,
                    positions: r.view_positions,
                    cells: r.cells,
                }
            })
            .collect(),
        path: ws
            .root()
            .join(docsync::layout::DATABASES_DIR)
            .join(id)
            .display()
            .to_string(),
    })
}

pub(crate) fn name_of(name: &str, what: &str) -> CmdResult<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(format!("A {what} needs a name."));
    }
    Ok(name.to_string())
}

/// A type a column can be given. Not "title": a database has one title
/// column, from when it's made.
pub(crate) fn column_type(name: &str) -> CmdResult<ColumnType> {
    ColumnType::parse(name)
        .filter(|t| *t != ColumnType::Title)
        .ok_or_else(|| format!("“{name}” isn't a column type."))
}

/// Refuse what the title column can't do, before docsync would.
pub(crate) fn check_title_change(
    ws: &Workspace,
    db: &str,
    column: &str,
    change: Option<&ColumnChange>,
) -> CmdResult<()> {
    let schema = ws.read_schema(db).map_err(text)?;
    if schema.title_column().is_some_and(|c| c.id == column) {
        match change {
            None => {
                return Err(format!(
                    "“{}” can't be deleted: every row has a name.",
                    schema.title_column().unwrap().name
                ));
            }
            Some(change) if change.kind.is_some_and(|k| k != ColumnType::Title) => {
                return Err("The name column's type can't be changed.".into());
            }
            _ => {}
        }
    }
    Ok(())
}

/// Refuse a relation to a database that isn't there.
pub(crate) fn check_linked_database(ws: &Workspace, change: &ColumnChange) -> CmdResult<()> {
    match &change.database {
        Some(db) if !ws.database_exists(db) => Err("That database no longer exists.".into()),
        _ => Ok(()),
    }
}

/// Refuse finished choices `column`, as a change leaves it, can't have:
/// only a select column's choices can be finished ones.
pub(crate) fn check_finished(column: &Column) -> CmdResult<()> {
    if !column.finished.is_empty() && column.kind != ColumnType::Select {
        return Err("Only a select column's choices can be finished ones.".into());
    }
    if let Some(missing) = column.finished.iter().find(|f| !column.options.contains(f)) {
        return Err(format!(
            "“{missing}” isn't one of “{}”'s choices: {}.",
            column.name,
            column.options.join(", ")
        ));
    }
    Ok(())
}

/// Refuse finished choices from the window where an agent's tools would:
/// only a project's own table has them. Unlike those tools, the window
/// never makes a table a project's.
fn check_window_finished(ws: &Workspace, db: &str, column: &str, change: &ColumnChange) -> CmdResult<()> {
    if change.finished.as_ref().is_none_or(Vec::is_empty) {
        return Ok(());
    }
    let schema = ws.read_schema(db).map_err(text)?;
    if schema.project.is_none() {
        return Err("Only a project's own tables have finished choices.".into());
    }
    let mut changed = schema
        .columns
        .into_iter()
        .find(|c| c.id == column)
        .ok_or("This column no longer exists.")?;
    change.apply(&mut changed);
    check_finished(&changed)
}

/// Trimmed, without empty or repeated choices, in the order given.
pub(crate) fn clean_options(options: Vec<String>) -> Vec<String> {
    let mut clean: Vec<String> = Vec::new();
    for option in options {
        let option = option.trim();
        if !option.is_empty() && !clean.iter().any(|o| o == option) {
            clean.push(option.to_string());
        }
    }
    clean
}

/// A new database, with its title column, called "Name".
pub(crate) fn create(ws: &Workspace, name: &str) -> CmdResult<String> {
    let name = name_of(name, "database")?;
    let id = docsync::workspace::new_id();
    ws.create_database_with_id(&id, &name, &[]).map_err(text)?;
    Ok(id)
}

/// Whether a value empties a cell: none, null, "" or an empty list.
fn is_empty_value(value: &Value) -> bool {
    value.is_null() || value.as_str() == Some("") || value.as_array().is_some_and(Vec::is_empty)
}

/// Set a cell, or empty it with `None` (or an empty string or list). A
/// select or multi-select value that isn't a choice yet becomes one. A
/// relation's cell holds rows of the database it links to; one of a column
/// that shows the links back ([`backlink_columns`]) sets which rows link to
/// this one. Created and edited times can't be set.
pub(crate) fn write_cell(
    ws: &Workspace,
    db: &str,
    row: &str,
    column: &str,
    value: Option<Value>,
) -> CmdResult<()> {
    if !ws.row_exists(db, row) {
        return Err("This row no longer exists.".into());
    }
    let schema = ws.read_schema(db).map_err(text)?;
    let value = value.filter(|v| !is_empty_value(v));
    let Some(col) = schema.column(column) else {
        return write_backlinks(ws, db, row, column, value);
    };
    if col.kind.is_computed() {
        return Err(format!("“{}” is kept by Sawmill and can't be changed.", col.name));
    }
    let Some(value) = value else {
        return ws.clear_cell(db, row, column).map_err(text);
    };
    if !col.kind.accepts(&value) {
        return Err(format!("“{value}” isn't a valid {} value.", col.kind.as_str()));
    }
    match col.kind {
        ColumnType::Select | ColumnType::MultiSelect => {
            let given = value.as_array().cloned().unwrap_or_else(|| vec![value.clone()]);
            let mut options = col.options.clone();
            for choice in given.iter().filter_map(Value::as_str) {
                if !options.iter().any(|o| o == choice) {
                    options.push(choice.to_string());
                }
            }
            if options != col.options {
                let change = ColumnChange {
                    options: Some(options),
                    ..Default::default()
                };
                ws.update_column(db, column, &change).map_err(text)?;
            }
        }
        ColumnType::Relation => {
            let target = col
                .database
                .as_deref()
                .ok_or_else(|| format!("“{}” doesn't link to a database yet.", col.name))?;
            check_rows_of(ws, target, &value)?;
        }
        _ => {}
    }
    ws.set_cell(db, row, column, value).map_err(text)
}

/// Set the rows that link to `row` through the relation `column` is the
/// backlink of.
fn write_backlinks(ws: &Workspace, db: &str, row: &str, column: &str, value: Option<Value>) -> CmdResult<()> {
    let (source, _) = parse_backlink_id(column).ok_or("This column no longer exists.")?;
    let value = value.unwrap_or_else(|| Value::Array(Vec::new()));
    if !value.as_array().is_some_and(|rows| rows.is_empty()) && !ColumnType::Relation.accepts(&value) {
        return Err(format!("“{value}” isn't a list of rows."));
    }
    check_rows_of(ws, source, &value)?;
    let from: Vec<String> = value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|id| id.as_str().map(String::from))
        .collect();
    ws.set_backlinks(db, row, column, &from)
        .map_err(|_| "This column no longer exists.".to_string())
}

/// Refuse a list with a row that isn't one of `db`'s.
fn check_rows_of(ws: &Workspace, db: &str, rows: &Value) -> CmdResult<()> {
    for id in rows.as_array().into_iter().flatten() {
        let id = id.as_str().unwrap_or_default();
        if !ws.row_exists(db, id) {
            return Err(format!("“{id}” isn't a row of the database this links to."));
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn list_databases(
    state: State<'_, AppState>,
    workspace: PathBuf,
) -> CmdResult<Vec<DatabaseSummary>> {
    let (engine, _) = state.engine(&workspace)?;
    blocking("list_databases", move || list(&Workspace::new(engine.root()))).await
}

#[tauri::command]
pub async fn read_database(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
) -> CmdResult<Database> {
    let (engine, _) = state.engine(&workspace)?;
    blocking("read_database", move || read(&Workspace::new(engine.root()), &id)).await
}

#[tauri::command]
pub async fn create_database(
    state: State<'_, AppState>,
    workspace: PathBuf,
    name: String,
) -> CmdResult<String> {
    state
        .change(&workspace, "create_database", move |engine| {
            let id = create(&Workspace::new(engine.root()), &name)?;
            devlog::info("app", format!("Created database {id}"));
            Ok(id)
        })
        .await
}

#[tauri::command]
pub async fn rename_database(
    state: State<'_, AppState>,
    workspace: PathBuf,
    id: String,
    name: String,
) -> CmdResult<()> {
    let name = name_of(&name, "database")?;
    state
        .change(&workspace, "rename_database", move |engine| {
            Workspace::new(engine.root())
                .rename_database(&id, &name)
                .map_err(text)?;
            devlog::debug("app", format!("Renamed database {id}"));
            Ok(())
        })
        .await
}

#[tauri::command]
pub async fn delete_database(state: State<'_, AppState>, workspace: PathBuf, id: String) -> CmdResult<()> {
    state
        .change(&workspace, "delete_database", move |engine| {
            trash::move_to_trash(engine, "Move a database to the Trash", |ws| {
                crate::tree::delete_database(ws, &id).map_err(text)
            })?;
            devlog::info("app", format!("Moved database {id} to the Trash"));
            Ok(())
        })
        .await
}

#[tauri::command]
pub async fn add_column(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    name: String,
    kind: String,
) -> CmdResult<String> {
    let name = name_of(&name, "column")?;
    let kind = column_type(&kind)?;
    state
        .change(&workspace, "add_column", move |engine| {
            let id = Workspace::new(engine.root())
                .add_column(&db, &name, kind)
                .map_err(text)?;
            devlog::debug(
                "app",
                format!("Database {db}: added {} column {id}", kind.as_str()),
            );
            Ok(id)
        })
        .await
}

/// Change a column; arguments left out (null) stay as they are.
// A command takes its arguments one by one, as the window sends them.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn update_column(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    column: String,
    name: Option<String>,
    kind: Option<String>,
    position: Option<f64>,
    options: Option<Vec<String>>,
    database: Option<String>,
    finished: Option<Vec<String>>,
) -> CmdResult<()> {
    let change = ColumnChange {
        name: name.map(|n| name_of(&n, "column")).transpose()?,
        kind: kind.map(|k| column_type(&k)).transpose()?,
        position: position.filter(|p| p.is_finite()),
        options: options.map(clean_options),
        database,
        finished: finished.map(clean_options),
    };
    state
        .change(&workspace, "update_column", move |engine| {
            let ws = Workspace::new(engine.root());
            check_title_change(&ws, &db, &column, Some(&change))?;
            check_linked_database(&ws, &change)?;
            check_window_finished(&ws, &db, &column, &change)?;
            ws.update_column(&db, &column, &change).map_err(text)?;
            devlog::debug("app", format!("Database {db}: changed column {column}"));
            Ok(())
        })
        .await
}

#[tauri::command]
pub async fn delete_column(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    column: String,
) -> CmdResult<()> {
    state
        .change(&workspace, "delete_column", move |engine| {
            let ws = Workspace::new(engine.root());
            check_title_change(&ws, &db, &column, None)?;
            ws.remove_column(&db, &column).map_err(text)?;
            devlog::info("app", format!("Database {db}: removed column {column}"));
            Ok(())
        })
        .await
}

/// Rename a choice of a select or multi-select column everywhere, or
/// remove it from the column and every row with `to` left out.
pub(crate) fn change_choice(
    ws: &Workspace,
    db: &str,
    column: &str,
    option: &str,
    to: Option<&str>,
) -> CmdResult<()> {
    let to = to.map(|t| name_of(t, "choice")).transpose()?;
    ws.change_option(db, column, option, to.as_deref()).map_err(text)
}

#[tauri::command]
pub async fn change_option(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    column: String,
    option: String,
    to: Option<String>,
) -> CmdResult<()> {
    state
        .change(&workspace, "change_option", move |engine| {
            change_choice(
                &Workspace::new(engine.root()),
                &db,
                &column,
                &option,
                to.as_deref(),
            )?;
            let did = if to.is_some() { "renamed" } else { "removed" };
            devlog::debug("app", format!("Database {db}: {did} a choice of column {column}"));
            Ok(())
        })
        .await
}

/// Give a choice a colour, or the one its place gives it with `None`.
#[tauri::command]
pub async fn set_option_color(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    column: String,
    option: String,
    color: Option<String>,
) -> CmdResult<()> {
    state
        .change(&workspace, "set_option_color", move |engine| {
            Workspace::new(engine.root())
                .set_option_color(&db, &column, &option, color.as_deref())
                .map_err(text)?;
            devlog::debug(
                "app",
                format!("Database {db}: coloured a choice of column {column}"),
            );
            Ok(())
        })
        .await
}

#[tauri::command]
pub async fn add_row(state: State<'_, AppState>, workspace: PathBuf, db: String) -> CmdResult<String> {
    state
        .change(&workspace, "add_row", move |engine| {
            let ws = Workspace::new(engine.root());
            if !ws.database_exists(&db) {
                return Err("This database no longer exists.".into());
            }
            let id = ws.add_row(&db, Map::new()).map_err(text)?;
            devlog::debug("app", format!("Database {db}: added row {id}"));
            Ok(id)
        })
        .await
}

#[tauri::command]
pub async fn set_cell(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    row: String,
    column: String,
    value: Option<Value>,
) -> CmdResult<()> {
    state
        .change(&workspace, "set_cell", move |engine| {
            write_cell(&Workspace::new(engine.root()), &db, &row, &column, value)?;
            devlog::debug("app", format!("Database {db}: set row {row}, column {column}"));
            Ok(())
        })
        .await
}

/// Put rows at positions in a view ordered by hand: a card dropped between
/// two others on a board. Usually one row; several when the cards around
/// it left no room between their positions.
pub(crate) fn write_row_positions(
    ws: &Workspace,
    db: &str,
    view: &str,
    positions: &BTreeMap<String, f64>,
) -> CmdResult<()> {
    if view.is_empty() {
        return Err("A row is ordered within a view.".into());
    }
    for (row, position) in positions {
        if !position.is_finite() {
            return Err("A position is a number.".into());
        }
        if !ws.row_exists(db, row) {
            return Err("This row no longer exists.".into());
        }
        ws.set_row_view_position(db, row, view, *position).map_err(text)?;
    }
    Ok(())
}

#[tauri::command]
pub async fn set_row_positions(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    view: String,
    positions: BTreeMap<String, f64>,
) -> CmdResult<()> {
    state
        .change(&workspace, "set_row_positions", move |engine| {
            write_row_positions(&Workspace::new(engine.root()), &db, &view, &positions)?;
            devlog::debug(
                "app",
                format!("Database {db}: moved {} row(s) in view {view}", positions.len()),
            );
            Ok(())
        })
        .await
}

#[tauri::command]
pub async fn delete_row(
    state: State<'_, AppState>,
    workspace: PathBuf,
    db: String,
    row: String,
) -> CmdResult<()> {
    state
        .change(&workspace, "delete_row", move |engine| {
            trash::move_to_trash(engine, "Move a row to the Trash", |ws| {
                crate::tree::delete_row(ws, &db, &row).map(drop).map_err(text)
            })?;
            devlog::debug("app", format!("Database {db}: moved row {row} to the Trash"));
            Ok(())
        })
        .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn workspace() -> (tempfile::TempDir, Workspace) {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        (dir, ws)
    }

    #[test]
    fn the_window_sets_finished_choices_only_in_a_projects_table() {
        let (_dir, ws) = workspace();
        let id = create(&ws, "Drafts").unwrap();
        let status = ws.add_column(&id, "Status", ColumnType::Select).unwrap();
        let finish = |choices: &[&str]| ColumnChange {
            options: Some(vec!["Draft".into(), "Sent".into()]),
            finished: Some(choices.iter().map(|c| c.to_string()).collect()),
            ..Default::default()
        };
        let set = |change: &ColumnChange| {
            check_window_finished(&ws, &id, &status, change)?;
            ws.update_column(&id, &status, change).map_err(text)
        };
        assert!(set(&finish(&["Sent"])).is_err(), "not a project's table");
        assert!(set(&finish(&[])).is_ok(), "none is always fine");

        ws.set_database_project(&id, Some("project1")).unwrap();
        assert!(set(&finish(&["Gone"])).is_err(), "not one of its choices");
        set(&finish(&["Sent"])).unwrap();
        let db = read(&ws, &id).unwrap();
        assert_eq!(db.project.as_deref(), Some("project1"));
        let column = db.columns.iter().find(|c| c.id == status).unwrap();
        assert_eq!(column.finished, vec!["Sent".to_string()]);

        let name = db.columns[0].id.clone();
        let titled = ColumnChange {
            finished: Some(vec!["Sent".into()]),
            ..Default::default()
        };
        assert!(
            check_window_finished(&ws, &id, &name, &titled).is_err(),
            "not a select column"
        );
    }

    #[test]
    fn a_new_database_has_a_name_column_that_stays_and_no_rows() {
        let (_dir, ws) = workspace();
        let id = create(&ws, "  Tasks ").unwrap();
        let db = read(&ws, &id).unwrap();
        assert_eq!(db.name, "Tasks");
        assert_eq!(db.columns.len(), 1);
        assert_eq!(
            (db.columns[0].name.as_str(), db.columns[0].kind),
            ("Name", "title")
        );
        assert!(db.rows.is_empty());
        let title = &db.columns[0].id;
        assert!(check_title_change(&ws, &id, title, None).is_err());
        let retype = ColumnChange {
            kind: Some(ColumnType::Text),
            ..Default::default()
        };
        assert!(check_title_change(&ws, &id, title, Some(&retype)).is_err());
        let rename = ColumnChange {
            name: Some("Task".into()),
            position: Some(3.0),
            ..Default::default()
        };
        assert!(check_title_change(&ws, &id, title, Some(&rename)).is_ok());
        assert!(column_type("title").is_err());
        assert!(create(&ws, " ").is_err());
        assert_eq!(list(&ws).unwrap()[0].columns, 1);
    }

    #[test]
    fn cells_are_checked_against_their_column_and_emptied_with_null() {
        let (_dir, ws) = workspace();
        let db = create(&ws, "T").unwrap();
        let count = ws.add_column(&db, "Count", ColumnType::Number).unwrap();
        let row = ws.add_row(&db, Map::new()).unwrap();
        assert!(write_cell(&ws, &db, &row, &count, Some(json!("three"))).is_err());
        write_cell(&ws, &db, &row, &count, Some(json!(3))).unwrap();
        assert_eq!(ws.read_row(&db, &row).unwrap().cells[&count], 3);
        write_cell(&ws, &db, &row, &count, None).unwrap();
        assert!(ws.read_row(&db, &row).unwrap().cells.is_empty());
        assert!(write_cell(&ws, &db, &row, "nope", Some(json!(1))).is_err());
        assert!(write_cell(&ws, &db, "gone", &count, Some(json!(1))).is_err());
    }

    #[test]
    fn rows_are_moved_within_one_view() {
        let (_dir, ws) = workspace();
        let db = create(&ws, "T").unwrap();
        let first = ws.add_row(&db, Map::new()).unwrap();
        let second = ws.add_row(&db, Map::new()).unwrap();
        let moved = BTreeMap::from([(second.clone(), 1.5)]);
        write_row_positions(&ws, &db, "board", &moved).unwrap();
        let rows = read(&ws, &db).unwrap().rows;
        let second_row = rows.iter().find(|r| r.id == second).unwrap();
        assert_eq!(second_row.positions, BTreeMap::from([("board".to_string(), 1.5)]));
        assert!(second_row.position.is_some());
        assert!(rows.iter().find(|r| r.id == first).unwrap().positions.is_empty());
        let gone = BTreeMap::from([("gone".to_string(), 1.0)]);
        assert!(write_row_positions(&ws, &db, "board", &gone).is_err());
        let odd = BTreeMap::from([(first, f64::INFINITY)]);
        assert!(write_row_positions(&ws, &db, "board", &odd).is_err());
        assert!(write_row_positions(&ws, &db, "", &moved).is_err());
    }

    #[test]
    fn a_new_select_value_becomes_a_choice() {
        let (_dir, ws) = workspace();
        let db = create(&ws, "T").unwrap();
        let status = ws.add_column(&db, "Status", ColumnType::Select).unwrap();
        let row = ws.add_row(&db, Map::new()).unwrap();
        write_cell(&ws, &db, &row, &status, Some(json!("Doing"))).unwrap();
        write_cell(&ws, &db, &row, &status, Some(json!("Doing"))).unwrap();
        assert_eq!(
            ws.read_schema(&db).unwrap().column(&status).unwrap().options,
            ["Doing"]
        );
    }

    #[test]
    fn tags_become_choices_and_times_cant_be_set() {
        let (_dir, ws) = workspace();
        let db = create(&ws, "T").unwrap();
        let tags = ws.add_column(&db, "Tags", ColumnType::MultiSelect).unwrap();
        let made = ws.add_column(&db, "Made", ColumnType::CreatedTime).unwrap();
        let row = ws.add_row(&db, Map::new()).unwrap();
        write_cell(&ws, &db, &row, &tags, Some(json!(["a", "b"]))).unwrap();
        assert_eq!(
            ws.read_schema(&db).unwrap().column(&tags).unwrap().options,
            ["a", "b"]
        );
        assert!(write_cell(&ws, &db, &row, &tags, Some(json!(["a", "a"]))).is_err());
        write_cell(&ws, &db, &row, &tags, Some(json!([]))).unwrap();
        let cells = read(&ws, &db).unwrap().rows.remove(0).cells;
        assert!(!cells.contains_key(&tags));
        assert!(cells[&made].is_i64());
        assert!(write_cell(&ws, &db, &row, &made, Some(json!(1))).is_err());
    }

    #[test]
    fn a_relation_is_shown_and_set_from_the_database_it_links_to() {
        let (_dir, ws) = workspace();
        let projects = create(&ws, "Projects").unwrap();
        let tasks = create(&ws, "Tasks").unwrap();
        let project = ws.add_column(&tasks, "Project", ColumnType::Relation).unwrap();
        let task = ws.add_row(&tasks, Map::new()).unwrap();
        let site = ws.add_row(&projects, Map::new()).unwrap();
        ws.set_title(&site, "Site").unwrap();
        // Not linked to a database yet, then linked.
        assert!(write_cell(&ws, &tasks, &task, &project, Some(json!([site]))).is_err());
        let gone = ColumnChange {
            database: Some("gone".into()),
            ..Default::default()
        };
        assert!(check_linked_database(&ws, &gone).is_err());
        let linked = ColumnChange {
            database: Some(projects.clone()),
            ..Default::default()
        };
        ws.update_column(&tasks, &project, &linked).unwrap();
        assert!(write_cell(&ws, &tasks, &task, &project, Some(json!([task]))).is_err());
        write_cell(&ws, &tasks, &task, &project, Some(json!([site]))).unwrap();

        let shown = read(&ws, &tasks).unwrap();
        assert_eq!(shown.related[&projects].rows[0].name, "Site");
        // From the other side: a column of its own, which can be emptied.
        let other = read(&ws, &projects).unwrap();
        let backlink = other.columns.last().unwrap();
        assert!(backlink.backlink);
        assert_eq!(
            (backlink.name.as_str(), backlink.database.as_deref()),
            ("Tasks", Some(tasks.as_str()))
        );
        assert_eq!(other.rows[0].cells[&backlink.id], json!([task]));
        write_cell(&ws, &projects, &site, &backlink.id, None).unwrap();
        assert!(ws.read_row(&tasks, &task).unwrap().cells.get(&project).is_none());
    }

    #[test]
    fn a_choice_is_renamed_or_removed_in_every_row() {
        let (_dir, ws) = workspace();
        let db = create(&ws, "Tasks").unwrap();
        let tags = ws.add_column(&db, "Tags", ColumnType::MultiSelect).unwrap();
        let change = ColumnChange {
            options: Some(vec!["web".into(), "urgent".into(), "site".into()]),
            ..Default::default()
        };
        ws.update_column(&db, &tags, &change).unwrap();
        let a = ws.add_row(&db, Map::new()).unwrap();
        let b = ws.add_row(&db, Map::new()).unwrap();
        ws.set_cell(&db, &a, &tags, json!(["web", "urgent"])).unwrap();
        ws.set_cell(&db, &b, &tags, json!(["web", "site"])).unwrap();

        // Renamed to one it has already: the two become one.
        assert!(change_choice(&ws, &db, &tags, "web", Some(" ")).is_err());
        change_choice(&ws, &db, &tags, "web", Some(" site ")).unwrap();
        assert_eq!(
            ws.read_schema(&db).unwrap().column(&tags).unwrap().options,
            ["site", "urgent"]
        );
        assert_eq!(
            ws.read_row(&db, &a).unwrap().cells[&tags],
            json!(["site", "urgent"])
        );
        assert_eq!(ws.read_row(&db, &b).unwrap().cells[&tags], json!(["site"]));

        ws.set_option_color(&db, &tags, "site", Some("purple")).unwrap();
        assert!(ws.set_option_color(&db, &tags, "site", Some("teal")).is_err());
        change_choice(&ws, &db, &tags, "site", Some("web")).unwrap();
        let column = read(&ws, &db).unwrap().columns.remove(1);
        assert_eq!(
            column.colors,
            BTreeMap::from([("web".to_string(), "purple".to_string())])
        );
        change_choice(&ws, &db, &tags, "web", None).unwrap();
        assert!(read(&ws, &db).unwrap().columns[1].colors.is_empty());
        assert_eq!(
            ws.read_schema(&db).unwrap().column(&tags).unwrap().options,
            ["urgent"]
        );
        assert_eq!(ws.read_row(&db, &a).unwrap().cells[&tags], json!(["urgent"]));
        assert!(!ws.read_row(&db, &b).unwrap().cells.contains_key(&tags));
    }

    #[test]
    fn options_are_trimmed_and_deduplicated() {
        let given = vec![" A".into(), "".into(), "B".into(), "A ".into()];
        assert_eq!(clean_options(given), ["A", "B"]);
    }
}
