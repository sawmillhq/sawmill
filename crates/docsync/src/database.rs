//! Databases: typed columns, and rows that are pages, read from the files
//! described in [`crate::layout`].
//!
//! ```text
//! databases/<db>/schema.json
//!   {"id", "name", "columns": {"<col>": {"name", "type", "position",
//!                                        "options"?, "colors"?, "database"?}},
//!    "agent"?: "<agent-id>"}
//! pages/<row>/meta.json
//!   {"id", "name", "properties": {"<col>": value},
//!    "row": {"database": "<db>", "position"?, "positions"?: {"<view>": n},
//!            "created"?: ms, "edited"?: ms}, ...}
//! pages/<row>/page.md
//!   the row's text
//! ```
//!
//! Every row is a page, as in Notion: a page like any other, with its text,
//! attachments and display options, whose `row` field names its database.
//! Its properties are its cells, keyed by column id, and their types are the
//! database's columns. Rows don't show in the page tree.
//!
//! Every database has one title column (type `"title"`, called "Name" when
//! it's made, as in Notion), whose cell is the row page's `name`, like any
//! page's, not a property: [`Schema::title_column`]. It can be renamed and
//! moved, but not deleted or retyped, and no other column becomes one.
//! Databases from before it had their first text column promoted
//! ([`crate::Workspace::give_databases_titles`]).
//!
//! A row is its own entity for sync, but a database and its rows are
//! restored together: a database deleted on one device while one of its rows
//! is edited or added on another comes back with all its rows
//! ([`crate::merge`]).
//!
//! A database with an `agent` field is that agent's own table, such as the
//! email agent's drafts ([`crate::agent`]): an ordinary database in every
//! other way.
//!
//! Columns are an object keyed by column id, not a list, so two devices that
//! add, rename or retype different columns change different fields and merge
//! cleanly ([`crate::json_merge`]). The order is each column's `position`, so
//! moving a column changes one number. Cells are keyed by column id too, so
//! renaming a column never touches the rows.
//!
//! Rows have an order of their own, `position` (the time the row was added),
//! and one per view that orders them by hand, such as a board whose cards
//! were dragged: `positions`, keyed by view id ([`crate::database_page`]).
//! A row without a position in a view sits where its own `position` puts
//! it, so dropping a card between two others writes one number in one file.
//!
//! A relation column links to rows of another database (its `database`;
//! it may be its own): its cells are lists of row ids. Only that side is
//! stored. The other database shows the links back as a column of its own,
//! worked out when it's read ([`backlink_id`]), and setting one of those
//! cells changes the rows that link (`Workspace::set_backlinks`). A link to
//! a row that's gone stays in the file, so it's back if the row is
//! restored, and isn't shown.
//!
//! A row's created and last edited times are in its `row` field, in
//! milliseconds: `created` when it's added, `edited` whenever its page
//! changes through [`crate::Workspace`]. Columns of those types show them
//! and can't be set. A row from before `created` was written takes its
//! position, which was the time it was added.
//!
//! When two devices change the same field of a row, the newest change wins,
//! as for any JSON ([`crate::json_merge`]), but for these ([`merge_rule`]):
//! a multi-select or relation cell (a list) merges as a set, so a tag or a
//! link added on one device and another on the other are both kept, and
//! the later edited time is kept without counting as a conflict.
//!
//! Reading is lenient, since files can be edited by hand or by an agent: an
//! unknown type reads as text, a missing position sorts last, and the first
//! format (`"columns": ["name", ...]`, text columns whose id is their name)
//! still reads. Writing a column change moves such a schema to the current
//! format.

use std::collections::BTreeMap;

use serde_json::{Map, Value, json};

pub use crate::json_merge::Rule;

/// What a column holds, and how its cells are stored in JSON.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ColumnType {
    /// A string.
    Text,
    /// A JSON number.
    Number,
    /// `true` or `false`.
    Checkbox,
    /// One of the column's `options`, as a string.
    Select,
    /// `"YYYY-MM-DD"`.
    Date,
    /// A string, shown as a link.
    Url,
    /// The row's title: the `title` of its page, not a property. One per
    /// database; see [`Schema::title_column`].
    Title,
    /// Some of the column's `options` (tags), as a list of strings.
    MultiSelect,
    /// Rows of the column's `database`, as a list of row ids.
    Relation,
    /// When the row was added (`row.created`), in milliseconds. Read only.
    CreatedTime,
    /// When the row last changed (`row.edited`), in milliseconds. Read only.
    EditedTime,
}

