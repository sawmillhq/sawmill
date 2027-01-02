//! Ids name folders and files: anything that isn't an id is refused
//! wherever one becomes a path, whoever wrote it.

use std::fs;

use docsync::Workspace;
use docsync::layout::is_id;
use docsync::workspace::new_id;

const NOT_IDS: &[&str] = &["", ".", "..", "../../outside", "a/b", "a\\b", "C:", "a.b", "a b"];

#[test]
fn every_new_id_is_an_id() {
    for _ in 0..100 {
        assert!(is_id(&new_id()));
    }
}

#[test]
fn what_isnt_an_id_names_no_path() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path().join("workspace");
    let ws = Workspace::new(&root);
    // Each folder a bad id would be joined to exists, so `..` resolves.
    ws.create_page("Plans", None).unwrap();
    let db = ws.create_database("Tasks", &["Name"]).unwrap();
    let agent = ws.create_agent("Email", "").unwrap();
    let folder = ws.create_folder("Work").unwrap();
    for sub in ["runs", "inbox", "scripts"] {
        fs::create_dir_all(ws.agent_dir(&agent).unwrap().join(sub)).unwrap();
    }
    // What `../../outside` reaches from `pages/` or `databases/`.
    let outside = dir.path().join("outside");
    fs::create_dir_all(&outside).unwrap();
    for file in ["meta.json", "schema.json", "project.json", "folder.json"] {
        fs::write(outside.join(file), "{}").unwrap();
    }

    for &id in NOT_IDS {
        assert!(!is_id(id), "{id:?}");
        assert!(!ws.page_exists(id), "{id:?}");
        assert!(ws.read_page_meta(id).is_err(), "{id:?}");
        assert!(ws.page_assets_dir(id).is_err(), "{id:?}");
        assert!(ws.delete_page(id).is_err(), "{id:?}");
        assert!(!ws.database_exists(id), "{id:?}");
        assert!(ws.read_schema(id).is_err(), "{id:?}");
        assert!(ws.delete_database(id).is_err(), "{id:?}");
        assert!(!ws.agent_exists(id), "{id:?}");
        assert!(ws.agent_dir(id).is_err(), "{id:?}");
        assert!(ws.agent_device_dir(id).is_err(), "{id:?}");
        assert!(ws.agent_scripts_dir(id).is_err(), "{id:?}");
        assert!(ws.delete_agent(id).is_err(), "{id:?}");
        assert!(ws.read_run(&agent, id).is_err(), "{id:?}");
        assert!(ws.read_run(id, "run1").is_err(), "{id:?}");
        assert!(ws.read_item(&agent, id).is_err(), "{id:?}");
        assert!(ws.close_item(&agent, id, 0).is_err(), "{id:?}");
        assert!(!ws.folder_exists(id), "{id:?}");
        assert!(ws.delete_folder(id).is_err(), "{id:?}");
        assert!(ws.favorites(id).is_empty(), "{id:?}");
    }

    for file in ["meta.json", "schema.json", "project.json", "folder.json"] {
        assert!(outside.join(file).is_file(), "{file}");
    }
    assert!(ws.database_exists(&db));
    assert!(ws.agent_exists(&agent));
    assert!(ws.folder_exists(&folder));
}
