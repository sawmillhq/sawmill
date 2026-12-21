//! Reading and writing pages and databases in the on-disk format described
//! in [`crate::layout`]. This is deliberately thin: it only writes files.
//! Syncing is the [`crate::SyncEngine`]'s job.

use std::fs;
use std::path::{Path, PathBuf};

use percent_encoding::percent_decode_str;
use rand::RngExt;
use serde_json::{Map, Value, json};

use crate::error::IoContext;
use crate::layout::{self, DATABASES_DIR, PAGE_BODY, PAGE_META, PAGES_DIR};
use crate::{Error, Result, front_matter, json_merge};

mod databases;
mod duplicate;
mod migrations;
mod relations;

pub use duplicate::copy_title;
pub use relations::Backlink;
mod skill_folders;

pub(crate) use skill_folders::legacy_skill;

#[derive(Debug, Clone)]
pub struct Workspace {
    root: PathBuf,
}

/// A random id: 12 characters from `[0-9a-z]`.
pub fn new_id() -> String {
    const ALPHABET: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    let mut rng = rand::rng();
    (0..12)
        .map(|_| ALPHABET[rng.random_range(0..ALPHABET.len())] as char)
        .collect()
}

/// `dir/<id>`, refused unless `id` is an id ([`layout::is_id`]). Ids
/// also come from synced files, which anyone with the repository can write,
/// so every path made from one is made here.
pub(crate) fn id_path(dir: PathBuf, id: &str) -> Result<PathBuf> {
    if !layout::is_id(id) {
        return Err(Error::InvalidData {
            path: dir.display().to_string(),
            message: format!("{id:?} isn't an id"),
        });
    }
    Ok(dir.join(id))
}

impl Workspace {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    pub fn root(&self) -> &Path {
        &self.root
    }

    // ---- workspace settings -------------------------------------------

    /// The workspace's name, from `workspace.json`. It syncs like any other
    /// field, so every device shows the same name; folders and remotes keep
    /// whatever name they were created with. `None` for workspaces made
    /// before names were stored, or when the file is missing or broken.
    pub fn name(&self) -> Option<String> {
        let value = self.read_json(&self.root.join(layout::WORKSPACE_FILE)).ok()?;
        let name = value.get("name")?.as_str()?.trim();
        (!name.is_empty()).then(|| name.to_string())
    }

    /// Rename the workspace. Leading and trailing whitespace is dropped; an
    /// empty name is refused.
    pub fn set_name(&self, name: &str) -> Result<()> {
        let path = self.root.join(layout::WORKSPACE_FILE);
        let name = name.trim();
        if name.is_empty() {
            return Err(Error::InvalidData {
                path: path.display().to_string(),
                message: "a workspace name can't be empty".into(),
            });
        }
        if !path.exists() {
            return self.write_json(&path, &json!({ "name": name }));
        }
        self.update_json(&path, |settings| {
            settings.insert("name".into(), name.into());
        })
    }

    /// The workspace's id, from `workspace.json`: it stays the same on every
    /// device and across moves and renames, so links and views can name the
    /// workspace by it. `None` until [`crate::SyncEngine`] has given it one.
    pub fn id(&self) -> Option<String> {
        let value = self.read_json(&self.root.join(layout::WORKSPACE_FILE)).ok()?;
        let id = value.get(layout::WORKSPACE_ID)?.as_str()?.trim();
        (!id.is_empty()).then(|| id.to_string())
    }

    /// Record the workspace's id. Doesn't commit.
    pub(crate) fn set_id(&self, id: &str) -> Result<()> {
        let path = self.root.join(layout::WORKSPACE_FILE);
        if self.read_json(&path).is_err() {
            return self.write_json(&path, &json!({ layout::WORKSPACE_ID: id }));
        }
        self.update_json(&path, |settings| {
            settings.insert(layout::WORKSPACE_ID.into(), id.into());
        })
    }

    /// The workspace format of the files on disk: the `format` field of
    /// `workspace.json`, or 1 when it's missing (see
    /// [`crate::WORKSPACE_FORMAT`]).
    pub fn format(&self) -> u32 {
        self.read_json(&self.root.join(layout::WORKSPACE_FILE))
            .ok()
            .and_then(|v| v.get("format")?.as_u64())
            .and_then(|f| u32::try_from(f).ok())
            .unwrap_or(1)
    }