impl ColumnType {
    pub const ALL: [ColumnType; 11] = [
        ColumnType::Text,
        ColumnType::Number,
        ColumnType::Checkbox,
        ColumnType::Select,
        ColumnType::MultiSelect,
        ColumnType::Date,
        ColumnType::Url,
        ColumnType::Relation,
        ColumnType::CreatedTime,
        ColumnType::EditedTime,
        ColumnType::Title,
    ];

    pub fn as_str(self) -> &'static str {
        match self {
            ColumnType::Text => "text",
            ColumnType::Number => "number",
            ColumnType::Checkbox => "checkbox",
            ColumnType::Select => "select",
            ColumnType::Date => "date",
            ColumnType::Url => "url",
            ColumnType::Title => "title",
            ColumnType::MultiSelect => "multi_select",
            ColumnType::Relation => "relation",
            ColumnType::CreatedTime => "created_time",
            ColumnType::EditedTime => "edited_time",
        }
    }

    /// Whether its cells come from the row itself and can't be set.
    pub fn is_computed(self) -> bool {
        matches!(self, ColumnType::CreatedTime | ColumnType::EditedTime)
    }

    pub fn parse(name: &str) -> Option<ColumnType> {
        ColumnType::ALL.into_iter().find(|t| t.as_str() == name)
    }

    /// Whether `value` is a valid cell of this type. An empty cell has no
    /// value at all (the key is left out), never `null` or `""`.
    pub fn accepts(self, value: &Value) -> bool {
        match self {
            ColumnType::Text | ColumnType::Url | ColumnType::Select | ColumnType::Title => {
                value.as_str().is_some_and(|s| !s.is_empty())
            }
            ColumnType::Number => value.as_f64().is_some_and(f64::is_finite),
            ColumnType::Checkbox => value.is_boolean(),
            ColumnType::Date => value.as_str().is_some_and(is_date),
            ColumnType::MultiSelect | ColumnType::Relation => is_set(value),
            ColumnType::CreatedTime | ColumnType::EditedTime => false,
        }
    }
}

/// The colours a select or multi-select choice can be given: the brand's
/// page colours, as in Notion.
pub const OPTION_COLORS: [&str; 10] = [
    "default", "gray", "brown", "orange", "yellow", "green", "blue", "purple", "pink", "red",
];

/// A non-empty list of different, non-empty strings.
fn is_set(value: &Value) -> bool {
    let Some(items) = value.as_array().filter(|items| !items.is_empty()) else {
        return false;
    };
    items
        .iter()
        .enumerate()
        .all(|(i, item)| item.as_str().is_some_and(|s| !s.is_empty()) && !items[..i].contains(item))
}

