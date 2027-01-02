//! The page list the sidebar shows.

use std::collections::{BTreeMap, HashMap, HashSet};

use docsync::Workspace;
use docsync::database_page::DatabasePage;
use docsync::folders::{Folder, page_folder};
use docsync::skills::page_project;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PageSummary {
    pub id: String,
    pub title: String,
    /// The parent page, or `None` for a top-level page. Never points at a
    /// page that doesn't exist.
    pub parent: Option<String>,
    /// "page", "database" for a page that shows a database, "row" for a
    /// database's row, "skill" for a project's skill, or "task" for a task
    /// (`docsync::tasks`), which Library's tree leaves out.
    pub kind: &'static str,
    /// The database a database page shows, once chosen.
    pub database: Option<String>,
    /// Where it was put by hand among the pages next to it. Pages without
    /// one come after those with one, by name.
    pub position: Option<f64>,
    /// An emoji, `fluent:<name>` for an icon, or `assets/<file>` for an image
    /// (see `docsync::workspace::page_icon`).
    pub icon: Option<String>,
    /// The project a skill, or a page under one, belongs to: such a page is
    /// in Work, under its project, not in Library's tree.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project: Option<String>,
    /// The folder a page of Library's tree is in (`docsync::folders`): its
    /// own at the top level, else that of the page it's under. None for a
    /// row, a task and a project's pages.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folder: Option<String>,
}

/// Every page, in sidebar order (by position, then by title), with orphans
/// moved to the top level.
pub fn list_pages(ws: &Workspace) -> docsync::Result<Vec<PageSummary>> {
    let mut pages = Vec::new();
    // Rows are pages too: under the first page that shows their database,
    // for the breadcrumb and search. The sidebar leaves them out. Their
    // title is their title column's cell.
    let mut rows = Vec::new();
    for id in ws.list_pages()? {
        // A hand-edited meta.json may not parse. Show the page anyway, so it
        // can still be opened and fixed.
        let meta = ws.read_page_meta(&id).unwrap_or_default();
        if let Some(db) = docsync::workspace::row_database(&meta).filter(|db| ws.database_exists(db)) {
            rows.push((id, db.to_string(), meta));
            continue;
        }
        let database = DatabasePage::from_meta(&meta);
        // A page that names a project the workspace doesn't have is an
        // ordinary one.
        let project = page_project(&meta).filter(|project| ws.project_exists(project));
        pages.push(PageSummary {
            title: docsync::workspace::page_name(&meta).to_string(),
            parent: meta["parent"].as_str().map(str::to_string),
            kind: match (&project, &database) {
                (Some(_), _) => "skill",
                (None, Some(_)) => "database",
                (None, None) if docsync::tasks::is_task(&meta) => "task",
                (None, None) => "page",
            },
            project: project.map(str::to_string),
            database: database.and_then(|d| d.database),
            position: meta["position"].as_f64().filter(|p| p.is_finite()),
            icon: docsync::workspace::page_icon(&meta).map(str::to_string),
            // The one it names, for now: `put_in_folders` settles it.
            folder: page_folder(&meta).map(str::to_string),
            id,
        });
    }
    let mut shown_on: HashMap<String, String> = HashMap::new();
    for page in &pages {
        if let Some(db) = &page.database {
            shown_on.entry(db.clone()).or_insert_with(|| page.id.clone());
        }
    }
    for (id, db, meta) in rows {
        pages.push(PageSummary {
            title: docsync::workspace::page_name(&meta).to_string(),
            parent: shown_on.get(&db).cloned(),
            kind: "row",
            database: Some(db),
            position: None,
            icon: docsync::workspace::page_icon(&meta).map(str::to_string),
            project: None,
            folder: None,
            id,
        });
    }
    normalize_parents(&mut pages);
    belong_to_projects(&mut pages);
    put_in_folders(&mut pages, &ws.list_folders()?);
    pages.sort_by(|a, b| {
        let position = |p: &PageSummary| p.position.unwrap_or(f64::INFINITY);
        position(a)
            .total_cmp(&position(b))
            .then_with(|| (a.title.to_lowercase(), &a.id).cmp(&(b.title.to_lowercase(), &b.id)))
    });
    Ok(pages)
}

