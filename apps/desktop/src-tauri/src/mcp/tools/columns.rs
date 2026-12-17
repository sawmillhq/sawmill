//! The tools for what a database holds: its columns and name. Named as
//! the user sees them, never by id.

use docsync::Workspace;
use docsync::database::{Column, ColumnChange, ColumnType, Schema};
use serde_json::{Value, json};

use super::{For, Tools, cells_for, column_in, column_list, optional, page_kind, required, schema_of};
use crate::commands::{CmdResult, text};
use crate::databases::{self, clean_options, column_type, name_of};
use crate::page_properties::Kind;

pub(super) fn definitions() -> Vec<Value> {
    let database = json!({
        "database": { "type": "string", "description": "The database's id." },
    });
    let kinds = json!({
        "type": "string",
        "enum": ["text", "number", "checkbox", "select", "multi_select", "date", "url", "relation", "created_time", "edited_time"],
    });
    let options = json!({ "type": "array", "items": { "type": "string" }, "description": "A select or multi-select column's choices, in order: all of them." });
    let linked = json!({ "type": "string", "description": "A relation column's: the id of the database it links to (it may be this one)." });
    let finished = finished_schema();
    let with = |more: Value| {
        let mut properties = database.clone();
        properties
            .as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        properties
    };
    vec![
        json!({
            "name": "add_column",
            "description": "Add a column to a database.",
            "inputSchema": {
                "type": "object",
                "properties": with(json!({
                    "name": { "type": "string" },
                    "type": with_description(&kinds, "“text” if left out."),
                    "options": options,
                    "linked_database": linked,
                    "finished": finished,
                })),
                "required": ["database", "name"],
            },
        }),
        json!({
            "name": "update_column",
            "description": "Rename a column of a database, change its type, or set a select \
                            column's choices. A cell that doesn't fit a new type stays, and shows \
                            again if the type is changed back.",
            "inputSchema": {
                "type": "object",
                "properties": with(json!({
                    "column": { "type": "string", "description": "Its name now." },
                    "name": { "type": "string", "description": "A new name." },
                    "type": kinds,
                    "options": options,
                    "linked_database": linked,
                    "finished": finished,
                })),
                "required": ["database", "column"],
            },
        }),
        json!({
            "name": "rename_database",
            "description": "Rename a database. The pages that show it keep their own titles.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "database": { "type": "string", "description": "The database's id." },
                    "name": { "type": "string" },
                },
                "required": ["database", "name"],
            },
        }),
    ]
}

/// A schema with a description added.
fn with_description(schema: &Value, description: &str) -> Value {
    let mut schema = schema.clone();
    schema["description"] = description.into();
    schema
}

impl Tools {
    pub(super) fn call_columns(&mut self, name: &str, args: &Value) -> Option<CmdResult<Value>> {
        Some(match name {
            "add_column" => self.add_column(args),
            "update_column" => self.update_column(args),
            "rename_database" => self.rename_database(args),
            _ => return None,
        })
    }

    fn add_column(&mut self, args: &Value) -> CmdResult<Value> {
        let db = required(args, "database")?;
        let name = name_of(required(args, "name")?, "column")?;
        let kind = column_type(optional(args, "type").unwrap_or("text"))?;
        let options = options(args)?;
        let linked = optional(args, "linked_database").map(String::from);
        let finished = finished(args)?;
        if kind == docsync::database::ColumnType::Relation && linked.is_none() {
            return Err("Say which database a relation links to, with its id in “linked_database”.".into());
        }
        let schema = schema_of(&self.ws(), db)?;
        if column_in(&schema.columns, &name).is_some() {
            return Err(format!("“{}” has a column “{name}” already.", schema.name));
        }
        let change = ColumnChange {
            options,
            database: linked,
            finished,
            ..Default::default()
        };
        let owner = self.finished_owner(&schema, &new_column(&name, kind, &change), &change)?;
        self.edit(&format!("Add “{name}” to “{}”", schema.name), |edit| {
            let ws = edit.workspace();
            databases::check_linked_database(ws, &change)?;
            let id = ws.add_column(db, &name, kind).map_err(text)?;
            if change != ColumnChange::default() {
                ws.update_column(db, &id, &change).map_err(text)?;
            }
            take_table(ws, db, owner.as_deref())
        })?;
        Ok(json!({ "column": name, "type": kind.as_str() }))
    }

    fn update_column(&mut self, args: &Value) -> CmdResult<Value> {
        let db = required(args, "database")?;
        let schema = schema_of(&self.ws(), db)?;
        let (columns, what) = (schema.columns, format!("“{}”", schema.name));
        let wanted = required(args, "column")?;
        let column = column_in(&columns, wanted)
            .ok_or_else(|| format!("{what} has no column “{wanted}”. {}", column_list(&columns)))?
            .clone();
        let change = ColumnChange {
            name: optional(args, "name").map(|n| name_of(n, "column")).transpose()?,
            kind: optional(args, "type").map(column_type).transpose()?,
            position: None,
            options: options(args)?,
            database: optional(args, "linked_database").map(String::from),
            finished: finished(args)?,
        };
        if change == ColumnChange::default() {
            return Err("Nothing to change: give a name, a type, options or finished ones.".into());
        }
        let mut changed = column.clone();
        change.apply(&mut changed);
        let owner = self.finished_owner(&schema_of(&self.ws(), db)?, &changed, &change)?;
        if let Some(name) = &change.name
            && column_in(&columns, name).is_some_and(|other| other.id != column.id)
        {
            return Err(format!("{what} has a column “{name}” already."));
        }
        self.edit(&format!("Change “{}” in {what}", column.name), |edit| {
            let ws = edit.workspace();
            databases::check_title_change(ws, db, &column.id, Some(&change))?;
            databases::check_linked_database(ws, &change)?;
            ws.update_column(db, &column.id, &change).map_err(text)?;
            take_table(ws, db, owner.as_deref())
        })?;
        let changed = schema_of(&self.ws(), db)?
            .columns
            .into_iter()
            .find(|c| c.id == column.id)
            .ok_or("The column is gone.")?;
        Ok(column_json(&changed))
    }