/// `YYYY-MM-DD` with a plausible month and day.
fn is_date(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let digits = |r: std::ops::Range<usize>| {
        b[r.clone()]
            .iter()
            .all(u8::is_ascii_digit)
            .then(|| s[r].parse::<u32>().ok())
            .flatten()
    };
    match (digits(0..4), digits(5..7), digits(8..10)) {
        (Some(_), Some(month), Some(day)) => (1..=12).contains(&month) && (1..=31).contains(&day),
        _ => false,
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Column {
    pub id: String,
    pub name: String,
    pub kind: ColumnType,
    /// Sort key for the column order. Columns without one sort last.
    pub position: Option<f64>,
    /// The choices of a select or multi-select column, in order.
    pub options: Vec<String>,
    /// The colours chosen for choices, by choice: one of [`OPTION_COLORS`].
    /// A choice without one gets one from its place among the choices.
    /// Keyed by choice, so two devices colouring different ones merge.
    pub colors: BTreeMap<String, String>,
    /// The database a relation column links to.
    pub database: Option<String>,
    /// The choices of a select column that mean a row is finished with
    /// (sent, skipped): in an agent's table, such rows are cleared after
    /// its Keep time ([`crate::keep`]).
    pub finished: Vec<String>,
}

impl Column {
    /// The column as stored in schema.json, without its id (the key).
    pub fn to_json(&self) -> Value {
        let mut map = Map::new();
        map.insert("name".into(), self.name.clone().into());
        map.insert("type".into(), self.kind.as_str().into());
        if let Some(position) = self.position {
            map.insert("position".into(), json!(position));
        }
        if !self.options.is_empty() {
            map.insert("options".into(), json!(self.options));
        }
        if !self.colors.is_empty() {
            map.insert("colors".into(), json!(self.colors));
        }
        if let Some(database) = &self.database {
            map.insert("database".into(), database.clone().into());
        }
        if !self.finished.is_empty() {
            map.insert("finished".into(), json!(self.finished));
        }
        Value::Object(map)
    }
}

#[derive(Debug, Clone, PartialEq)]
pub struct Schema {
    pub id: String,
    pub name: String,
    /// In display order.
    pub columns: Vec<Column>,
    /// The agent whose own table this is (`"agent"` in schema.json), if
    /// any: its data, shown on its page rather than in the page tree.
    pub agent: Option<String>,
}

impl Schema {
    /// Read a schema.json value. `id` is the database's folder name, which
    /// wins over an `id` field that disagrees. Of several title columns (a
    /// hand edit), the first is the title and the others read as text.
    pub fn from_json(id: &str, value: &Value) -> Schema {
        let mut columns = columns_from_json(&value["columns"]);
        let mut titled = false;
        for column in columns.iter_mut().filter(|c| c.kind == ColumnType::Title) {
            if titled {
                column.kind = ColumnType::Text;
            }
            titled = true;
        }
        Schema {
            id: id.to_string(),
            name: value["name"].as_str().unwrap_or_default().to_string(),
            columns,
            agent: value["agent"].as_str().map(String::from),
        }
    }

    pub fn column(&self, id: &str) -> Option<&Column> {
        self.columns.iter().find(|c| c.id == id)
    }

    /// A position after every column.
    pub fn next_position(&self) -> f64 {
        next_position(&self.columns)
    }

    /// The `columns` field in the current format.
    pub fn columns_json(&self) -> Value {
        Value::Object(self.columns.iter().map(|c| (c.id.clone(), c.to_json())).collect())
    }

    /// The title column, whose cell is the row page's `name`. Every
    /// database has one, but a hand-edited schema may not until the
    /// workspace is next opened or synced.
    pub fn title_column(&self) -> Option<&Column> {
        self.columns.iter().find(|c| c.kind == ColumnType::Title)
    }
}

/// A position after every column.
pub fn next_position(columns: &[Column]) -> f64 {
    columns
        .iter()
        .filter_map(|c| c.position)
        .fold(-1.0_f64, f64::max)
        .floor()
        + 1.0
}

/// The strings of a JSON list, leaving out what isn't one.
fn strings(value: &Value) -> Vec<String> {
    value
        .as_array()
        .map(|items| {
            items
                .iter()
                .filter_map(|v| v.as_str().map(str::to_string))
                .collect()
        })
        .unwrap_or_default()
}

/// Columns from a `columns` field (a database's schema, or a page's
/// property types), in display order.
pub fn columns_from_json(value: &Value) -> Vec<Column> {
    let mut columns: Vec<Column> = match value {
        Value::Object(map) => map
            .iter()
            .map(|(id, col)| Column {
                id: id.clone(),
                name: col["name"].as_str().unwrap_or(id).to_string(),
                kind: col["type"]
                    .as_str()
                    .and_then(ColumnType::parse)
                    .unwrap_or(ColumnType::Text),
                position: col["position"].as_f64(),
                options: strings(&col["options"]),
                colors: col["colors"]
                    .as_object()
                    .into_iter()
                    .flatten()
                    .filter_map(|(option, color)| {
                        let color = color.as_str().filter(|c| OPTION_COLORS.contains(c))?;
                        Some((option.clone(), color.to_string()))
                    })
                    .collect(),
                // An id names a folder: nothing that could lead out of the workspace.
                database: col["database"]
                    .as_str()
                    .filter(|db| !db.is_empty() && !db.contains(['/', '\\', '.']))
                    .map(String::from),
                finished: strings(&col["finished"]),
            })
            .collect(),
        // The first format: a list of names, each a text column.
        Value::Array(items) => items
            .iter()
            .filter_map(Value::as_str)
            .enumerate()
            .map(|(i, name)| Column {
                id: name.to_string(),
                name: name.to_string(),
                kind: ColumnType::Text,
                position: Some(i as f64),
                options: Vec::new(),
                colors: BTreeMap::new(),
                database: None,
                finished: Vec::new(),
            })
            .collect(),
        _ => Vec::new(),
    };
    columns.sort_by(|a, b| {
        let pos = |c: &Column| c.position.unwrap_or(f64::INFINITY);
        pos(a).total_cmp(&pos(b)).then_with(|| a.id.cmp(&b.id))
    });
    columns
}

#[derive(Debug, Clone, PartialEq)]
pub struct Row {
    pub id: String,
    /// Sort key for the row order; rows without one sort last, by id.
    pub position: Option<f64>,
    /// Sort keys in views ordered by hand, by view id; a view not in here
    /// uses `position`.
    pub view_positions: BTreeMap<String, f64>,
    pub cells: Map<String, Value>,
}

impl Row {
    /// A row from its page's meta.json: the positions in its `row` field,
    /// the cells in its properties, and, for the columns of `schema` that
    /// show the row itself, its page's name and its times (each left out
    /// when empty, like any empty cell).
    pub fn from_meta(id: &str, meta: &Value, schema: Option<&Schema>) -> Row {
        let mut cells = meta["properties"].as_object().cloned().unwrap_or_default();
        let (created, edited) = row_times(meta);
        for column in schema.into_iter().flat_map(|s| &s.columns) {
            let value = match column.kind {
                ColumnType::Title => Some(crate::workspace::page_name(meta))
                    .filter(|t| !t.is_empty())
                    .map(Value::from),
                ColumnType::CreatedTime => created.map(Value::from),
                ColumnType::EditedTime => edited.map(Value::from),
                _ => continue,
            };
            match value {
                Some(value) => cells.insert(column.id.clone(), value),
                None => cells.remove(&column.id),
            };
        }
        let view_positions = meta["row"]["positions"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(view, position)| Some((view.clone(), position.as_f64()?)))
            .collect();
        Row {
            id: id.to_string(),
            position: meta["row"]["position"].as_f64(),
            view_positions,
            cells,
        }
    }
}

/// A row's created and last edited times, in milliseconds. A row from
/// before they were written was created at its position, when that is a
/// time (rows from the first format were numbered), and was last edited
/// when it was created.
pub fn row_times(meta: &Value) -> (Option<i64>, Option<i64>) {
    let row = &meta["row"];
    let created = row["created"].as_i64().or_else(|| {
        row["position"]
            .as_f64()
            .filter(|p| *p >= EARLIEST_TIME)
            .map(|p| p as i64)
    });
    (created, row["edited"].as_i64().or(created))
}

/// 2001-09-09 in milliseconds: a row's position past this is a time.
const EARLIEST_TIME: f64 = 1e12;

/// The id of the column that shows, in the database a relation column
/// links to, the rows that link to each row: `<db>.<column>` of the
/// relation column, which no stored column id can be (ids have no `.`).
pub fn backlink_id(db: &str, column: &str) -> String {
    format!("{db}.{column}")
}

/// The relation column a [`backlink_id`] stands for: its database and id.
pub fn parse_backlink_id(id: &str) -> Option<(&str, &str)> {
    id.split_once('.')
        .filter(|(db, column)| !db.is_empty() && !column.is_empty() && !column.contains('.'))
}

/// How a field of a row's meta.json merges when both devices changed it.
pub fn merge_rule(key_path: &[String]) -> Rule {
    match key_path {
        [row, edited] if row == "row" && edited == "edited" => Rule::Latest,
        [row, created] if row == "row" && created == "created" => Rule::Earliest,
        [properties, _] if properties == "properties" => Rule::Set,
        _ => Rule::Newest,
    }
}

/// Sort rows into display order.
pub fn sort_rows(rows: &mut [Row]) {
    rows.sort_by(|a, b| {
        let pos = |r: &Row| r.position.unwrap_or(f64::INFINITY);
        pos(a).total_cmp(&pos(b)).then_with(|| a.id.cmp(&b.id))
    });
}

/// A change to a column; `None` leaves that part as it is.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct ColumnChange {
    pub name: Option<String>,
    pub kind: Option<ColumnType>,
    pub position: Option<f64>,
    pub options: Option<Vec<String>>,
    /// The database a relation column links to.
    pub database: Option<String>,
    /// A select column's finished choices; empty for none.
    pub finished: Option<Vec<String>>,
}

impl ColumnChange {
    pub fn apply(&self, column: &mut Column) {
        if let Some(name) = &self.name {
            column.name = name.clone();
        }
        if let Some(kind) = self.kind {
            column.kind = kind;
        }
        if let Some(position) = self.position {
            column.position = Some(position);
        }
        if let Some(options) = &self.options {
            column.options = options.clone();
        }
        if let Some(database) = &self.database {
            column.database = Some(database.clone());
        }
        if let Some(finished) = &self.finished {
            column.finished = finished.clone();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn columns_read_in_position_order_with_unknown_types_as_text() {
        let schema = Schema::from_json(
            "db1",
            &json!({
                "id": "db1",
                "name": "Tasks",
                "columns": {
                    "b": {"name": "Done", "type": "checkbox", "position": 2},
                    "a": {"name": "Title", "type": "text", "position": 1},
                    "c": {"name": "Odd", "type": "hologram"},
                    "d": {"name": "Status", "type": "select", "position": 1.5, "options": ["Todo", "Done", 3]}
                }
            }),
        );
        assert_eq!(schema.name, "Tasks");
        let ids: Vec<&str> = schema.columns.iter().map(|c| c.id.as_str()).collect();
        assert_eq!(ids, ["a", "d", "b", "c"]);
        assert_eq!(schema.column("c").unwrap().kind, ColumnType::Text);
        assert_eq!(schema.column("d").unwrap().options, ["Todo", "Done"]);
        assert_eq!(schema.next_position(), 3.0);
    }

    #[test]
    fn the_first_format_reads_as_text_columns_named_by_their_ids() {
        let schema = Schema::from_json("db", &json!({"name": "T", "columns": ["name", "status"]}));
        assert_eq!(schema.columns.len(), 2);
        assert_eq!(schema.columns[1].id, "status");
        assert_eq!(schema.columns[1].name, "status");
        assert_eq!(
            schema.columns_json(),
            json!({
                "name": {"name": "name", "type": "text", "position": 0.0},
                "status": {"name": "status", "type": "text", "position": 1.0}
            })
        );
    }

    #[test]
    fn cell_values_must_match_their_column_type() {
        use ColumnType::*;
        assert!(Text.accepts(&json!("hi")));
        assert!(!Text.accepts(&json!("")));
        assert!(!Text.accepts(&json!(3)));
        assert!(Number.accepts(&json!(3.5)));
        assert!(!Number.accepts(&json!("3")));
        assert!(Checkbox.accepts(&json!(false)));
        assert!(Date.accepts(&json!("2026-11-25")));
        assert!(!Date.accepts(&json!("2026-13-01")));
        assert!(!Date.accepts(&json!("25-11-2026")));
        assert!(!Select.accepts(&Value::Null));
    }

    #[test]
    fn rows_sort_by_position_then_id() {
        let mut rows = vec![
            Row::from_meta("c", &json!({"properties": {}}), None),
            Row::from_meta(
                "b",
                &json!({"row": {"position": 2}, "properties": {"x": 1}}),
                None,
            ),
            Row::from_meta("a", &json!({"row": {"position": 5}}), None),
        ];
        sort_rows(&mut rows);
        let ids: Vec<&str> = rows.iter().map(|r| r.id.as_str()).collect();
        assert_eq!(ids, ["b", "a", "c"]);
        assert_eq!(rows[0].cells["x"], 1);
    }

    #[test]
    fn a_row_reads_its_positions_in_views() {
        let meta = json!({"row": {"position": 2, "positions": {"board": 1.5, "odd": "x"}}});
        let row = Row::from_meta("a", &meta, None);
        assert_eq!(row.position, Some(2.0));
        assert_eq!(row.view_positions, BTreeMap::from([("board".to_string(), 1.5)]));
        assert!(Row::from_meta("b", &json!({}), None).view_positions.is_empty());
    }

    #[test]
    fn the_title_is_the_pages_title_and_there_is_one_title_column() {
        let schema = Schema::from_json(
            "db",
            &json!({"columns": {
                "a": {"name": "Notes", "type": "text", "position": 0},
                "t": {"name": "Name", "type": "title", "position": 1},
                "u": {"name": "Also", "type": "title", "position": 2}
            }}),
        );
        assert_eq!(schema.title_column().unwrap().id, "t");
        assert_eq!(schema.column("u").unwrap().kind, ColumnType::Text);
        let row = Row::from_meta(
            "r",
            &json!({"name": "Plan", "properties": {"t": "old", "a": "x"}}),
            Some(&schema),
        );
        assert_eq!(row.cells["t"], "Plan");
        let row = Row::from_meta(
            "r",
            &json!({"name": "", "properties": {"t": "old"}}),
            Some(&schema),
        );
        assert!(row.cells.is_empty());
    }

    #[test]
    fn lists_are_sets_of_strings_and_times_cant_be_set() {
        use ColumnType::*;
        for kind in [MultiSelect, Relation] {
            assert!(kind.accepts(&json!(["a", "b"])));
            assert!(!kind.accepts(&json!([])));
            assert!(!kind.accepts(&json!(["a", "a"])));
            assert!(!kind.accepts(&json!(["a", ""])));
            assert!(!kind.accepts(&json!("a")));
        }
        assert!(!CreatedTime.accepts(&json!(1_700_000_000_000_i64)));
        assert!(EditedTime.is_computed() && !Select.is_computed());
        assert_eq!(ColumnType::parse("multi_select"), Some(MultiSelect));
    }

    #[test]
    fn a_relation_column_names_its_database() {
        let schema = Schema::from_json(
            "tasks",
            &json!({"columns": {"p": {"name": "Project", "type": "relation", "database": "projects"}}}),
        );
        let column = schema.column("p").unwrap();
        assert_eq!(column.database.as_deref(), Some("projects"));
        assert_eq!(column.to_json()["database"], "projects");
        assert_eq!(
            parse_backlink_id(&backlink_id("tasks", "p")),
            Some(("tasks", "p"))
        );
        assert_eq!(parse_backlink_id("p"), None);
    }

    #[test]
    fn a_row_shows_its_times_in_their_columns() {
        let schema = Schema::from_json(
            "db",
            &json!({"columns": {
                "c": {"name": "Created", "type": "created_time"},
                "e": {"name": "Edited", "type": "edited_time"}
            }}),
        );
        let meta = json!({"row": {"created": 1_800_000_000_000_i64, "edited": 1_800_000_000_500_i64}});
        let row = Row::from_meta("r", &meta, Some(&schema));
        assert_eq!(row.cells["c"], 1_800_000_000_000_i64);
        assert_eq!(row.cells["e"], 1_800_000_000_500_i64);
        // Rows from before: their position was the time they were added.
        let row = Row::from_meta("r", &json!({"row": {"position": 1.8e12}}), Some(&schema));
        assert_eq!(row.cells["c"], 1_800_000_000_000_i64);
        assert_eq!(row.cells["e"], 1_800_000_000_000_i64);
        let row = Row::from_meta("r", &json!({"row": {"position": 3}}), Some(&schema));
        assert!(row.cells.is_empty());
    }

    #[test]
    fn lists_merge_as_sets_and_the_later_edit_time_wins() {
        let path = |p: &[&str]| p.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        assert_eq!(merge_rule(&path(&["properties", "tags"])), Rule::Set);
        assert_eq!(merge_rule(&path(&["row", "edited"])), Rule::Latest);
        assert_eq!(merge_rule(&path(&["row", "created"])), Rule::Earliest);
        assert_eq!(merge_rule(&path(&["name"])), Rule::Newest);
    }
}
