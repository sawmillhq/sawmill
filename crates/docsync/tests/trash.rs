//! The Trash: what was deleted, read from the history, and brought back.

mod common;

use common::{Net, assert_converged, settle};
use docsync::trash::DeletedKind;
use docsync::workspace::TITLE_COLUMN;

fn titles(device: &common::Device) -> Vec<(DeletedKind, String)> {
    device
        .engine
        .trash()
        .unwrap()
        .into_iter()
        .map(|item| (item.kind, item.title))
        .collect()
}

#[test]
fn a_page_comes_back_with_the_pages_inside_it_its_database_and_its_files() {
    let net = Net::new();
    let a = net.device("laptop");
    let top = a.ws.create_page("Plans", None).unwrap();
    let child = a.ws.create_page("Trip", Some(&top)).unwrap();
    a.ws.write_body(&child, "Pack light").unwrap();
    let link = a.ws.add_page_asset(&child, "map.png", b"png").unwrap();
    let db = a.ws.create_database("Tasks", &[]).unwrap();
    let tasks = a.ws.create_database_page("Tasks", Some(&top), Some(&db)).unwrap();
    let mut cells = serde_json::Map::new();
    cells.insert(TITLE_COLUMN.into(), "Book hotel".into());
    let row = a.ws.add_row(&db, cells).unwrap();
    let other = a.ws.create_page("Other", None).unwrap();
    a.commit();
    let before = a.files();

    for page in [&child, &tasks, &top] {
        a.ws.delete_page(page).unwrap();
    }
    a.ws.delete_database(&db).unwrap();
    a.ws.delete_page(&other).unwrap();
    a.commit();

    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 2, "{trash:#?}");
    let plans = trash.iter().find(|item| item.id == top).unwrap();
    assert_eq!(
        (plans.kind, plans.title.as_str(), plans.parent.as_deref()),
        (DeletedKind::Page, "Plans", None)
    );
    assert_eq!(plans.folders[0], format!("pages/{top}"));
    for folder in [
        format!("pages/{child}"),
        format!("pages/{tasks}"),
        format!("databases/{db}"),
        format!("pages/{row}"),
    ] {
        assert!(
            plans.folders.contains(&folder),
            "{folder} is missing from {:?}",
            plans.folders
        );
    }
    assert_eq!(plans.by, "laptop");
    assert!(plans.time > 0);

    a.engine.restore_deleted(&plans.key).unwrap();
    assert!(a.ws.page_exists(&top) && a.ws.page_exists(&child) && a.ws.page_exists(&row));
    assert!(a.ws.database_exists(&db));
    assert_eq!(a.ws.read_body(&child).unwrap(), "Pack light");
    assert!(link.ends_with("map.png"));
    assert_eq!(
        a.files()
            .get(&format!("pages/{child}/assets/map.png"))
            .map(Vec::as_slice),
        Some(&b"png"[..])
    );
    // Only "Other" is left in the Trash, before and after the commit.
    assert_eq!(titles(&a), [(DeletedKind::Page, "Other".to_string())]);
    a.commit();
    assert_eq!(titles(&a), [(DeletedKind::Page, "Other".to_string())]);
    let after = a.files();
    for (path, bytes) in &before {
        if !path.contains(&other) {
            assert_eq!(after.get(path), Some(bytes), "{path} didn't come back as it was");
        }
    }
}

#[test]
fn a_page_whose_parent_is_gone_comes_back_at_the_top_level() {
    let net = Net::new();
    let a = net.device("laptop");
    let top = a.ws.create_page("Top", None).unwrap();
    let child = a.ws.create_page("Child", Some(&top)).unwrap();
    a.ws.set_page_position(&child, Some(3.0)).unwrap();
    a.commit();
    a.ws.delete_page(&child).unwrap();
    a.commit();
    a.ws.delete_page(&top).unwrap();
    a.commit();

    // Two items, the last deleted first.
    assert_eq!(
        titles(&a),
        [
            (DeletedKind::Page, "Top".to_string()),
            (DeletedKind::Page, "Child".to_string())
        ]
    );
    let item = a
        .engine
        .trash()
        .unwrap()
        .into_iter()
        .find(|i| i.id == child)
        .unwrap();
    assert_eq!(item.parent.as_deref(), Some(top.as_str()));
    a.engine.restore_deleted(&item.key).unwrap();
    let meta = a.ws.read_page_meta(&child).unwrap();
    assert!(meta["parent"].is_null() && meta.get("position").is_none());
    // Restoring it again is refused: it's no longer in the Trash.
    assert!(a.engine.restore_deleted(&item.key).is_err());
}