    /// Record the workspace format. Doesn't commit.
    pub fn set_format(&self, format: u32) -> Result<()> {
        let path = self.root.join(layout::WORKSPACE_FILE);
        if self.read_json(&path).is_err() {
            return self.write_json(&path, &json!({ "format": format }));
        }
        self.update_json(&path, |settings| {
            settings.insert("format".into(), format.into());
        })
    }

    /// Where the workspace is kept besides each device, from
    /// `workspace.json`: written by the device that last moved it, so the
    /// others follow (see "Following a move" in docs/sync-design.md). The
    /// app chooses the format; a single string, so a merge never mixes two
    /// places.
    pub fn kept_in(&self) -> Option<String> {
        let value = self.read_json(&self.root.join(layout::WORKSPACE_FILE)).ok()?;
        let place = value.get("kept_in")?.as_str()?.trim();
        (!place.is_empty()).then(|| place.to_string())
    }

    /// Record where the workspace is kept now. Doesn't commit.
    pub fn set_kept_in(&self, place: &str) -> Result<()> {
        let path = self.root.join(layout::WORKSPACE_FILE);
        if !path.exists() {
            return self.write_json(&path, &json!({ "kept_in": place }));
        }
        self.update_json(&path, |settings| {
            settings.insert("kept_in".into(), place.into());
        })
    }

    /// The workspace's icon, from `workspace.json`: like a page's (see
    /// [`page_icon`]), with an uploaded image in the workspace's own
    /// `assets/` folder.
    pub fn icon(&self) -> Option<String> {
        let value = self.read_json(&self.root.join(layout::WORKSPACE_FILE)).ok()?;
        page_icon(&value).map(str::to_string)
    }

    /// Set the workspace's icon; `None` removes it.
    pub fn set_icon(&self, icon: Option<&str>) -> Result<()> {
        let path = self.root.join(layout::WORKSPACE_FILE);
        if !path.exists() {
            return self.write_json(&path, &json!({ PAGE_ICON: icon }));
        }
        self.update_json(&path, |settings| match icon {
            Some(icon) => {
                settings.insert(PAGE_ICON.into(), icon.into());
            }
            None => {
                settings.remove(PAGE_ICON);
            }
        })
    }

    /// Save `bytes` in the workspace's own `assets/` folder, as
    /// [`Workspace::add_page_asset`] does for a page. Returns the link to it
    /// from the workspace's root: `assets/<file>`.
    pub fn add_workspace_asset(&self, name: &str, bytes: &[u8]) -> Result<String> {
        save_new_file(&self.root.join(layout::WORKSPACE_ASSETS), name, bytes)
    }

    // ---- people --------------------------------------------------------

    /// The pages `person` marked as favorites, in the order they were
    /// added. They're kept in the workspace, in a file of the person's own,
    /// so they reach the person's other devices; each page is a field
    /// (holding when it was added), so pages added on two devices merge.
    /// Pages that are gone are still listed.
    pub fn favorites(&self, person: &str) -> Vec<String> {
        let Ok(value) = self.favorites_file(person).and_then(|path| self.read_json(&path)) else {
            return Vec::new();
        };
        let Some(pages) = value.get(FAVORITE_PAGES).and_then(Value::as_object) else {
            return Vec::new();
        };
        let mut pages: Vec<(u64, &String)> = pages
            .iter()
            .map(|(page, added)| (added.as_u64().unwrap_or(0), page))
            .collect();
        pages.sort();
        pages.into_iter().map(|(_, page)| page.clone()).collect()
    }

    /// Add `page` to the favorites of `person`, last, or take it off them.
    pub fn set_favorite(&self, person: &str, page: &str, favorite: bool) -> Result<()> {
        let path = self.favorites_file(person)?;
        if !path.exists() {
            if favorite {
                self.write_json(&path, &json!({ FAVORITE_PAGES: { page: next_ms() } }))?;
            }
            return Ok(());
        }
        self.update_json(&path, |favorites| {
            let pages = object_field(favorites, FAVORITE_PAGES);
            if !favorite {
                pages.remove(page);
            } else if !pages.contains_key(page) {
                pages.insert(page.into(), next_ms().into());
            }
        })
    }

    /// `people/<person>/favorites.json`. The id names a folder, so one that
    /// isn't plain letters and digits is refused.
    fn favorites_file(&self, person: &str) -> Result<PathBuf> {
        Ok(id_path(self.root.join(layout::PEOPLE_DIR), person)?.join(layout::PERSON_FAVORITES))
    }

    // ---- pages ---------------------------------------------------------

