//! The tools for pages: listing and searching them, reading one, creating
//! and changing one (its text merged with what the user typed meanwhile),
//! showing one in the window and listing what links to it.

use std::collections::HashMap;

use docsync::PageWrite;
use docsync::database::ColumnType;
use docsync::database_page::DatabasePage;
use docsync::links;
use docsync::workspace::{new_id, page_name};
use serde_json::{Map, Value, json};

use super::cells::{CELLS, cell_for_agent};
use super::{
    Tools, appended, arrange, check_parent, columns, limit, new_page_folder, optional, page_json, page_kind,
    required, shown, views, with_newline,
};
use crate::commands::{CmdResult, text};
use crate::page_properties::{self, Kind, Properties};
use crate::{search, tree};

pub(super) fn definitions() -> Vec<Value> {
    let page_id = json!({ "type": "string", "description": "The page's id." });
    vec![
        json!({
            "name": "list_pages",
            "description": "Every page in the workspace as a flat list, in sidebar order: its id, \
                            title, icon, parent page (or, at the top level, its folder: see \
                            list_folders) and kind (\"page\", \"database\" for a page that \
                            shows a database, or \"skill\" for an agent's skill, with that \
                            agent's id). Rows of databases aren't listed: get them with \
                            query_database.",
            "inputSchema": { "type": "object", "properties": {} },
        }),
        json!({
            "name": "search",
            "description": "Find pages (and database rows) whose title or text contains the words \
                            given, ignoring case. Pages named for it come first.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "query": { "type": "string", "description": "The text to look for, as written." },
                    "limit": { "type": "integer", "description": "How many pages at most (20 if left out)." },
                },
                "required": ["query"],
            },
        }),
        json!({
            "name": "read_page",
            "description": "A page's title, kind, icon, parent and how it's shown, then its text as \
                            Markdown. A database row is a page too, with properties: its cells. A \
                            page that shows a database lists its views.",
            "inputSchema": { "type": "object", "properties": { "id": page_id }, "required": ["id"] },
        }),
        json!({
            "name": "create_page",
            "description": "Create a page. Returns its id.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "title": { "type": "string" },
                    "text": { "type": "string", "description": "The page's text, as Markdown, without its title." },
                    "parent": { "type": "string", "description": "The id of the page to put it under. Left out: the top level." },
                    "folder": { "type": "string", "description": "For a page at the top level, the id of the folder to put it in (from list_folders). Left out: the first folder." },
                },
                "required": ["title"],
            },
        }),
        json!({
            "name": "update_page",
            "description": "Change a page: its title, its text, a row's properties, its icon or how \
                            it's shown. For the \
                            text give one of “edits” (best for a change to part of a page), \
                            “append” or “text” (the whole text again). The user may be typing in \
                            the same page: their changes are kept and merged with yours. Works on a \
                            database row's own text too.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "id": page_id,
                    "title": { "type": "string", "description": "A new title." },
                    "edits": {
                        "type": "array",
                        "description": "Replace pieces of the text. Each old_text must be in the page exactly once, as read_page gave it.",
                        "items": {
                            "type": "object",
                            "properties": { "old_text": { "type": "string" }, "new_text": { "type": "string" } },
                            "required": ["old_text", "new_text"],
                        },
                    },
                    "append": { "type": "string", "description": "Markdown to add at the end of the page." },
                    "text": { "type": "string", "description": "The page's whole new text, as Markdown." },
                    "properties": {
                        "type": "object",
                        "description": format!("A database row's properties to set: {CELLS} \
                                                null empties one. Other pages have no properties."),
                    },
                    "icon": {
                        "type": ["string", "null"],
                        "description": "The icon shown before its title: an emoji (“📚”), one of the app's \
                                        Fluent icons by name (“fluent:calendar”), or an image in the \
                                        page's assets (“assets/<file>”, from add_file). \"\" or null removes it.",
                    },
                    "width": {
                        "type": "string",
                        "enum": ["normal", "full"],
                        "description": "“full”: the text as wide as the window.",
                    },
                    "text_size": { "type": "string", "enum": ["small", "normal", "large"] },
                },
                "required": ["id"],
            },
        }),
        json!({
            "name": "show_page",
            "description": "Show a page in the Sawmill window, in place of the one that's open \
                            there: when the user asks to open, go to or see a page. A database \
                            row can be shown too. Fails when Sawmill isn't open on this workspace.",
            "inputSchema": { "type": "object", "properties": { "id": page_id }, "required": ["id"] },
        }),
        json!({
            "name": "list_backlinks",
            "description": "The pages that link to a page, each with the line the link is in.",
            "inputSchema": { "type": "object", "properties": { "id": page_id }, "required": ["id"] },
        }),
    ]
}