#[test]
fn rows_databases_and_skills_each_have_their_own_item() {
    let net = Net::new();
    let a = net.device("laptop");
    let db = a.ws.create_database("Contacts", &[]).unwrap();
    let mut cells = serde_json::Map::new();
    cells.insert(TITLE_COLUMN.into(), "Ada".into());
    let ada = a.ws.add_row(&db, cells.clone()).unwrap();
    cells.insert(TITLE_COLUMN.into(), "Grace".into());
    let grace = a.ws.add_row(&db, cells).unwrap();
    let other = a.ws.create_database("Old", &[]).unwrap();
    let project = a.ws.create_project("Helper", "Helps").unwrap();
    // A skill as an older version kept it, in its agent's folder, as a project was called.
    let folder = a.root().join(format!("agents/{project}/skills/write-report"));
    std::fs::create_dir_all(folder.join("scripts")).unwrap();
    std::fs::write(
        folder.join("SKILL.md"),
        "---\nname: write-report\ndescription: How\nmetadata:\n  title: Write a report\n---\n\nDo it well.\n",
    )
    .unwrap();
    std::fs::write(folder.join("scripts/run.sh"), "echo").unwrap();
    a.commit();

    a.ws.delete_row(&db, &ada).unwrap();
    a.ws.delete_database(&other).unwrap();
    std::fs::remove_dir_all(&folder).unwrap();
    a.commit();

    let trash = a.engine.trash().unwrap();
    let mut kinds: Vec<_> = trash
        .iter()
        .map(|i| (i.kind, i.title.as_str(), i.parent.clone()))
        .collect();
    kinds.sort_by_key(|(_, title, _)| title.to_string());
    assert_eq!(
        kinds,
        [
            (DeletedKind::Row, "Ada", Some(db.clone())),
            (DeletedKind::Database, "Old", None),
            (DeletedKind::Skill, "Write a report", Some(project.clone())),
        ]
    );
    // It comes back as a page, as skills are now.
    let item = trash.iter().find(|i| i.kind == DeletedKind::Skill).unwrap();
    a.engine.restore_deleted(&item.key).unwrap();
    let skills = a.ws.list_skills(&project).unwrap();
    assert_eq!(skills.len(), 1);
    assert_eq!(
        (skills[0].title.as_str(), skills[0].instructions.as_str()),
        ("Write a report", "Do it well.\n")
    );
    assert!(
        a.ws.page_assets_dir(&skills[0].id)
            .unwrap()
            .join("scripts-run.sh")
            .is_file()
    );
    assert!(!folder.exists());
    let item = trash.iter().find(|i| i.kind == DeletedKind::Row).unwrap();
    a.engine.restore_deleted(&item.key).unwrap();
    assert_eq!(a.ws.find_row(&ada).as_deref(), Some(db.as_str()));
    assert!(a.ws.page_exists(&grace));
}

#[test]
fn a_row_comes_back_with_the_pages_under_it() {
    let net = Net::new();
    let a = net.device("laptop");
    let db = a.ws.create_database("Contacts", &[]).unwrap();
    let mut cells = serde_json::Map::new();
    cells.insert(TITLE_COLUMN.into(), "Ada".into());
    let ada = a.ws.add_row(&db, cells).unwrap();
    let notes = a.ws.create_page("Notes", Some(&ada)).unwrap();
    let more = a.ws.create_page("More", Some(&notes)).unwrap();
    a.commit();

    for id in [&more, &notes, &ada] {
        a.ws.delete_page(id).unwrap();
    }
    a.commit();

    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1);
    assert_eq!(
        (trash[0].kind, trash[0].title.as_str()),
        (DeletedKind::Row, "Ada")
    );
    a.engine.restore_deleted(&trash[0].key).unwrap();
    assert_eq!(a.ws.find_row(&ada).as_deref(), Some(db.as_str()));
    assert_eq!(a.ws.read_page_meta(&notes).unwrap()["parent"], ada.as_str());
    assert!(a.ws.page_exists(&more));
}

