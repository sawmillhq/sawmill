//! The workspace format version: a version of the app that finds a newer
//! format than it knows refuses to open, join or merge it, and changes
//! nothing. See "Workspace format" in docs/sync-design.md.

mod common;

use std::fs;
use std::path::Path;
use std::sync::Arc;

use common::{Net, real_git};
use docsync::{Error, SyncConfig, SyncEngine, WORKSPACE_FORMAT};
use serde_json::json;

/// Make `root` look like a newer app saved it.
fn write_format(root: &Path, format: u32) {
    let path = root.join("workspace.json");
    let mut settings: serde_json::Value = fs::read(&path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_else(|| json!({}));
    settings["format"] = json!(format);
    fs::write(&path, serde_json::to_vec_pretty(&settings).unwrap()).unwrap();
}

fn is_newer_format(result: Result<impl std::fmt::Debug, Error>) -> bool {
    matches!(
        result,
        Err(Error::NewerFormat { found, supported })
            if found == WORKSPACE_FORMAT + 1 && supported == WORKSPACE_FORMAT
    )
}

#[test]
fn new_workspaces_record_the_current_format() {
    let net = Net::new();
    let a = net.device("a");
    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
}

#[test]
fn a_workspace_without_a_format_is_format_1() {
    let net = Net::new();
    let a = net.device("a");
    fs::write(a.root().join("workspace.json"), b"{\"name\": \"Old\"}\n").unwrap();
    a.commit();
    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), 1);

    fs::remove_file(a.root().join("workspace.json")).unwrap();
    a.commit();
    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), 1);
    // And it still opens.
    let a = net.reopen(a);
    assert!(a.engine.head().unwrap().is_some());
}

#[test]
fn changes_in_a_newer_format_are_not_merged() {
    let net = Net::new();
    let (a, b) = (net.device("a"), net.device("b"));
    let page = a.ws.create_page("Shared", None).unwrap();
    a.ws.write_body(&page, "One\n").unwrap();
    a.sync();
    b.sync();

    // A newer app on `a` migrates the workspace.
    write_format(a.root(), WORKSPACE_FORMAT + 1);
    a.ws.write_body(&page, "One\nFrom the newer app\n").unwrap();
    a.sync();
    let remote_before = a.engine.head().unwrap().unwrap();

    // `b` has its own edit: it is kept, but not merged or published.
    b.ws.write_body(&page, "One\nFrom b\n").unwrap();
    assert!(is_newer_format(b.engine.sync()));
    assert_eq!(b.ws.read_body(&page).unwrap(), "One\nFrom b\n");
    let b_head = b.engine.head().unwrap().unwrap();
    assert_eq!(b.engine.format_at(&b_head).unwrap(), WORKSPACE_FORMAT);
    assert!(!a.sync().pushed);
    assert_eq!(a.engine.head().unwrap().unwrap(), remote_before);
}

#[test]
fn changes_in_a_newer_format_are_not_fast_forwarded() {
    let net = Net::new();
    let (a, b) = (net.device("a"), net.device("b"));
    write_format(a.root(), WORKSPACE_FORMAT + 1);
    a.sync();

    let before = b.engine.head().unwrap();
    assert!(is_newer_format(b.engine.sync()));
    assert_eq!(b.engine.head().unwrap(), before);
}

#[test]
fn a_workspace_in_a_newer_format_does_not_open() {
    let net = Net::new();
    let a = net.device("a");
    write_format(a.root(), WORKSPACE_FORMAT + 1);
    a.commit();
    let root = a.root().to_path_buf();
    drop(a);
    let opened = SyncEngine::open(
        Arc::new(real_git()),
        root,
        SyncConfig::new("a"),
        net.clock.clone(),
    );
    assert!(is_newer_format(opened.map(|_| ())));
}

#[test]
fn a_workspace_in_a_newer_format_cannot_be_joined() {
    let net = Net::new();
    let a = net.device("a");
    write_format(a.root(), WORKSPACE_FORMAT + 1);
    a.sync();

    let root = net.path().join("c");
    let joined = SyncEngine::clone_remote(
        Arc::new(real_git()),
        &net.url(),
        &root,
        SyncConfig::new("c"),
        net.clock.clone(),
    );
    assert!(is_newer_format(joined.map(|_| ())));
    assert!(!root.join("workspace.json").exists(), "nothing was checked out");
}