    fn rename_database(&mut self, args: &Value) -> CmdResult<Value> {
        let db = required(args, "database")?;
        let name = name_of(required(args, "name")?, "database")?;
        let old = schema_of(&self.ws(), db)?.name;
        self.edit(&format!("Rename database “{old}” to “{name}”"), |edit| {
            edit.workspace().rename_database(db, &name).map_err(text)
        })?;
        Ok(json!({ "database": db, "name": name }))
    }

    /// Check the finished choices `change` gives a column, as it will be
    /// after it: only a select column has them, and only in a table of the
    /// agent these tools work for, which giving them makes its own. Returns
    /// that agent when `change` gives some.
    pub(super) fn finished_owner(
        &self,
        schema: &Schema,
        column: &Column,
        change: &ColumnChange,
    ) -> CmdResult<Option<String>> {
        let Some(finished) = &change.finished else {
            return Ok(None);
        };
        let For::Agent(agent) = &self.who else {
            return Err("Only an agent's own tables have finished choices.".into());
        };
        if schema.agent.as_ref().is_some_and(|owner| owner != agent) {
            return Err(format!("“{}” is another agent's table.", schema.name));
        }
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
        Ok((!finished.is_empty()).then(|| agent.clone()))
    }
}

/// A column to be added, as `change` leaves it.
pub(super) fn new_column(name: &str, kind: ColumnType, change: &ColumnChange) -> Column {
    let mut column = Column {
        id: String::new(),
        name: name.to_string(),
        kind,
        position: None,
        options: Vec::new(),
        colors: Default::default(),
        database: None,
        finished: Vec::new(),
    };
    change.apply(&mut column);
    column
}

/// Make database `db` the own table of `agent`, if there is one.
pub(super) fn take_table(ws: &Workspace, db: &str, agent: Option<&str>) -> CmdResult<()> {
    match agent {
        Some(agent) => ws.set_database_agent(db, Some(agent)).map_err(text),
        None => Ok(()),
    }
}

/// How the tools describe the “finished” argument.
pub(super) fn finished_schema() -> Value {
    json!({
        "type": "array",
        "items": { "type": "string" },
        "description": "A select column's choices that mean a row is done with, such as “Sent” and \
                        “Skipped” in a queue of drafts. Only for your own tables: rows with one of \
                        them are cleared after your Keep time, so they don't pile up. Giving them \
                        makes the table yours. [] for none.",
    })
}

/// The “finished” argument: a select column's finished choices.
pub(super) fn finished(args: &Value) -> CmdResult<Option<Vec<String>>> {
    let Some(finished) = args.get("finished").filter(|f| !f.is_null()) else {
        return Ok(None);
    };
    let wrong = "“finished” is a list of the column's choices, as text.";
    let finished = finished
        .as_array()
        .ok_or(wrong)?
        .iter()
        .map(|f| f.as_str().map(str::to_string).ok_or(wrong))
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Some(clean_options(finished)))
}

/// The “options” argument: a select column's choices.
fn options(args: &Value) -> CmdResult<Option<Vec<String>>> {
    let Some(options) = args.get("options").filter(|o| !o.is_null()) else {
        return Ok(None);
    };
    let options = options
        .as_array()
        .ok_or("“options” is a list of choices, as text.")?
        .iter()
        .map(|o| {
            o.as_str()
                .map(str::to_string)
                .ok_or("“options” is a list of choices, as text.")
        })
        .collect::<Result<Vec<_>, _>>()?;
    Ok(Some(clean_options(options)))
}

fn column_json(column: &Column) -> Value {
    let mut entry = json!({ "column": column.name, "type": column.kind.as_str() });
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
}

/// update_page's “properties”: a database row's cells by column name,
/// checked before anything is written.
pub(super) struct PropertyValues {
    database: String,
    /// By column id.
    values: Vec<(String, Option<Value>)>,
}

impl PropertyValues {
    pub(super) fn from_args(ws: &Workspace, id: &str, args: &Value) -> CmdResult<Option<Self>> {
        let Some(given) = args.get("properties").filter(|p| !p.is_null()) else {
            return Ok(None);
        };
        let Kind::Row { database } = page_kind(ws, id)? else {
            return Err("Only a database row has properties.".into());
        };
        let schema = schema_of(ws, &database)?;
        Ok(Some(PropertyValues {
            values: cells_for(&schema, given)?,
            database,
        }))
    }

    pub(super) fn apply(&self, ws: &Workspace, id: &str) -> CmdResult<()> {
        for (column, value) in &self.values {
            databases::write_cell(ws, &self.database, id, column, value.clone())?;
        }
        Ok(())
    }
}