#[test]
fn deleted_forever_leaves_the_trash_on_every_device() {
    let net = Net::new();
    let a = net.device("laptop");
    let b = net.device("desktop");
    let page = a.ws.create_page("Old notes", None).unwrap();
    let kept = a.ws.create_page("Keep in the Trash", None).unwrap();
    a.commit();
    settle(&[&a, &b]);

    // Deleted on one device: in the other's Trash once it syncs.
    a.ws.delete_page(&page).unwrap();
    a.ws.delete_page(&kept).unwrap();
    a.commit();
    settle(&[&a, &b]);
    assert_eq!(b.engine.trash().unwrap().len(), 2);

    let key = b
        .engine
        .trash()
        .unwrap()
        .into_iter()
        .find(|i| i.id == page)
        .unwrap()
        .key;
    b.ws.forget_deleted(&[key], 1).unwrap();
    b.commit();
    settle(&[&a, &b]);
    assert_converged(&[&a, &b]);
    assert_eq!(titles(&a), [(DeletedKind::Page, "Keep in the Trash".to_string())]);
}

#[test]
fn a_page_edited_elsewhere_while_it_was_deleted_isnt_in_the_trash() {
    let net = Net::new();
    let a = net.device("laptop");
    let b = net.device("desktop");
    let page = a.ws.create_page("Shared", None).unwrap();
    a.commit();
    settle(&[&a, &b]);

    a.ws.delete_page(&page).unwrap();
    a.commit();
    b.ws.write_body(&page, "Still needed").unwrap();
    b.commit();
    settle(&[&a, &b]);

    // The edit kept it, so it's not in the Trash.
    assert!(a.ws.page_exists(&page));
    assert!(a.engine.trash().unwrap().is_empty());
}

#[test]
fn a_page_deleted_restored_and_deleted_again_is_in_the_trash_once() {
    let net = Net::new();
    let a = net.device("laptop");
    let page = a.ws.create_page("Again", None).unwrap();
    a.commit();
    a.ws.delete_page(&page).unwrap();
    a.commit();
    let first = a.engine.trash().unwrap().remove(0);
    a.engine.restore_deleted(&first.key).unwrap();
    a.commit();
    a.ws.delete_page(&page).unwrap();
    a.commit();

    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1);
    assert_ne!(trash[0].key, first.key);
}

#[test]
fn pages_that_are_each_others_parents_still_come_back() {
    let net = Net::new();
    let a = net.device("laptop");
    let one = a.ws.create_page("One", None).unwrap();
    let two = a.ws.create_page("Two", Some(&one)).unwrap();
    // A hand edit: each is the other's parent.
    a.ws.move_page(&one, Some(&two), None).unwrap();
    a.commit();
    a.ws.delete_page(&one).unwrap();
    a.ws.delete_page(&two).unwrap();
    a.commit();

    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1, "{trash:#?}");
    assert_eq!(trash[0].folders.len(), 2);
    a.engine.restore_deleted(&trash[0].key).unwrap();
    assert!(a.ws.page_exists(&one) && a.ws.page_exists(&two));
}