#[test]
fn a_folder_remote_in_a_newer_format_is_not_merged() {
    let net = Net::folder();
    let (a, b) = (net.device("a"), net.device("b"));
    net.settle(&[&a, &b]);
    write_format(a.root(), WORKSPACE_FORMAT + 1);
    a.sync();
    net.cloud.as_ref().unwrap().settle();

    let before = b.engine.head().unwrap();
    assert!(is_newer_format(b.engine.sync()));
    assert_eq!(b.engine.head().unwrap(), before);
}

/// Write a database with one row the way format 1 kept it.
fn write_format_1_row(root: &Path) {
    write_format(root, 1);
    let db = root.join("databases/d1");
    fs::create_dir_all(db.join("rows")).unwrap();
    fs::write(
        db.join("schema.json"),
        br#"{"id": "d1", "name": "Tasks", "columns": {"name": {"name": "Name", "type": "text", "position": 0}}}"#,
    )
    .unwrap();
    fs::write(
        db.join("rows/r1.json"),
        br#"{"id": "r1", "position": 5, "cells": {"name": "Write"}, "display": {"width": "full"}}"#,
    )
    .unwrap();
    fs::write(db.join("rows/r1.md"), b"Notes\n").unwrap();
}

fn assert_moved(a: &common::Device) {
    let root = a.root();
    assert!(!root.join("databases/d1/rows").exists());
    assert_eq!(a.ws.find_row("r1").as_deref(), Some("d1"));
    let row = a.ws.read_row("d1", "r1").unwrap();
    assert_eq!(row.position, Some(5.0));
    assert_eq!(row.cells["name"], "Write");
    // Format 3: the first text column became the title column.
    assert_eq!(a.ws.read_page_meta("r1").unwrap()["name"], "Write");
    assert_eq!(a.ws.read_body("r1").unwrap(), "Notes\n");
    assert_eq!(a.ws.read_page_meta("r1").unwrap()["display"]["width"], "full");
    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
    let status = common::git_command()
        .arg("-C")
        .arg(root)
        .args(["status", "--porcelain"])
        .output()
        .unwrap();
    assert!(
        status.stdout.is_empty(),
        "uncommitted: {}",
        String::from_utf8_lossy(&status.stdout)
    );
}

#[test]
fn opening_a_format_1_workspace_moves_its_rows_into_pages() {
    let net = Net::new();
    let a = net.device("a");
    write_format_1_row(a.root());
    a.commit();
    let a = net.reopen(a);
    assert_moved(&a);
}

#[test]
fn rows_in_the_old_layout_that_arrive_by_sync_are_moved() {
    let net = Net::new();
    let a = net.device("a");
    a.sync();
    let b = net.device("b");
    // As if `a` were still an older version of the app: committed and
    // pushed without the engine, which would move the rows first.
    write_format_1_row(a.root());
    let git = |args: &[&str]| {
        let out = common::git_command()
            .arg("-C")
            .arg(a.root())
            .args(args)
            .output()
            .unwrap();
        assert!(
            out.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&out.stderr)
        );
    };
    git(&["add", "-A"]);
    git(&[
        "-c",
        "user.name=Old",
        "-c",
        "user.email=old@example.com",
        "commit",
        "-q",
        "-m",
        "Old app",
    ]);
    git(&["push", "-q", "origin", "main"]);
    b.sync();
    assert_moved(&b);
    // And the upgrade reaches the other device.
    b.sync();
    a.sync();
    assert_moved(&a);
}