impl Tools {
    pub(super) fn call_pages(&mut self, name: &str, args: &Value) -> Option<CmdResult<Vec<String>>> {
        let one = |value: Value| vec![value.to_string()];
        Some(match name {
            "list_pages" => self.list_pages().map(one),
            "search" => self.search(args).map(one),
            "read_page" => self.read_page(args),
            "create_page" => self.create_page(args).map(one),
            "update_page" => self.update_page(args).map(one),
            "show_page" => self.show_page(args).map(one),
            "list_backlinks" => self.list_backlinks(args).map(one),
            _ => return None,
        })
    }

    fn list_pages(&self) -> CmdResult<Value> {
        let pages = tree::list_pages(&self.ws()).map_err(text)?;
        Ok(pages.iter().filter(|p| p.kind != "row").map(page_json).collect())
    }

    fn search(&self, args: &Value) -> CmdResult<Value> {
        let query = required(args, "query")?.trim();
        if query.is_empty() {
            return Err("Give the text to look for in “query”.".into());
        }
        let ws = self.ws();
        let pages = tree::list_pages(&ws).map_err(text)?;
        let in_text: HashMap<String, search::TextMatch> = search::search_text(&ws, query, usize::MAX)
            .map_err(text)?
            .into_iter()
            .map(|found| (found.page.clone(), found))
            .collect();
        let needle = query.to_lowercase();
        let mut found = Vec::new();
        // Pages named for it first, then the ones that only mention it.
        for by_title in [true, false] {
            for page in &pages {
                let titled = page.title.to_lowercase().contains(&needle);
                let mention = in_text.get(&page.id);
                if titled != by_title || (!titled && mention.is_none()) {
                    continue;
                }
                let mut entry = page_json(page);
                if let Some(mention) = mention {
                    entry["text"] = format!("{}{}{}", mention.before, mention.matched, mention.after).into();
                    entry["matches"] = mention.count.into();
                }
                found.push(entry);
            }
        }
        let total = found.len();
        found.truncate(limit(args, 20));
        Ok(json!({ "pages": found, "total": total }))
    }

    fn read_page(&mut self, args: &Value) -> CmdResult<Vec<String>> {
        let id = required(args, "id")?;
        let ws = self.ws();
        let mut page = json!({ "id": id });
        let meta = match page_kind(&ws, id)? {
            Kind::Page => {
                let meta = ws.read_page_meta(id).unwrap_or_default();
                page["title"] = page_name(&meta).into();
                page["kind"] = "page".into();
                if let Some(parent) = meta["parent"].as_str() {
                    page["parent"] = parent.into();
                }
                if let Some(shown) = DatabasePage::from_meta(&meta) {
                    page["kind"] = "database".into();
                    page["views"] = views::views_json(&ws, &shown);
                    page["database"] = shown.database.into();
                }
                meta
            }
            Kind::Row { database } => {
                let (title, meta, row) = page_properties::row_parts(&ws, &database, id)?;
                page["title"] = title.into();
                page["kind"] = "row".into();
                page["database"] = database.into();
                page["properties"] = named_properties(row.properties);
                meta
            }
        };
        if let Some(icon) = docsync::workspace::page_icon(&meta) {
            page["icon"] = icon.into();
        }
        // Only what isn't the default, by the names update_page takes.
        for (key, arg) in [("width", "width"), ("textSize", "text_size")] {
            if let Some(value) = crate::commands::display_option(&meta, key) {
                page[arg] = value.into();
            }
        }
        self.saw(id);
        let mut blocks = vec![page.to_string()];
        blocks.extend(self.seen.get(id).filter(|body| !body.is_empty()).cloned());
        Ok(blocks)
    }