    pub fn create_page(&self, title: &str, parent: Option<&str>) -> Result<String> {
        let id = new_id();
        self.create_page_with_id(&id, title, parent)?;
        Ok(id)
    }

    pub fn create_page_with_id(&self, id: &str, title: &str, parent: Option<&str>) -> Result<()> {
        self.create_page_with(id, title, parent, Map::new(), "")
    }

    /// Create a page with its properties and body in one go. At the top
    /// level it goes in the first folder ([`crate::folders`]).
    pub fn create_page_with(
        &self,
        id: &str,
        title: &str,
        parent: Option<&str>,
        properties: Map<String, Value>,
        body: &str,
    ) -> Result<()> {
        let mut meta = json!({ "id": id, PAGE_NAME: title, "parent": parent, "properties": properties });
        self.put_new_page_in_a_folder(&mut meta)?;
        self.write_new_page(id, &meta, body)
    }

    /// Write a new page's files. Naming a folder is up to the caller: a
    /// task and a skill are in none.
    pub(crate) fn write_new_page(&self, id: &str, meta: &Value, body: &str) -> Result<()> {
        self.write_json(&self.page_dir(id)?.join(PAGE_META), meta)?;
        self.write_file(&self.page_dir(id)?.join(PAGE_BODY), body.as_bytes())
    }

    pub fn page_exists(&self, id: &str) -> bool {
        self.page_dir(id).is_ok_and(|dir| dir.join(PAGE_META).is_file())
    }

    /// Every page, database rows included (see [`Workspace::find_row`]).
    pub fn list_pages(&self) -> Result<Vec<String>> {
        list_ids(&self.root.join(PAGES_DIR), Some(PAGE_META))
    }

    pub fn read_page_meta(&self, id: &str) -> Result<Value> {
        self.read_json(&self.page_dir(id)?.join(PAGE_META))
    }