#[test]
fn opening_a_format_2_workspace_gives_its_databases_title_columns() {
    let net = Net::new();
    let a = net.device("a");
    let root = a.root();
    write_format(root, 2);
    let write = |path: &str, json: serde_json::Value| {
        let path = root.join(path);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, serde_json::to_vec(&json).unwrap()).unwrap();
    };
    // Its first text column (not the first column) becomes the title.
    write(
        "databases/d1/schema.json",
        json!({"id": "d1", "name": "Tasks", "columns": {
            "n": {"name": "Count", "type": "number", "position": 0},
            "t": {"name": "Task", "type": "text", "position": 1},
            "u": {"name": "Notes", "type": "text", "position": 2}
        }}),
    );
    write(
        "pages/r1/meta.json",
        json!({"id": "r1", "title": "", "parent": null, "properties": {"n": 3, "t": "Write", "u": "x"}, "row": {"database": "d1"}}),
    );
    // Without a text column, a "Name" column comes first.
    write(
        "databases/d2/schema.json",
        json!({"id": "d2", "name": "Numbers", "columns": {"n": {"name": "N", "type": "number", "position": 0}}}),
    );
    write(
        "pages/r2/meta.json",
        json!({"id": "r2", "title": "", "parent": null, "properties": {"n": 1}, "row": {"database": "d2"}}),
    );
    // A page's `title` becomes its `name`; one with both keeps its name.
    write(
        "pages/p1/meta.json",
        json!({"id": "p1", "title": "Notes", "parent": null, "properties": {}}),
    );
    write(
        "pages/p2/meta.json",
        json!({"id": "p2", "title": "Old", "name": "New", "parent": null}),
    );
    a.commit();
    let a = net.reopen(a);

    let p1 = a.ws.read_page_meta("p1").unwrap();
    assert_eq!((p1["name"].as_str(), p1.get("title")), (Some("Notes"), None));
    let p2 = a.ws.read_page_meta("p2").unwrap();
    assert_eq!((p2["name"].as_str(), p2.get("title")), (Some("New"), None));
    assert_eq!(a.ws.rename_title_fields().unwrap(), 0);

    let d1 = a.ws.read_schema("d1").unwrap();
    assert_eq!(d1.title_column().unwrap().id, "t");
    assert_eq!(d1.title_column().unwrap().name, "Task");
    let meta = a.ws.read_page_meta("r1").unwrap();
    assert_eq!(meta["name"], "Write");
    assert!(meta.get("title").is_none());
    assert_eq!(meta["properties"], json!({"n": 3, "u": "x"}));
    assert_eq!(a.ws.read_row("d1", "r1").unwrap().cells["t"], "Write");

    let d2 = a.ws.read_schema("d2").unwrap();
    let title = d2.title_column().unwrap();
    assert_eq!((title.id.as_str(), title.name.as_str()), ("title", "Name"));
    assert_eq!(d2.columns[0].id, "title");
    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
    // Nothing left to do.
    assert_eq!(a.ws.give_databases_titles().unwrap(), 0);
}

#[test]
fn the_title_column_can_be_renamed_and_moved_but_not_deleted_or_retyped() {
    use docsync::database::{ColumnChange, ColumnType};
    let net = Net::new();
    let a = net.device("a");
    let db = a.ws.create_database("Tasks", &["notes"]).unwrap();
    let schema = a.ws.read_schema(&db).unwrap();
    assert_eq!(schema.columns[0].kind, ColumnType::Title);
    let title = schema.columns[0].id.clone();

    let row =
        a.ws.add_row(
            &db,
            json!({&title: "Plan", "notes": "x"}).as_object().unwrap().clone(),
        )
        .unwrap();
    assert_eq!(a.ws.read_page_meta(&row).unwrap()["name"], "Plan");
    a.ws.set_cell(&db, &row, &title, json!("Plan it")).unwrap();
    assert_eq!(a.ws.read_page_meta(&row).unwrap()["name"], "Plan it");
    assert_eq!(a.ws.read_row(&db, &row).unwrap().cells[&title], "Plan it");
    a.ws.clear_cell(&db, &row, &title).unwrap();
    assert_eq!(a.ws.read_page_meta(&row).unwrap()["name"], "");

    let rename = ColumnChange {
        name: Some("Task".into()),
        position: Some(5.0),
        ..Default::default()
    };
    a.ws.update_column(&db, &title, &rename).unwrap();
    let schema = a.ws.read_schema(&db).unwrap();
    assert_eq!(schema.columns[1].name, "Task");
    let retype = |kind| ColumnChange {
        kind: Some(kind),
        ..Default::default()
    };
    assert!(
        a.ws.update_column(&db, &title, &retype(ColumnType::Text))
            .is_err()
    );
    assert!(
        a.ws.update_column(&db, "notes", &retype(ColumnType::Title))
            .is_err()
    );
    assert!(a.ws.remove_column(&db, &title).is_err());
    assert!(a.ws.add_column(&db, "Another", ColumnType::Title).is_err());
}

/// Make `device`'s workspace look as format 4 left it: no folders, and no
/// page naming one.
fn write_format_4(device: &common::Device, pages: &[&str]) {
    fs::remove_dir_all(device.root().join("folders")).unwrap();
    for page in pages {
        device.ws.set_page_folder(page, None).unwrap();
    }
    write_format(device.root(), 4);
}

#[test]
fn opening_a_format_4_workspace_puts_its_pages_in_a_first_folder() {
    let net = Net::new();
    let a = net.device("a");
    a.ws.set_name("Acme").unwrap();
    let plans = a.ws.create_page("Plans", None).unwrap();
    let trip = a.ws.create_page("Trip", Some(&plans)).unwrap();
    write_format_4(&a, &[&plans]);
    a.commit();

    let a = net.reopen(a);
    let folders = a.ws.list_folders().unwrap();
    assert_eq!(folders.len(), 1);
    assert_eq!(folders[0].name, "Acme");
    assert_eq!(Some(&folders[0].id), a.ws.id().as_ref());
    assert_eq!(
        a.ws.read_page_meta(&plans).unwrap()["folder"],
        folders[0].id.as_str()
    );
    assert!(a.ws.read_page_meta(&trip).unwrap().get("folder").is_none());
    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
}