    fn create_page(&mut self, args: &Value) -> CmdResult<Value> {
        let title = required(args, "title")?.trim();
        let parent = optional(args, "parent");
        let body = with_newline(optional(args, "text").unwrap_or_default());
        if let Some(parent) = parent {
            self.may_change(&self.ws(), parent)?;
        }
        let folder = new_page_folder(&self.ws(), args, parent)?;
        let id = self.edit(&format!("Create page “{}”", shown(title)), |edit| {
            let ws = edit.workspace();
            if let Some(parent) = parent {
                check_parent(ws, parent)?;
            }
            let id = new_id();
            ws.create_page_with(&id, title, parent, Map::new(), &body)
                .map_err(text)?;
            if folder.is_some() {
                ws.set_page_folder(&id, folder).map_err(text)?;
            }
            // Front matter is the page's name (and fields kept aside), not its text.
            ws.lift_front_matter(&id).map_err(text)?;
            Ok(id)
        })?;
        self.saw(&id);
        Ok(json!({ "id": id }))
    }

    fn update_page(&mut self, args: &Value) -> CmdResult<Value> {
        let id = required(args, "id")?;
        let title = optional(args, "title").map(str::trim);
        let whole = optional(args, "text").map(with_newline);
        let append = optional(args, "append");
        let edits = edits_from(args.get("edits"))?;
        let looks = arrange::Looks::from_args(args)?;
        let ways =
            usize::from(whole.is_some()) + usize::from(append.is_some()) + usize::from(!edits.is_empty());
        if ways > 1 {
            return Err("Give one of “edits”, “append” and “text”.".into());
        }
        let ws = self.ws();
        page_kind(&ws, id)?;
        self.may_change(&ws, id)?;
        let properties = columns::PropertyValues::from_args(&ws, id, args)?;
        if ways == 0 && title.is_none() && looks.is_empty() && properties.is_none() {
            return Err(
                "Nothing to change: give a title, edits, append, text, properties, an icon, width or text_size."
                    .into(),
            );
        }
        let meta = ws.read_page_meta(id).unwrap_or_default();
        if ways > 0 && ws.find_row(id).is_none() && DatabasePage::from_meta(&meta).is_some() {
            return Err(
                "This page shows a database and has no text of its own. Change the database's rows with add_rows and update_row."
                    .into(),
            );
        }
        let seen = self.seen.get(id);
        let message = format!("Update page “{}”", shown(title.unwrap_or(page_name(&meta))));
        let write = self.edit(&message, |edit| {
            let ws = edit.workspace();
            page_kind(ws, id)?;
            let current = ws.read_body(id).unwrap_or_default();
            // Work out the text before writing anything, so a piece of text
            // that isn't there changes nothing, the title included.
            let pieced = match append {
                _ if !edits.is_empty() => Some(with_edits(&current, &edits)?),
                Some(more) => Some(appended(&current, more)),
                None => None,
            };
            // First, as it can refuse an icon: then nothing is changed.
            looks.apply(ws, id)?;
            if let Some(properties) = &properties {
                properties.apply(ws, id)?;
            }
            if let Some(title) = title {
                ws.set_title(id, title).map_err(text)?;
            }
            let write = match (&whole, pieced) {
                (Some(whole), _) => {
                    let base = seen.unwrap_or(&current);
                    edit.write_page_body(id, base, whole).map_err(text)?
                }
                (None, Some(body)) => {
                    ws.write_body(id, &body).map_err(text)?;
                    PageWrite::Written
                }
                (None, None) => PageWrite::Written,
            };
            ws.lift_front_matter(id).map_err(text)?;
            Ok(write)
        })?;
        self.saw(id);
        let mut result = json!({ "id": id });
        if let PageWrite::Merged { conflicts, .. } = write {
            result["note"] = match conflicts {
                0 => "The page had changed since you read it. Those changes and yours were merged; \
                      read the page to see the result."
                    .to_string(),
                n => format!(
                    "The page had changed since you read it. Those changes and yours were merged, \
                     but {n} passage(s) changed on both sides: both versions are in the page, in a \
                     conflict block, for the user to choose between. Leave those blocks as they are."
                ),
            }
            .into();
        }
        Ok(result)
    }