/// The pages under a skill take its project, at any depth (rows don't: they
/// belong to their database). Library's tree leaves out the pages with an
/// project (`docs/agents-design.md`, "Skills"). Runs after [`normalize_parents`], so the
/// parents make a tree.
fn belong_to_projects(pages: &mut [PageSummary]) {
    let children = children(pages);
    // The first skill a page is under, in the pages' order.
    let mut projects: HashMap<String, String> = HashMap::new();
    for skill in pages.iter().filter(|p| p.project.is_some()) {
        for id in subtree_of(&children, &skill.id) {
            projects
                .entry(id)
                .or_insert_with(|| skill.project.clone().unwrap_or_default());
        }
    }
    for page in pages.iter_mut().filter(|p| p.kind != "row") {
        if let Some(project) = projects.remove(&page.id) {
            page.project.get_or_insert(project);
        }
    }
}

/// Say which folder each page of Library's tree is in: a top-level page
/// the one it names, or the first when it names none or one that's gone,
/// and a page under it the same. Everything else is in none. Runs after
/// [`normalize_parents`] and [`belong_to_projects`].
fn put_in_folders(pages: &mut [PageSummary], folders: &[Folder]) {
    let in_library = |p: &PageSummary| matches!(p.kind, "page" | "database") && p.project.is_none();
    let mut top: HashMap<String, Option<String>> = HashMap::new();
    for page in pages.iter().filter(|p| p.parent.is_none()) {
        let named = page.folder.as_deref();
        let folder = folders
            .iter()
            .find(|f| in_library(page) && Some(f.id.as_str()) == named)
            .or(folders.first().filter(|_| in_library(page)));
        top.insert(page.id.clone(), folder.map(|f| f.id.clone()));
    }
    let parents: HashMap<String, String> = pages
        .iter()
        .filter_map(|p| Some((p.id.clone(), p.parent.clone()?)))
        .collect();
    for page in pages.iter_mut() {
        // No cycles: `normalize_parents` broke them.
        let mut at = &page.id;
        while let Some(parent) = parents.get(at) {
            at = parent;
        }
        page.folder = top.get(at).cloned().flatten().filter(|_| in_library(page));
    }
}

/// Who a moved page belongs to: a project or Library. The pages under it go
/// along.
#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Owner<'a> {
    /// Whoever it belongs to now, except that a skill moved under a page of
    /// a project's stops being one: it belongs to the project through that page.
    Same,
    /// To the top level as that project's skill.
    Project(&'a str),
    /// To Library's tree: a skill stops being one (it no longer names its
    /// project), and the page it goes under, if any, must be Library's.
    Library,
}