#[test]
fn a_project_comes_back_with_its_skills_and_its_own_databases() {
    let net = Net::new();
    let a = net.device("laptop");
    let project = a.ws.create_project("Reporter", "Writes reports").unwrap();
    a.ws.set_project_field(&project, "icon", Some("📝".into()))
        .unwrap();
    let weekly = a.ws.create_skill(&project, "weekly", "Steps").unwrap();
    let examples = a.ws.create_page("Examples", Some(&weekly)).unwrap();
    let monthly = a.ws.create_skill(&project, "monthly", "Steps").unwrap();
    a.ws.add_note(&project, "Be brief").unwrap();
    let db = a.ws.create_database("Drafts", &[]).unwrap();
    a.ws.set_database_project(&db, Some(&project)).unwrap();
    let mut cells = serde_json::Map::new();
    cells.insert(TITLE_COLUMN.into(), "First".into());
    let row = a.ws.add_row(&db, cells).unwrap();
    let other = a.ws.create_database("Shared", &[]).unwrap();
    a.commit();
    // A skill deleted before the project was.
    a.ws.delete_page(&monthly).unwrap();
    a.commit();
    a.ws.delete_project(&project).unwrap();
    a.commit();

    assert!(!a.ws.database_exists(&db) && !a.ws.page_exists(&row));
    assert!(a.ws.database_exists(&other));
    // Only the project: its skill deleted before waits for it to be back.
    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1, "{trash:#?}");
    let item = &trash[0];
    assert_eq!(
        (item.kind, item.title.as_str(), item.icon.as_deref()),
        (DeletedKind::Project, "Reporter", Some("📝"))
    );
    assert_eq!(
        item.folders,
        [
            format!("projects/{project}"),
            format!("pages/{weekly}"),
            format!("pages/{examples}"),
            format!("databases/{db}"),
            format!("pages/{row}")
        ]
    );

    a.engine.restore_deleted(&item.key).unwrap();
    assert!(a.ws.project_exists(&project));
    assert_eq!(a.ws.list_skills(&project).unwrap().len(), 1);
    assert_eq!(a.ws.skill_pages(&weekly).unwrap().len(), 1);
    assert_eq!(a.ws.read_notes(&project).unwrap().trim(), "- Be brief");
    assert_eq!(
        a.ws.project_databases(&project).unwrap(),
        std::slice::from_ref(&db)
    );
    assert!(a.ws.page_exists(&row));
    assert_eq!(titles(&a), [(DeletedKind::Skill, "monthly".to_string())]);
}

#[test]
fn a_folder_comes_back_with_its_pages() {
    let net = Net::new();
    let a = net.device("laptop");
    let sales = a.ws.create_folder("Sales").unwrap();
    let deals = a.ws.create_page("Deals", None).unwrap();
    a.ws.set_page_folder(&deals, Some(&sales)).unwrap();
    let acme = a.ws.create_page("Acme", Some(&deals)).unwrap();
    let stays = a.ws.create_page("Stays", None).unwrap();
    a.commit();

    for page in [&acme, &deals] {
        a.ws.delete_page(page).unwrap();
    }
    a.ws.delete_folder(&sales).unwrap();
    a.commit();

    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1, "{trash:#?}");
    let item = &trash[0];
    assert_eq!((item.kind, item.title.as_str()), (DeletedKind::Folder, "Sales"));
    assert_eq!(
        item.folders,
        [
            format!("folders/{sales}"),
            format!("pages/{deals}"),
            format!("pages/{acme}")
        ]
    );
    a.engine.restore_deleted(&item.key).unwrap();
    assert!(a.ws.folder_exists(&sales) && a.ws.page_exists(&deals) && a.ws.page_exists(&acme));
    assert!(a.ws.page_exists(&stays));
    assert!(titles(&a).is_empty());
}

#[test]
fn what_was_cleared_as_finished_stays_out_of_the_trash() {
    use docsync::database::{ColumnChange, ColumnType};

    let net = Net::new();
    let a = net.device("laptop");
    let project = a.ws.create_project("Email", "").unwrap();
    let db = a.ws.create_database("Drafts", &[]).unwrap();
    a.ws.set_database_project(&db, Some(&project)).unwrap();
    let status = a.ws.add_column(&db, "Status", ColumnType::Select).unwrap();
    let change = ColumnChange {
        options: Some(vec!["draft".into(), "sent".into()]),
        finished: Some(vec!["sent".into()]),
        ..ColumnChange::default()
    };
    a.ws.update_column(&db, &status, &change).unwrap();
    let mut cells = serde_json::Map::new();
    cells.insert(status.clone(), "sent".into());
    let sent = a.ws.add_row(&db, cells.clone()).unwrap();
    let other = a.ws.add_row(&db, cells).unwrap();
    a.sync();
    let b = net.device("phone");

    // A year on, the laptop clears both, while the phone changes one.
    let later = 400 * 24 * 60 * 60
        + std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs() as i64;
    assert_eq!(a.engine.clear_finished(later).unwrap().rows, 2);
    assert!(!a.ws.page_exists(&sent));
    assert!(titles(&a).is_empty(), "{:?}", titles(&a));
    b.ws.set_cell(&db, &other, &status, "draft".into()).unwrap();
    b.commit();

    settle(&[&a, &b]);
    assert_converged(&[&a, &b]);
    // The one changed meanwhile is back; the other stays cleared.
    assert!(a.ws.page_exists(&other) && !a.ws.page_exists(&sent));
    assert!(titles(&a).is_empty() && titles(&b).is_empty());
}