    /// Not a change to the workspace: the window goes to the page, which
    /// only the app itself can do (see `show.rs`).
    fn show_page(&self, args: &Value) -> CmdResult<Value> {
        let id = required(args, "id")?;
        page_kind(&self.ws(), id)?;
        if crate::show::ask(self.engine.root(), id) {
            Ok(json!({ "shown": id }))
        } else {
            Err("Sawmill isn't open on this workspace, so the page couldn't be shown there.".into())
        }
    }

    fn list_backlinks(&self, args: &Value) -> CmdResult<Value> {
        let id = required(args, "id")?;
        let ws = self.ws();
        page_kind(&ws, id)?;
        let pages = tree::list_pages(&ws).map_err(text)?;
        let found = links::backlinks(&ws, links::Target::Page(id)).map_err(text)?;
        Ok(found
            .into_iter()
            .filter_map(|link| {
                let links::Place::Page(page) = link.from else {
                    return None;
                };
                let mut entry = page_json(pages.iter().find(|p| p.id == page)?);
                entry["text"] = link.line.into();
                Some(entry)
            })
            .collect())
    }
}

/// The “edits” argument: pieces of text and what replaces each.
fn edits_from(value: Option<&Value>) -> CmdResult<Vec<(String, String)>> {
    let Some(value) = value.filter(|v| !v.is_null()) else {
        return Ok(Vec::new());
    };
    let wrong = "“edits” is a list of {\"old_text\": …, \"new_text\": …}.";
    let mut edits = Vec::new();
    for edit in value.as_array().ok_or(wrong)? {
        let old = edit["old_text"]
            .as_str()
            .filter(|old| !old.is_empty())
            .ok_or(wrong)?;
        let new = edit["new_text"].as_str().ok_or(wrong)?;
        edits.push((old.to_string(), new.to_string()));
    }
    Ok(edits)
}

/// A page's properties by name, each with its value or null.
fn named_properties(properties: Properties) -> Value {
    let named: Map<String, Value> = properties
        .columns
        .iter()
        .map(|column| {
            let kind = ColumnType::parse(column.kind).unwrap_or(ColumnType::Text);
            let value = properties.values.get(&column.id).map(|v| cell_for_agent(kind, v));
            (column.name.clone(), value.unwrap_or(Value::Null))
        })
        .collect();
    named.into()
}

/// `body` with each piece of text replaced. A piece that isn't there, or is
/// there more than once, fails the lot.
fn with_edits(body: &str, edits: &[(String, String)]) -> CmdResult<String> {
    let mut body = body.to_string();
    for (old, new) in edits {
        let quoted = crate::devlog::short(old, 80);
        match body.matches(old.as_str()).count() {
            1 => body = body.replacen(old.as_str(), new, 1),
            0 => {
                return Err(format!(
                    "Nothing was changed: this text isn't in the page (any more): “{quoted}”. Read the page again."
                ));
            }
            n => {
                return Err(format!(
                    "Nothing was changed: this text is in the page {n} times: “{quoted}”. Give more of the text around it."
                ));
            }
        }
    }
    Ok(body)
}