    /// Rename a page: its meta.json's `name` (a `title` from a hand edit
    /// goes).
    /// Rename a page. The links to it that read its old title (in pages,
    /// agents' notes and skills) read the new one ([`links`](crate::links)).
    pub fn set_title(&self, id: &str, title: &str) -> Result<()> {
        let old = self
            .read_page_meta(id)
            .map(|meta| page_name(&meta).to_string())
            .unwrap_or_default();
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            meta.insert(PAGE_NAME.into(), title.into());
            meta.remove(OLD_PAGE_NAME);
            mark_edited(meta);
        })?;
        crate::links::retitle_links(self, crate::links::Target::Page(id), &old, title)?;
        Ok(())
    }

    /// Where a page sits among the pages next to it, once it's been put
    /// there by hand: its meta.json's `position`. `None` removes it, and the
    /// page sorts by name after the ones that have one.
    pub fn set_page_position(&self, id: &str, position: Option<f64>) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            put_position(meta, position);
        })
    }

    /// Put a page under `parent` (`None`: the top level) at `position`, in
    /// one write. Under a parent it's in that page's folder, so it names
    /// none itself ([`crate::folders`]).
    pub fn move_page(&self, id: &str, parent: Option<&str>, position: Option<f64>) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            meta.insert("parent".into(), parent.into());
            if parent.is_some() {
                meta.remove(crate::folders::PAGE_FOLDER);
            }
            put_position(meta, position);
        })
    }

    /// Set a page's `properties.<key>` in its meta.json: a database row's
    /// cell (see [`Workspace::set_cell`]), or a front matter field of
    /// another page, kept but not shown.
    pub fn set_page_property(&self, id: &str, key: &str, value: Value) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            object_field(meta, "properties").insert(key.into(), value);
            mark_edited(meta);
        })
    }

    /// Remove a page's `properties.<key>`.
    pub fn clear_page_property(&self, id: &str, key: &str) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            object_field(meta, "properties").remove(key);
            mark_edited(meta);
        })
    }

    /// How the page is shown (`"width"`, `"textSize"`, ...), in the
    /// `display` field of its meta.json. `None` removes the option, which
    /// means the default. Options merge one by one, like properties.
    pub fn set_page_display(&self, id: &str, key: &str, value: Option<Value>) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            let display = meta.entry("display").or_insert_with(|| json!({}));
            if !display.is_object() {
                *display = json!({});
            }
            let display = display.as_object_mut().expect("object");
            match value {
                Some(value) => display.insert(key.into(), value),
                None => display.remove(key),
            };
            if display.is_empty() {
                meta.remove("display");
            }
        })
    }

    /// A page's icon: `icon` in its meta.json (see [`page_icon`]). `None`
    /// removes it.
    pub fn set_page_icon(&self, id: &str, icon: Option<&str>) -> Result<()> {
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            match icon {
                Some(icon) => meta.insert(PAGE_ICON.into(), icon.into()),
                None => meta.remove(PAGE_ICON),
            };
            mark_edited(meta);
        })
    }

    pub fn read_body(&self, id: &str) -> Result<String> {
        let path = self.page_dir(id)?.join(PAGE_BODY);
        fs::read_to_string(&path).at(&path)
    }

    /// Write a page's text. A row's edited time changes with it.
    pub fn write_body(&self, id: &str, body: &str) -> Result<()> {
        self.write_file(&self.page_dir(id)?.join(PAGE_BODY), body.as_bytes())?;
        if self.find_row(id).is_some() {
            self.update_json(&self.page_dir(id)?.join(PAGE_META), mark_edited)?;
        }
        Ok(())
    }

    /// Move YAML front matter at the top of the page's body into its
    /// meta.json: `title` (or `name`) becomes the page's name, every other
    /// field a property.
    /// Front matter was written after meta.json (by another tool or an AI
    /// agent), so its values replace the ones there. Returns whether the
    /// page changed. Doesn't commit.
    ///
    /// meta.json is written first: if the process stops in between, the
    /// front matter is still in the body and is moved again next time.
    pub fn lift_front_matter(&self, id: &str) -> Result<bool> {
        if !self.page_exists(id) || self.find_row(id).is_some() {
            // A database row's properties are its database's columns, keyed
            // by column id, which front matter can't name.
            return Ok(false);
        }
        let body = match self.read_body(id) {
            Ok(body) => body,
            Err(Error::Io { source, .. }) if source.kind() == std::io::ErrorKind::NotFound => {
                return Ok(false);
            }
            Err(e) => return Err(e),
        };
        let Some(front) = front_matter::parse(&body) else {
            return Ok(false);
        };
        self.update_json(&self.page_dir(id)?.join(PAGE_META), |meta| {
            if let Some(title) = front.title {
                meta.insert(PAGE_NAME.into(), title.into());
                meta.remove(OLD_PAGE_NAME);
            }
            let props = meta.entry("properties").or_insert_with(|| json!({}));
            if !props.is_object() {
                *props = json!({});
            }
            props.as_object_mut().expect("object").extend(front.properties);
        })?;
        self.write_body(id, &front.body)?;
        Ok(true)
    }

    /// Where a page's attachments go: `pages/<id>/assets`.
    pub fn page_assets_dir(&self, id: &str) -> Result<PathBuf> {
        Ok(self.page_dir(id)?.join(layout::PAGE_ASSETS))
    }

    /// Save `bytes` in the page's `assets/` as `name`, or as `name-2`,
    /// `name-3`, … when that's taken. `name` is only a suggestion: anything
    /// before the last `/` or `\\` is dropped. Returns the link to the file
    /// from the page's text (see [`layout::asset_link`]).
    pub fn add_page_asset(&self, id: &str, name: &str, bytes: &[u8]) -> Result<String> {
        save_new_file(&self.page_assets_dir(id)?, name, bytes)
    }

    /// Delete the files in page `id`'s `assets/` that no page links to any
    /// more, and return their names: neither its own text or icon, nor
    /// another page's text (`../<id>/assets/<file>`). Conflict copies (see
    /// [`layout::conflict_copy_path`]) stay. When in doubt a file stays: any
    /// mention of it keeps it, escaped or not.
    pub fn remove_unused_page_assets(&self, id: &str) -> Result<Vec<String>> {
        let dir = self.page_assets_dir(id)?;
        let entries = match fs::read_dir(&dir) {
            Ok(entries) => entries,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e).at(&dir),
        };
        let body = match self.read_body(id) {
            Err(Error::Io { source, .. }) if source.kind() == std::io::ErrorKind::NotFound => String::new(),
            body => body?,
        };
        let icon = page_icon(&self.read_page_meta(id)?)
            .unwrap_or_default()
            .to_string();
        let own = Links::new(format!("{body}\n{icon}"));
        let mut unused = Vec::new();
        for entry in entries {
            let entry = entry.at(&dir)?;
            let Some(name) = entry.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if entry.file_type().at(entry.path())?.is_file()
                && !name.contains(layout::CONFLICT_COPY_MARKER)
                && !own.mention("", &name)
            {
                unused.push(name);
            }
        }
        // Only read the other pages when there's something to delete.
        if !unused.is_empty() {
            let from_others = format!("{id}/");
            for other in self.list_pages()?.iter().filter(|other| *other != id) {
                let Ok(text) = self.read_body(other) else {
                    continue;
                };
                let links = Links::new(text);
                unused.retain(|name| !links.mention(&from_others, name));
            }
        }
        for name in &unused {
            let path = dir.join(name);
            fs::remove_file(&path).at(&path)?;
        }
        // Git keeps no empty folders, so neither does this.
        if !unused.is_empty() {
            let _ = fs::remove_dir(&dir);
        }
        unused.sort();
        Ok(unused)
    }

    pub fn delete_page(&self, id: &str) -> Result<()> {
        let dir = self.page_dir(id)?;
        fs::remove_dir_all(&dir).at(&dir)
    }

    // ---- helpers -------------------------------------------------------

    pub(crate) fn page_dir(&self, id: &str) -> Result<PathBuf> {
        id_path(self.root.join(PAGES_DIR), id)
    }

    pub(crate) fn database_dir(&self, id: &str) -> Result<PathBuf> {
        id_path(self.root.join(DATABASES_DIR), id)
    }

    pub(crate) fn read_json(&self, path: &Path) -> Result<Value> {
        let bytes = fs::read(path).at(path)?;
        serde_json::from_slice(&bytes).map_err(|e| Error::InvalidData {
            path: path.display().to_string(),
            message: e.to_string(),
        })
    }

    pub(crate) fn write_json(&self, path: &Path, value: &Value) -> Result<()> {
        self.write_file(path, &json_merge::to_canonical_bytes(value))
    }

    pub(crate) fn update_json(&self, path: &Path, edit: impl FnOnce(&mut Map<String, Value>)) -> Result<()> {
        let mut value = self.read_json(path)?;
        let map = value.as_object_mut().ok_or_else(|| Error::InvalidData {
            path: path.display().to_string(),
            message: "expected a JSON object".into(),
        })?;
        edit(map);
        self.write_json(path, &value)
    }

    /// Write via a temporary file and rename, so a crash never leaves a
    /// half-written file for the next commit to pick up.
    pub(crate) fn write_file(&self, path: &Path, content: &[u8]) -> Result<()> {
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir).at(dir)?;
        }
        let mut tmp = path.as_os_str().to_owned();
        tmp.push(layout::TEMP_SUFFIX);
        let tmp = PathBuf::from(tmp);
        fs::write(&tmp, content).at(&tmp)?;
        fs::rename(&tmp, path).at(path)
    }
}