/// Move a page under `parent` (`None`: the top level) and set positions:
/// the moved page's, and its new neighbours' when they had to be numbered
/// again to make room. A position of `None` removes it. Refuses rows (they
/// belong to their database), a parent that doesn't exist, and a parent
/// inside the page itself. A row may be the parent: it's a page too.
///
/// Who the page belongs to after the move: see [`Owner`]. At the top level
/// of Library's tree it goes in `folder`, or without one stays in the
/// folder it's in (the first, for a page that was in none).
pub fn move_page(
    ws: &Workspace,
    id: &str,
    parent: Option<&str>,
    folder: Option<&str>,
    owner: Owner,
    positions: &BTreeMap<String, Option<f64>>,
) -> Result<(), String> {
    let pages = list_pages(ws).map_err(|e| e.to_string())?;
    let any = |id: &str| pages.iter().find(|p| p.id == id);
    let find = |id: &str| any(id).filter(|p| p.kind != "row");
    if find(id).is_none() {
        return Err("This page no longer exists.".into());
    }
    if let Some(parent) = parent {
        if any(parent).is_none() {
            return Err("The page to move it into no longer exists.".into());
        }
        if subtree(&pages, id).iter().any(|p| p == parent) {
            return Err("A page can't go inside itself or a page inside it.".into());
        }
    }
    if let Some(folder) = folder {
        if parent.is_some() {
            return Err("A page under another page is in that page's folder.".into());
        }
        if !ws.folder_exists(folder) {
            return Err("The folder to move it to no longer exists.".into());
        }
    }
    let under_project = parent.and_then(any).is_some_and(|p| p.project.is_some());
    match owner {
        Owner::Project(project) => {
            if parent.is_some() {
                return Err("A skill is directly under its project.".into());
            }
            if !ws.project_exists(project) {
                return Err("The project to move it to no longer exists.".into());
            }
        }
        Owner::Library if under_project => {
            return Err("The page to move it into is a project's, not Library's.".into());
        }
        _ => {}
    }
    for (page, position) in positions {
        if find(page).is_none() {
            return Err("A page next to it no longer exists.".into());
        }
        if position.is_some_and(|p| !p.is_finite()) {
            return Err("A position is a number.".into());
        }
    }
    let own = positions
        .get(id)
        .copied()
        .unwrap_or_else(|| find(id).and_then(|p| p.position));
    ws.move_page(id, parent, own).map_err(|e| e.to_string())?;
    let names_one = ws
        .read_page_meta(id)
        .is_ok_and(|meta| page_project(&meta).is_some());
    match owner {
        Owner::Project(project) => ws.set_page_project(id, Some(project)),
        Owner::Library if names_one => ws.set_page_project(id, None),
        Owner::Same if names_one && under_project => ws.set_page_project(id, None),
        _ => Ok(()),
    }
    .map_err(|e| e.to_string())?;
    // Only a top-level page of Library's tree names a folder
    // (`Workspace::move_page` takes it off a page that goes under another).
    if parent.is_none() {
        let page = find(id).expect("checked above");
        let in_library = match owner {
            Owner::Library => true,
            Owner::Project(_) => false,
            // A skill stays one; a page from under a skill becomes Library's.
            Owner::Same => page.kind != "task" && !names_one,
        };
        let folder = match folder.or(page.folder.as_deref()) {
            _ if !in_library => None,
            Some(folder) => Some(folder.to_string()),
            None => ws
                .list_folders()
                .map_err(|e| e.to_string())?
                .first()
                .map(|f| f.id.clone()),
        };
        ws.set_page_folder(id, folder.as_deref())
            .map_err(|e| e.to_string())?;
    }
    for (page, position) in positions.iter().filter(|(page, _)| *page != id) {
        ws.set_page_position(page, *position).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// A page and every page inside it, at any depth, deepest first, so the page
/// itself is last. That takes in the pages under its databases' rows; the
/// rows themselves aren't included: they belong to their database, which
/// goes or stays with the pages that show it.
pub fn subtree(pages: &[PageSummary], id: &str) -> Vec<String> {
    subtree_of(&children(pages), id)
}

/// The pages under each page, by its id.
fn children(pages: &[PageSummary]) -> HashMap<&str, Vec<&PageSummary>> {
    let mut children: HashMap<&str, Vec<&PageSummary>> = HashMap::new();
    for page in pages {
        if let Some(parent) = &page.parent {
            children.entry(parent).or_default().push(page);
        }
    }
    children
}

/// [`subtree`], from the pages under each page.
fn subtree_of(children: &HashMap<&str, Vec<&PageSummary>>, id: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    fn visit<'a>(
        id: &'a str,
        row: bool,
        children: &HashMap<&str, Vec<&'a PageSummary>>,
        seen: &mut HashSet<&'a str>,
        out: &mut Vec<String>,
    ) {
        if !seen.insert(id) {
            return;
        }
        for child in children.get(id).into_iter().flatten() {
            visit(&child.id, child.kind == "row", children, seen, out);
        }
        if !row {
            out.push(id.to_string());
        }
    }
    visit(id, false, children, &mut seen, &mut out);
    out
}

/// Delete a page with every page inside it, and the databases that only
/// those pages show, with their rows and the pages under those. A page
/// under a row of a database that stays, stays too. Returns the pages and
/// databases deleted. The deepest pages go first, so if the app stops
/// halfway what's left is still a tree under the page, never pages moved
/// to the top level.
pub fn delete_page_tree(ws: &Workspace, id: &str) -> docsync::Result<(Vec<String>, Vec<String>)> {
    let all = list_pages(ws)?;
    let inside = subtree(&all, id);
    let mut databases: Vec<String> = Vec::new();
    for page in &inside {
        if let Some(db) = crate::database_pages::database_to_delete_with(ws, page, &inside)
            && !databases.contains(&db)
        {
            databases.push(db);
        }
    }
    let by_id: HashMap<&str, &PageSummary> = all.iter().map(|p| (p.id.as_str(), p)).collect();
    // Whether a row between the page and `id` stays with its database.
    let under_row_that_stays = |page: &str| {
        let mut at = by_id.get(page).copied();
        while let Some(p) = at.filter(|p| p.id != id) {
            if p.kind == "row" && !p.database.as_ref().is_some_and(|db| databases.contains(db)) {
                return true;
            }
            at = p.parent.as_deref().and_then(|parent| by_id.get(parent).copied());
        }
        false
    };
    let pages: Vec<String> = inside
        .iter()
        .filter(|p| !under_row_that_stays(p))
        .cloned()
        .collect();
    for page in &pages {
        ws.delete_page(page)?;
    }
    for db in &databases {
        ws.delete_database(db)?;
    }
    Ok((pages, databases))
}

/// Delete a database row with the pages under it, and what each of those
/// takes along. Returns how many pages went with it.
pub fn delete_row(ws: &Workspace, db: &str, row: &str) -> docsync::Result<usize> {
    let mut count = 0;
    for page in list_pages(ws)?
        .iter()
        .filter(|p| p.parent.as_deref() == Some(row))
    {
        count += delete_page_tree(ws, &page.id)?.0.len();
    }
    ws.delete_row(db, row)?;
    Ok(count)
}

/// Delete a database with its rows and the pages under them.
pub fn delete_database(ws: &Workspace, db: &str) -> docsync::Result<()> {
    for row in ws.list_rows(db)? {
        delete_row(ws, db, &row)?;
    }
    ws.delete_database(db)
}

/// Delete a page, to the Trash (see `docsync::trash`): a row from its
/// database, any other page with what [`delete_page_tree`] takes along.
/// Returns what went, for the log.
pub fn delete(ws: &Workspace, id: &str) -> Result<String, String> {
    let text = |e: docsync::Error| e.to_string();
    if let crate::page_properties::Kind::Row { database } = crate::page_properties::kind(ws, id)? {
        let pages = delete_row(ws, &database, id).map_err(text)?;
        return Ok(format!(
            "row {id} of database {database} with {pages} pages under it"
        ));
    }
    let (pages, databases) = delete_page_tree(ws, id).map_err(text)?;
    Ok(format!(
        "page {id} with {} pages inside it and {} databases",
        pages.len() - 1,
        databases.len()
    ))
}

/// Move a page to the top level when its parent doesn't exist (deleted on
/// another device while this page was edited: sync restores the page but not
/// the parent) or when it's part of a cycle (a hand edit made pages each
/// other's parents). Children of such a page stay under it.
pub fn normalize_parents(pages: &mut [PageSummary]) {
    let parents: HashMap<&str, Option<&str>> = pages
        .iter()
        .map(|p| (p.id.as_str(), p.parent.as_deref()))
        .collect();
    let on_cycle = |start: &str| {
        let mut seen = HashSet::new();
        let mut current = start;
        while let Some(Some(parent)) = parents.get(current) {
            if *parent == start {
                return true;
            }
            if !seen.insert(*parent) {
                return false; // a cycle further up, not through `start`
            }
            current = parent;
        }
        false
    };
    let orphans: HashSet<String> = pages
        .iter()
        .filter(|p| match p.parent.as_deref() {
            None => false,
            Some(parent) => !parents.contains_key(parent) || on_cycle(&p.id),
        })
        .map(|p| p.id.clone())
        .collect();
    for page in pages.iter_mut() {
        if orphans.contains(&page.id) {
            page.parent = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn page(id: &str, parent: Option<&str>) -> PageSummary {
        PageSummary {
            id: id.into(),
            title: id.into(),
            parent: parent.map(Into::into),
            kind: "page",
            database: None,
            position: None,
            icon: None,
            project: None,
            folder: None,
        }
    }

    #[test]
    fn pages_are_in_the_folder_their_top_level_page_names() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let general = ws.create_folder("General").unwrap();
        let sales = ws.create_folder("Sales").unwrap();
        let leads = ws.create_page("Leads", None).unwrap();
        let calls = ws.create_page("Calls", Some(&leads)).unwrap();
        let notes = ws.create_page("Notes", None).unwrap();
        let lost = ws.create_page("Lost", None).unwrap();
        ws.set_page_folder(&leads, Some(&sales)).unwrap();
        ws.set_page_folder(&lost, Some("gone")).unwrap();
        let project = ws.create_project("Mail", "").unwrap();
        let skill = ws.create_skill(&project, "Reply", "").unwrap();
        let tone = ws.create_page("Tone", Some(&skill)).unwrap();
        let task = ws.create_task("Send it", None, None, &[], 0).unwrap().id;

        let pages = list_pages(&ws).unwrap();
        let folder = |id: &str| pages.iter().find(|p| p.id == id).unwrap().folder.clone();
        assert_eq!(folder(&leads).as_deref(), Some(sales.as_str()));
        assert_eq!(folder(&calls).as_deref(), Some(sales.as_str()));
        assert_eq!(folder(&notes).as_deref(), Some(general.as_str()));
        assert_eq!(
            folder(&lost).as_deref(),
            Some(general.as_str()),
            "its folder is gone"
        );
        for outside in [&skill, &tone, &task] {
            assert_eq!(folder(outside), None);
        }
    }

    #[test]
    fn a_moved_page_keeps_its_folder_unless_it_is_given_another() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let general = ws.create_folder("General").unwrap();
        let sales = ws.create_folder("Sales").unwrap();
        let leads = ws.create_page("Leads", None).unwrap();
        let calls = ws.create_page("Calls", Some(&leads)).unwrap();
        let none = BTreeMap::new();
        let named = |id: &str| page_folder(&ws.read_page_meta(id).unwrap()).map(str::to_string);

        move_page(&ws, &leads, None, Some(&sales), Owner::Same, &none).unwrap();
        assert_eq!(named(&leads).as_deref(), Some(sales.as_str()));
        // Out from under it: to the top level of the folder it was in.
        move_page(&ws, &calls, None, None, Owner::Same, &none).unwrap();
        assert_eq!(named(&calls).as_deref(), Some(sales.as_str()));
        // Under a page it names none: it's where that page is.
        move_page(&ws, &calls, Some(&leads), None, Owner::Same, &none).unwrap();
        assert_eq!(named(&calls), None);

        assert!(move_page(&ws, &leads, None, Some("gone"), Owner::Same, &none).is_err());
        assert!(move_page(&ws, &calls, Some(&leads), Some(&sales), Owner::Same, &none).is_err());

        // A skill is in no folder, and gets the first once it's Library's.
        let project = ws.create_project("Mail", "").unwrap();
        move_page(&ws, &leads, None, None, Owner::Project(&project), &none).unwrap();
        assert_eq!(named(&leads), None);
        move_page(&ws, &leads, None, None, Owner::Library, &none).unwrap();
        assert_eq!(named(&leads).as_deref(), Some(general.as_str()));
    }

    fn parents(pages: &[PageSummary]) -> Vec<(&str, Option<&str>)> {
        pages
            .iter()
            .map(|p| (p.id.as_str(), p.parent.as_deref()))
            .collect()
    }

    #[test]
    fn skills_and_the_pages_under_them_name_their_project() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let project = ws.create_project("Email", "").unwrap();
        let skill = ws.create_skill(&project, "Reply", "").unwrap();
        let tone = ws.create_page("Tone", Some(&skill)).unwrap();
        let plans = ws.create_page("Plans", None).unwrap();
        // Its project is gone: an ordinary page.
        let left = ws.create_page("Left", None).unwrap();
        ws.set_page_project(&left, Some("gone")).unwrap();

        let deeper = ws.create_page("Openings", Some(&tone)).unwrap();
        let all = list_pages(&ws).unwrap();
        let get = |id: &str| all.iter().find(|p| p.id == id).unwrap();
        assert_eq!(
            (get(&skill).kind, get(&tone).kind, get(&left).kind),
            ("skill", "page", "page")
        );
        for page in [&skill, &tone, &deeper] {
            assert_eq!(get(page).project.as_ref(), Some(&project));
        }
        assert_eq!(
            (get(&plans).project.as_ref(), get(&left).project.as_ref()),
            (None, None)
        );
    }

    #[test]
    fn a_task_is_listed_as_one() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let task = ws.create_task("Email, Mon 8:00", None, None, &[], 1).unwrap();
        let all = list_pages(&ws).unwrap();
        assert_eq!(all.iter().find(|p| p.id == task.id).unwrap().kind, "task");
    }

    #[test]
    fn a_move_makes_a_skill_of_another_project_or_a_page_under_one() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_project("Email", "").unwrap();
        let video = ws.create_project("Video", "").unwrap();
        let reply = ws.create_skill(&email, "Reply", "").unwrap();
        let tone = ws.create_page("Tone", Some(&reply)).unwrap();
        let cut = ws.create_skill(&video, "Cut", "").unwrap();
        let none = BTreeMap::new();
        let get = |id: &str| list_pages(&ws).unwrap().into_iter().find(|p| p.id == id).unwrap();

        // A skill to another project, with the page under it.
        move_page(&ws, &reply, None, None, Owner::Project(&video), &none).unwrap();
        assert_eq!(
            (get(&reply).kind, get(&reply).project),
            ("skill", Some(video.clone()))
        );
        assert_eq!(
            (get(&tone).parent, get(&tone).project),
            (Some(reply.clone()), Some(video.clone()))
        );

        // A page under a skill becomes a skill of its own.
        move_page(&ws, &tone, None, None, Owner::Project(&email), &none).unwrap();
        assert_eq!(
            (get(&tone).kind, get(&tone).parent, get(&tone).project),
            ("skill", None, Some(email.clone()))
        );

        // A skill under another skill's page stops being one.
        move_page(&ws, &cut, Some(&tone), None, Owner::Same, &none).unwrap();
        assert_eq!((get(&cut).kind, get(&cut).project), ("page", Some(email.clone())));
        assert!(page_project(&ws.read_page_meta(&cut).unwrap()).is_none());

        assert!(move_page(&ws, &cut, Some(&tone), None, Owner::Project(&email), &none).is_err());
        assert!(move_page(&ws, &cut, None, None, Owner::Project("gone"), &none).is_err());
    }

    #[test]
    fn a_move_to_library_makes_a_page_of_a_skill() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let email = ws.create_project("Email", "").unwrap();
        let reply = ws.create_skill(&email, "Reply", "").unwrap();
        let tone = ws.create_page("Tone", Some(&reply)).unwrap();
        let handbook = ws.create_page("Handbook", None).unwrap();
        let none = BTreeMap::new();
        let get = |id: &str| list_pages(&ws).unwrap().into_iter().find(|p| p.id == id).unwrap();

        // Not into a page of a project's.
        assert!(move_page(&ws, &reply, Some(&tone), None, Owner::Library, &none).is_err());

        // Under a page of Library's, with the page under it.
        move_page(&ws, &reply, Some(&handbook), None, Owner::Library, &none).unwrap();
        assert_eq!(
            (get(&reply).kind, get(&reply).parent, get(&reply).project),
            ("page", Some(handbook.clone()), None)
        );
        assert!(page_project(&ws.read_page_meta(&reply).unwrap()).is_none());
        assert_eq!(
            (get(&tone).parent, get(&tone).project),
            (Some(reply.clone()), None)
        );

        // And back: a skill again, still with the page under it.
        move_page(&ws, &reply, None, None, Owner::Project(&email), &none).unwrap();
        assert_eq!((get(&reply).kind, get(&reply).parent), ("skill", None));
        assert_eq!(get(&tone).project, Some(email.clone()));

        // At Library's top level.
        move_page(&ws, &reply, None, None, Owner::Library, &none).unwrap();
        assert_eq!(
            (get(&reply).kind, get(&reply).parent, get(&reply).project),
            ("page", None, None)
        );

        // A page under a skill to Library, and from Library under a skill.
        let reply = ws.create_skill(&email, "Reply", "").unwrap();
        let tone = ws.create_page("Tone", Some(&reply)).unwrap();
        let formal = ws.create_page("Formal", Some(&tone)).unwrap();
        move_page(&ws, &tone, Some(&handbook), None, Owner::Library, &none).unwrap();
        assert_eq!(
            (get(&tone).kind, get(&tone).parent, get(&tone).project),
            ("page", Some(handbook.clone()), None)
        );
        assert_eq!(get(&formal).project, None);
        move_page(&ws, &tone, Some(&reply), None, Owner::Same, &none).unwrap();
        assert_eq!(
            (get(&tone).kind, get(&tone).project),
            ("page", Some(email.clone()))
        );
        assert_eq!(get(&formal).project, Some(email.clone()));
    }

    #[test]
    fn keeps_a_valid_tree() {
        let mut pages = vec![page("a", None), page("b", Some("a")), page("c", Some("b"))];
        normalize_parents(&mut pages);
        assert_eq!(parents(&pages), [("a", None), ("b", Some("a")), ("c", Some("b"))]);
    }

    #[test]
    fn moves_orphans_and_their_children_stay_put() {
        // "gone" was deleted; b is restored without it, c is b's child.
        let mut pages = vec![page("b", Some("gone")), page("c", Some("b"))];
        normalize_parents(&mut pages);
        assert_eq!(parents(&pages), [("b", None), ("c", Some("b"))]);
    }

    #[test]
    fn breaks_cycles() {
        let mut pages = vec![
            page("a", Some("b")),
            page("b", Some("a")),
            page("c", Some("c")),
            page("d", Some("a")),
        ];
        normalize_parents(&mut pages);
        assert_eq!(
            parents(&pages),
            [("a", None), ("b", None), ("c", None), ("d", Some("a"))]
        );
    }

    #[test]
    fn lists_pages_sorted_by_title() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let b = ws.create_page("beta", None).unwrap();
        let a = ws.create_page("Alpha", Some(&b)).unwrap();
        let orphan = ws.create_page("gamma", Some("deleted")).unwrap();
        let pages = list_pages(&ws).unwrap();
        assert_eq!(
            parents(&pages),
            [
                (a.as_str(), Some(b.as_str())),
                (b.as_str(), None),
                (orphan.as_str(), None)
            ]
        );
        assert_eq!(pages[0].title, "Alpha");
        assert_eq!(pages[0].icon, None);
        ws.set_page_icon(&a, Some("📚")).unwrap();
        assert_eq!(list_pages(&ws).unwrap()[0].icon.as_deref(), Some("📚"));
    }

    #[test]
    fn rows_are_listed_under_the_page_that_shows_their_database() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let db = ws.create_database("Tasks", &[]).unwrap();
        let mut cells = serde_json::Map::new();
        cells.insert(docsync::workspace::TITLE_COLUMN.into(), "Plan".into());
        let row = ws.add_row(&db, cells).unwrap();
        let shown = ws.create_database_page("Tasks", None, Some(&db)).unwrap();
        let pages = list_pages(&ws).unwrap();
        let listed = pages.iter().find(|p| p.id == row).unwrap();
        assert_eq!((listed.title.as_str(), listed.kind), ("Plan", "row"));
        assert_eq!(listed.parent.as_deref(), Some(shown.as_str()));
    }

    #[test]
    fn a_row_holds_pages_moved_under_it_and_they_go_with_it() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let db = ws.create_database("Tasks", &[]).unwrap();
        let shown = ws.create_database_page("Tasks", None, Some(&db)).unwrap();
        let row = ws.add_row(&db, serde_json::Map::new()).unwrap();
        let notes = ws.create_page("Notes", None).unwrap();
        let none = BTreeMap::new();
        move_page(&ws, &notes, Some(&row), None, Owner::Same, &none).unwrap();
        let pages = list_pages(&ws).unwrap();
        let listed = pages.iter().find(|p| p.id == notes).unwrap();
        assert_eq!(listed.parent.as_deref(), Some(row.as_str()));
        // In the folder of the page that shows the row's database.
        assert_eq!(
            listed.folder,
            pages.iter().find(|p| p.id == shown).unwrap().folder
        );
        // The row itself stays in its database, and its page can't go under its own row.
        assert!(move_page(&ws, &row, Some(&notes), None, Owner::Same, &none).is_err());
        assert!(move_page(&ws, &shown, Some(&notes), None, Owner::Same, &none).is_err());

        delete(&ws, &row).unwrap();
        assert!(!ws.page_exists(&row) && !ws.page_exists(&notes));
        assert!(ws.page_exists(&shown));
    }

    #[test]
    fn a_subtree_lists_the_deepest_pages_first_without_rows_but_with_their_pages() {
        let mut pages = vec![
            page("a", None),
            page("a1", Some("a")),
            page("a1x", Some("a1")),
            page("a2", Some("a")),
            page("b", None),
            page("r", Some("a")),
            page("r1", Some("r")),
        ];
        pages[5].kind = "row";
        let tree = subtree(&pages, "a");
        assert_eq!(tree.last().map(String::as_str), Some("a"));
        assert_eq!(tree.len(), 5);
        assert!(tree.contains(&"r1".to_string()) && !tree.contains(&"r".to_string()));
        let at = |id: &str| tree.iter().position(|p| p == id).unwrap();
        assert!(at("a1x") < at("a1"));
        assert_eq!(subtree(&pages, "b"), ["b"]);
    }

    #[test]
    fn deleting_a_page_deletes_the_pages_inside_it_and_their_databases() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let top = ws.create_page("Top", None).unwrap();
        let child = ws.create_page("Child", Some(&top)).unwrap();
        let grandchild = ws.create_page("Grandchild", Some(&child)).unwrap();
        let db = ws.create_database("Tasks", &["name"]).unwrap();
        let tasks = ws.create_database_page("Tasks", Some(&child), Some(&db)).unwrap();
        // A database also shown outside the tree stays.
        let shared_db = ws.create_database("Shared", &["name"]).unwrap();
        let shared = ws
            .create_database_page("Shared", Some(&top), Some(&shared_db))
            .unwrap();
        let elsewhere = ws
            .create_database_page("Elsewhere", None, Some(&shared_db))
            .unwrap();
        let other = ws.create_page("Other", None).unwrap();
        // A page under a row goes with the row's database, and stays with one that stays.
        let row = |db: &str| ws.add_row(db, serde_json::Map::new()).unwrap();
        let (gone_row, kept_row) = (row(&db), row(&shared_db));
        let gone_notes = ws.create_page("Notes", Some(&gone_row)).unwrap();
        let kept_notes = ws.create_page("Notes", Some(&kept_row)).unwrap();

        let (pages, databases) = delete_page_tree(&ws, &top).unwrap();
        assert_eq!(pages.len(), 6);
        assert!(!ws.page_exists(&gone_notes) && !ws.page_exists(&gone_row));
        assert!(ws.page_exists(&kept_notes) && ws.page_exists(&kept_row));
        assert_eq!(databases, std::slice::from_ref(&db));
        for id in [&top, &child, &grandchild, &tasks, &shared] {
            assert!(!ws.page_exists(id), "{id} is still there");
        }
        assert!(!ws.database_exists(&db));
        assert!(ws.database_exists(&shared_db));
        assert!(ws.page_exists(&elsewhere) && ws.page_exists(&other));
    }

    #[test]
    fn pages_put_in_place_come_first_in_their_order() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let a = ws.create_page("a", None).unwrap();
        let b = ws.create_page("b", None).unwrap();
        let c = ws.create_page("c", None).unwrap();
        ws.set_page_position(&c, Some(1.0)).unwrap();
        ws.set_page_position(&b, Some(2.0)).unwrap();
        let order: Vec<_> = list_pages(&ws).unwrap().into_iter().map(|p| p.id).collect();
        assert_eq!(order, [c, b, a]);
    }

    #[test]
    fn moving_a_page_sets_its_parent_and_positions() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let top = ws.create_page("Top", None).unwrap();
        let x = ws.create_page("x", Some(&top)).unwrap();
        let moved = ws.create_page("Moved", None).unwrap();
        let positions = BTreeMap::from([(moved.clone(), Some(0.5)), (x.clone(), Some(1.0))]);
        move_page(&ws, &moved, Some(&top), None, Owner::Same, &positions).unwrap();
        let pages = list_pages(&ws).unwrap();
        let get = |id: &str| pages.iter().find(|p| p.id == id).unwrap();
        assert_eq!(get(&moved).parent.as_deref(), Some(top.as_str()));
        assert_eq!(get(&moved).position, Some(0.5));
        assert_eq!(get(&x).position, Some(1.0));

        // Back to the top level, with no position: last there, by name.
        let cleared = BTreeMap::from([(moved.clone(), None)]);
        move_page(&ws, &moved, None, None, Owner::Same, &cleared).unwrap();
        let meta = ws.read_page_meta(&moved).unwrap();
        assert!(meta["parent"].is_null() && meta.get("position").is_none());
    }

    #[test]
    fn a_page_cant_move_inside_itself() {
        let dir = tempfile::tempdir().unwrap();
        let ws = Workspace::new(dir.path());
        let top = ws.create_page("Top", None).unwrap();
        let child = ws.create_page("Child", Some(&top)).unwrap();
        let none = BTreeMap::new();
        assert!(move_page(&ws, &top, Some(&child), None, Owner::Same, &none).is_err());
        assert!(move_page(&ws, &top, Some(&top), None, Owner::Same, &none).is_err());
        assert!(move_page(&ws, &top, Some("gone"), None, Owner::Same, &none).is_err());
        assert_eq!(
            ws.read_page_meta(&top).unwrap()["parent"],
            serde_json::Value::Null
        );
    }
}