#[test]
fn opening_a_format_5_workspace_turns_its_tasks_steps_into_to_dos_in_their_pages() {
    let net = Net::new();
    let a = net.device("a");
    let root = a.root();
    let email = a.ws.create_project("Email", "").unwrap();
    let triage = a.ws.create_skill(&email, "Triage", "").unwrap();
    write_format(root, 5);
    let task = |id: &str, by: serde_json::Value, steps: serde_json::Value| {
        let path = root.join(format!("pages/{id}/meta.json"));
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let meta = json!({"id": id, "name": id, "parent": null, "properties": {},
            "task": {"made": 100, "by": by, "steps": steps}});
        fs::write(path, serde_json::to_vec(&meta).unwrap()).unwrap();
    };
    // Steps by a person and two agents, one done and one skipped: still open.
    task(
        "episode",
        json!({"person": "me"}),
        json!({
            "s2": {"title": "Record", "position": 2},
            "s1": {"title": "Script", "position": 1, "agent": "coach",
                   "done": {"at": 200, "by": {"agent": "coach"}, "result": "Draft ready", "pages": ["p"]}},
            "s3": {"title": "Edit", "position": 3, "agent": "editor", "skill": "cut",
                   "skipped": {"at": 250}}
        }),
    );
    // One step, the skill a schedule started, done: the task was done by that.
    task(
        "mail",
        json!({"schedule": triage}),
        json!({"s1": {"title": "Triage", "position": 1,
                      "done": {"at": 300, "by": {"agent": email}, "result": "14 archived", "pages": []}}}),
    );
    a.commit();
    let a = net.reopen(a);

    let episode = a.ws.read_task("episode").unwrap();
    assert_eq!(episode.project.as_deref(), Some("coach"));
    assert_eq!(episode.done, None);
    // A step is a to-do in the task's page, ticked if it was done.
    assert_eq!(
        a.ws.read_body("episode").unwrap(),
        "- [x] Script\n- [ ] Record\n- [ ] Edit\n"
    );
    let meta = a.ws.read_page_meta("episode").unwrap();
    assert!(meta["task"].get("steps").is_none());
    assert!(meta["task"].get("checklist").is_none());

    // The one step was the task: nothing to tick.
    let mail = a.ws.read_task("mail").unwrap();
    assert_eq!(mail.project.as_deref(), Some(email.as_str()));
    assert_eq!(a.ws.read_body("mail").unwrap_or_default(), "");
    assert!(
        a.ws.read_page_meta("mail").unwrap()["task"]
            .get("checklist")
            .is_none()
    );
    assert_eq!(mail.done.map(|done| done.at), Some(300));

    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
    // Nothing left to do.
    assert_eq!(a.ws.turn_steps_into_checklists().unwrap(), 0);
    assert_eq!(a.ws.move_checklists_into_pages().unwrap(), 0);
}