/// The field of a person's favorites.json that holds their favorite pages,
/// each with the time it was added.
const FAVORITE_PAGES: &str = "pages";

/// The field of a page's meta.json that holds its name (its title).
pub const PAGE_NAME: &str = "name";

/// What [`PAGE_NAME`] was called before workspace format 3. Still read, for
/// pages written by hand or by an agent, and renamed when the workspace is
/// opened or synced ([`Workspace::rename_title_fields`]).
pub const OLD_PAGE_NAME: &str = "title";

/// A page's name from its meta.json: `name`, else `title`, else empty.
pub fn page_name(meta: &Value) -> &str {
    meta[PAGE_NAME]
        .as_str()
        .or_else(|| meta[OLD_PAGE_NAME].as_str())
        .unwrap_or_default()
}

/// Save `bytes` in `dir` as `name`, or as `name-2`, `name-3`, … when that's
/// taken. `name` is only a suggestion: anything before the last `/` or `\\`
/// is dropped. Returns the link to it from `dir`'s parent: `assets/<file>`
/// (see [`layout::asset_link`]).
pub(crate) fn save_new_file(dir: &Path, name: &str, bytes: &[u8]) -> Result<String> {
    fs::create_dir_all(dir).at(dir)?;
    let name = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim()
        .trim_start_matches('.');
    let name = if name.is_empty() { "file" } else { name };
    let (stem, ext) = match name.rfind('.') {
        Some(i) if i > 0 => (&name[..i], &name[i..]),
        _ => (name, ""),
    };
    let mut file = name.to_string();
    for n in 2.. {
        let path = dir.join(&file);
        match fs::OpenOptions::new().write(true).create_new(true).open(&path) {
            Ok(mut out) => {
                std::io::Write::write_all(&mut out, bytes).at(&path)?;
                break;
            }
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => file = format!("{stem}-{n}{ext}"),
            Err(e) => return Err(e).at(&path),
        }
    }
    Ok(layout::asset_link(&file))
}

/// Text that may link to files in `assets/`: as written, and with its
/// escapes undone (`%20`, `\(`), so a link counts however it's spelled.
struct Links {
    written: String,
    plain: String,
}

impl Links {
    fn new(written: String) -> Self {
        let plain = percent_decode_str(&written.replace('\\', ""))
            .decode_utf8_lossy()
            .into_owned();
        Self { written, plain }
    }

    /// Whether it mentions file `name` in `assets/` after `prefix`: `""`
    /// in its own page, `<page-id>/` for another page's.
    fn mention(&self, prefix: &str, name: &str) -> bool {
        self.written
            .contains(&format!("{prefix}{}", layout::asset_link(name)))
            || self
                .plain
                .contains(&format!("{prefix}{}/{name}", layout::PAGE_ASSETS))
    }
}

/// The field of a page's meta.json that holds its icon.
pub const PAGE_ICON: &str = "icon";

/// A page's icon from its meta.json: an emoji (`"🚀"`), an icon by name
/// (`"fluent:calendar"`), or a link to an image in the page's `assets/`
/// (`"assets/logo.png"`), as the page's text links to its images. `None` when it has none.
pub fn page_icon(meta: &Value) -> Option<&str> {
    meta[PAGE_ICON]
        .as_str()
        .map(str::trim)
        .filter(|icon| !icon.is_empty())
}

/// The id of the title column of a database made with
/// [`Workspace::create_database`], or given one by
/// [`Workspace::give_databases_titles`]. Other databases' title columns
/// have other ids.
pub const TITLE_COLUMN: &str = "title";

/// The field of a row's meta.json that makes it a row:
/// `{"database": "<db-id>", "position": <sort key>, "positions": {"<view-id>": <sort key>}}`.
pub const ROW_FIELD: &str = "row";

/// The database a page is a row of, from its meta.json.
pub fn row_database(meta: &Value) -> Option<&str> {
    meta[ROW_FIELD]["database"].as_str().filter(|db| !db.is_empty())
}

/// Where a new row goes: the time it was added, so rows stay in that order.
fn next_row_position() -> f64 {
    next_ms() as f64
}

/// The time in milliseconds.
fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

/// Set a row's edited time (see [`crate::database`]) in its meta.json;
/// other pages have none.
fn mark_edited(meta: &mut Map<String, Value>) {
    if let Some(row) = meta.get_mut(ROW_FIELD).and_then(Value::as_object_mut) {
        row.insert("edited".into(), now_ms().into());
    }
}

/// The time in milliseconds, but always after the last one handed out
/// here, so what's added in one go (an import, an agent) stays in the order
/// it was added.
pub(crate) fn next_ms() -> u64 {
    static LAST: std::sync::Mutex<u64> = std::sync::Mutex::new(0);
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or_default();
    let mut last = LAST.lock().unwrap();
    *last = now.max(*last + 1);
    *last
}

/// `map[key]` as an object, made one if it's missing or something else.
fn object_field<'a>(map: &'a mut Map<String, Value>, key: &str) -> &'a mut Map<String, Value> {
    let field = map.entry(key).or_insert_with(|| json!({}));
    if !field.is_object() {
        *field = json!({});
    }
    field.as_object_mut().expect("object")
}

/// Ids of the entries in `dir`: subdirectories containing `marker`, or with
/// no marker, `<id>.json` files. Conflict copies are skipped, and so are
/// directories without their marker file: git does not track directories,
/// so an emptied one can linger on disk after its files were synced away.
pub(crate) fn list_ids(dir: &Path, marker: Option<&str>) -> Result<Vec<String>> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) => return Err(e).at(dir),
    };
    let mut ids = Vec::new();
    for entry in entries {
        let entry = entry.at(dir)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with('.') || name.contains(layout::CONFLICT_COPY_MARKER) {
            continue;
        }
        let is_dir = entry.file_type().at(entry.path())?.is_dir();
        match (marker, is_dir) {
            (Some(marker), true) => {
                if entry.path().join(marker).is_file() {
                    ids.push(name);
                }
            }
            (None, false) => {
                if let Some(id) = name.strip_suffix(".json") {
                    ids.push(id.to_string());
                }
            }
            _ => {}
        }
    }
    ids.sort();
    Ok(ids)
}

fn put_position(meta: &mut Map<String, Value>, position: Option<f64>) {
    match position {
        Some(position) => meta.insert("position".into(), json!(position)),
        None => meta.remove("position"),
    };
}