#[test]
fn opening_a_format_7_workspace_moves_each_tasks_checklist_to_the_top_of_its_page() {
    let net = Net::new();
    let a = net.device("a");
    let root = a.root();
    write_format(root, 7);
    let task = |id: &str, checklist: serde_json::Value, text: Option<&str>| {
        let dir = root.join(format!("pages/{id}"));
        fs::create_dir_all(&dir).unwrap();
        let meta = json!({"id": id, "name": id, "parent": null, "properties": {},
            "task": {"made": 100, "project": "video", "done": {"at": 500}, "checklist": checklist}});
        fs::write(dir.join("meta.json"), serde_json::to_vec(&meta).unwrap()).unwrap();
        if let Some(text) = text {
            fs::write(dir.join("page.md"), text).unwrap();
        }
    };
    // In the order it showed, ticked as it was, over what the page said.
    task(
        "episode",
        json!({
            "c": {"title": "Edit *all* of it", "position": 3},
            "a": {"title": "Script", "position": 1, "done": {"at": 200, "by": {"agent": "video"}}},
            "b": {"title": "Record", "position": 1.5, "done": {"at": 300, "by": {"person": "me"}}},
            "d": {"title": "", "position": 4}
        }),
        Some("\nThe hook comes first.\n\n- [ ] One the page had\n"),
    );
    // An empty checklist, and a page without text.
    task("bare", json!({}), Some("Notes.\n"));
    task(
        "new",
        json!({"a": {"title": "Pick a title", "position": 1}}),
        None,
    );
    // A device that stopped halfway: the page has the list, the task still its checklist.
    task(
        "halfway",
        json!({"a": {"title": "Script", "position": 1, "done": {"at": 200}}}),
        Some("- [x] Script\n\nNotes.\n"),
    );
    a.commit();
    let a = net.reopen(a);

    assert_eq!(
        a.ws.read_body("episode").unwrap(),
        "- [x] Script\n- [x] Record\n- [ ] Edit \\*all\\* of it\n- [ ] <br />\n\nThe hook comes first.\n\n- [ ] One the page had\n"
    );
    assert_eq!(a.ws.read_body("bare").unwrap(), "Notes.\n");
    assert_eq!(a.ws.read_body("new").unwrap(), "- [ ] Pick a title\n");
    assert_eq!(a.ws.read_body("halfway").unwrap(), "- [x] Script\n\nNotes.\n");
    for id in ["episode", "bare", "new", "halfway"] {
        let meta = a.ws.read_page_meta(id).unwrap();
        assert!(meta["task"].get("checklist").is_none(), "{id}");
        // The rest of the task is as it was: done, whatever is ticked.
        let read = a.ws.read_task(id).unwrap();
        assert_eq!(
            (read.project.as_deref(), read.done.map(|done| done.at)),
            (Some("video"), Some(500))
        );
    }
    // Counted as before: two of the checklist's four are ticked, and the page had one of its own.
    let counted = docsync::todos::count(&a.ws.read_body("episode").unwrap());
    assert_eq!((counted.ticked, counted.total), (2, 5));

    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
    assert_eq!(a.ws.move_checklists_into_pages().unwrap(), 0);
}

#[test]
fn two_devices_that_move_a_checklist_into_its_page_agree() {
    let net = Net::new();
    let (a, b) = (net.device("a"), net.device("b"));
    let task =
        a.ws.create_task("Ep. 42", None, None, "Notes.\n", 100)
            .unwrap()
            .id;
    let path = a.root().join(format!("pages/{task}/meta.json"));
    let mut meta: serde_json::Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
    meta["task"]["checklist"] = json!({
        "a": {"title": "Script", "position": 1, "done": {"at": 200}},
        "b": {"title": "Record", "position": 2}
    });
    fs::write(&path, serde_json::to_vec(&meta).unwrap()).unwrap();
    write_format(a.root(), 7);
    a.sync();
    // `b` moves it as it takes the old format in, `a` as it opens, and
    // neither has seen the other's.
    b.sync();
    let a = net.reopen(a);
    assert_ne!(a.engine.head().unwrap(), b.engine.head().unwrap());
    common::settle(&[&a, &b]);
    common::assert_converged(&[&a, &b]);
    // The list once, and no conflict block.
    assert_eq!(
        a.ws.read_body(&task).unwrap(),
        "- [x] Script\n- [ ] Record\n\nNotes.\n"
    );
    assert!(
        a.ws.read_page_meta(&task).unwrap()["task"]
            .get("checklist")
            .is_none()
    );
}

#[test]
fn two_devices_that_add_folders_to_a_workspace_agree() {
    let net = Net::new();
    let (a, b) = (net.device("a"), net.device("b"));
    a.ws.set_name("Acme").unwrap();
    let plans = a.ws.create_page("Plans", None).unwrap();
    write_format_4(&a, &[&plans]);
    a.sync();
    // `b` adds the folder as it takes the old format in, `a` as it opens,
    // and neither has seen the other's.
    b.sync();
    let a = net.reopen(a);
    assert_eq!(a.ws.list_folders().unwrap(), b.ws.list_folders().unwrap());
    assert_ne!(a.engine.head().unwrap(), b.engine.head().unwrap());
    let notes = b.ws.create_page("Notes", None).unwrap();
    common::settle(&[&a, &b]);
    common::assert_converged(&[&a, &b]);
    let folders = a.ws.list_folders().unwrap();
    assert_eq!(folders.len(), 1);
    assert_eq!(
        a.ws.read_page_meta(&plans).unwrap()["folder"],
        folders[0].id.as_str()
    );
    assert!(a.ws.page_exists(&notes));
}

#[test]
fn a_new_workspace_starts_with_a_folder() {
    let net = Net::new();
    let a = net.device("a");
    let folders = a.ws.list_folders().unwrap();
    assert_eq!(folders.len(), 1);
    assert_eq!(folders[0].name, "General");
}
