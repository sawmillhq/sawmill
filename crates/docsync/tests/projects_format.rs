//! Workspace format 7: what was an agent is a project, and the files say
//! so. A workspace in an older format is moved when it's opened
//! (`Workspace::move_agents_to_projects`). See "Workspace format" in
//! docs/sync-design.md.

mod common;

use std::fs;
use std::path::Path;

use common::{Device, Net};
use docsync::WORKSPACE_FORMAT;
use docsync::trash::DeletedKind;
use serde_json::{Value, json};

fn read(path: &Path) -> Value {
    serde_json::from_slice(&fs::read(path).unwrap()).unwrap()
}

fn write(path: &Path, value: &Value) {
    fs::write(path, serde_json::to_vec_pretty(value).unwrap()).unwrap();
}

/// Rename `new` to `old` in the JSON file at `path`, if it has it.
fn rename_field(path: &Path, new: &str, old: &str) {
    let mut value = read(path);
    let fields = value.as_object_mut().unwrap();
    if let Some(project) = fields.remove(new) {
        fields.insert(old.into(), project);
        write(path, &value);
    }
}

/// Make the workspace look like format 6 kept it: `agents/<id>/agent.json`
/// and `agent` in the pages and the databases.
fn write_format_6(device: &Device) {
    let root = device.root();
    fs::rename(root.join("projects"), root.join("agents")).unwrap();
    for entry in fs::read_dir(root.join("agents")).unwrap() {
        let dir = entry.unwrap().path();
        fs::rename(dir.join("project.json"), dir.join("agent.json")).unwrap();
    }
    for id in device.ws.list_pages().unwrap() {
        rename_field(&root.join(format!("pages/{id}/meta.json")), "project", "agent");
    }
    for id in device.ws.list_databases().unwrap() {
        rename_field(
            &root.join(format!("databases/{id}/schema.json")),
            "project",
            "agent",
        );
    }
    let path = root.join("workspace.json");
    let mut settings = read(&path);
    settings["format"] = json!(6);
    write(&path, &settings);
}

#[test]
fn opening_a_format_6_workspace_makes_its_agents_projects() {
    let net = Net::new();
    let a = net.device("a");
    let mail = a.ws.create_project("Mail", "Answers mail").unwrap();
    let other = a.ws.create_project("Other", "").unwrap();
    let reply = a.ws.create_skill(&mail, "Reply", "").unwrap();
    let db = a.ws.create_database("Drafts", &[]).unwrap();
    a.ws.set_database_project(&db, Some(&mail)).unwrap();
    let plans = a.ws.create_page("Plans", None).unwrap();
    a.commit();

    // As it was written while they were agents: a link to one, a path to
    // its scripts in a skill, in its notes and in its own code, and a path
    // that only looks like one.
    let root = a.root().to_path_buf();
    fs::write(
        root.join(format!("pages/{plans}/page.md")),
        format!("Ask [Mail](../../agents/{mail}/notes.md). Not agents/nobody/notes.md.\n"),
    )
    .unwrap();
    fs::write(
        root.join(format!("pages/{reply}/page.md")),
        format!("Run `agents/{mail}/scripts/send/main.py`.\n"),
    )
    .unwrap();
    let old = root.join(format!("projects/{mail}"));
    fs::write(
        old.join("notes.md"),
        format!("- Drafts go in agents/{mail}/assets/\n"),
    )
    .unwrap();
    fs::create_dir_all(old.join("scripts/send/.venv")).unwrap();
    fs::write(
        old.join("scripts/send/main.py"),
        format!("TEMPLATE = 'agents/{mail}/assets/reply.txt'\n"),
    )
    .unwrap();
    fs::write(
        old.join("scripts/send/.venv/pyvenv.cfg"),
        format!("home = agents/{mail}/\n"),
    )
    .unwrap();
    fs::create_dir_all(old.join("runs")).unwrap();
    fs::write(old.join("runs/r1.json"), "{}").unwrap();
    // This device's own, which never syncs.
    let device = root.join(format!(".docsync/projects/{mail}"));
    fs::create_dir_all(&device).unwrap();
    fs::write(device.join("device.json"), "{}").unwrap();
    fs::rename(root.join(".docsync/projects"), root.join(".docsync/agents")).unwrap();
    write_format_6(&a);
    a.commit();
    assert!(a.ws.list_projects().unwrap().is_empty());

    let a = net.reopen(a);
    assert!(!root.join("agents").exists() && !root.join(".docsync/agents").exists());
    let mut projects = a.ws.list_projects().unwrap();
    projects.sort();
    let mut made = vec![mail.clone(), other.clone()];
    made.sort();
    assert_eq!(projects, made);
    let project = a.ws.read_project(&mail).unwrap();
    assert_eq!(
        (project.name.as_str(), project.description.as_str()),
        ("Mail", "Answers mail")
    );
    let dir = a.ws.project_dir(&mail).unwrap();
    assert!(dir.join("project.json").is_file() && !dir.join("agent.json").exists());
    assert!(dir.join("runs/r1.json").is_file());
    assert!(
        a.ws.project_device_dir(&mail)
            .unwrap()
            .join("device.json")
            .is_file()
    );

    // The skill and the table name their project.
    let meta = a.ws.read_page_meta(&reply).unwrap();
    assert_eq!(meta["project"], mail.as_str());
    assert!(meta.get("agent").is_none());
    assert_eq!(a.ws.list_skills(&mail).unwrap().len(), 1);
    let schema = read(&root.join(format!("databases/{db}/schema.json")));
    assert_eq!(schema["project"], mail.as_str());
    assert!(schema.get("agent").is_none());
    assert_eq!(a.ws.project_databases(&mail).unwrap(), std::slice::from_ref(&db));

    // What named its folder follows, for the projects that are there.
    assert_eq!(
        a.ws.read_body(&plans).unwrap(),
        format!("Ask [Mail](../../projects/{mail}/notes.md). Not agents/nobody/notes.md.\n")
    );
    assert_eq!(
        a.ws.read_body(&reply).unwrap(),
        format!("Run `projects/{mail}/scripts/send/main.py`.\n")
    );
    assert_eq!(
        a.ws.read_notes(&mail).unwrap(),
        format!("- Drafts go in projects/{mail}/assets/\n")
    );
    assert_eq!(
        fs::read_to_string(dir.join("scripts/send/main.py")).unwrap(),
        format!("TEMPLATE = 'projects/{mail}/assets/reply.txt'\n")
    );
    // Its runtime is the device's own, and left as it is.
    assert_eq!(
        fs::read_to_string(dir.join("scripts/send/.venv/pyvenv.cfg")).unwrap(),
        format!("home = agents/{mail}/\n")
    );

    let head = a.engine.head().unwrap().unwrap();
    assert_eq!(a.engine.format_at(&head).unwrap(), WORKSPACE_FORMAT);
    // The move deleted nothing: the Trash is as empty as it was.
    assert!(a.engine.trash().unwrap().is_empty());
    // Nothing left to do.
    assert_eq!(a.ws.move_agents_to_projects().unwrap(), 0);

    // A file that comes back under `agents/` (a device still on the old
    // format changed it) takes the place of its copy.
    let back = root.join(format!("agents/{mail}"));
    fs::create_dir_all(&back).unwrap();
    fs::write(back.join("notes.md"), "- Newer\n").unwrap();
    assert!(a.ws.move_agents_to_projects().unwrap() > 0);
    assert_eq!(a.ws.read_notes(&mail).unwrap(), "- Newer\n");
    assert!(!root.join("agents").exists());
    assert!(dir.join("project.json").is_file());
}

#[test]
fn two_devices_that_open_a_format_6_workspace_agree() {
    let net = Net::new();
    let a = net.device("a");
    let mail = a.ws.create_project("Mail", "").unwrap();
    let reply = a.ws.create_skill(&mail, "Reply", "Write back.\n").unwrap();
    a.ws.add_note(&mail, "Be brief").unwrap();
    write_format_6(&a);
    a.sync();
    // `b` moves it as it takes the old format in, `a` as it opens, and
    // neither has seen the other's.
    let b = net.device("b");
    b.sync();
    let a = net.reopen(a);
    assert_ne!(a.engine.head().unwrap(), b.engine.head().unwrap());
    b.ws.add_note(&mail, "And kind").unwrap();
    common::settle(&[&a, &b]);
    common::assert_converged(&[&a, &b]);
    for device in [&a, &b] {
        assert_eq!(device.ws.list_projects().unwrap(), std::slice::from_ref(&mail));
        assert!(!device.root().join("agents").exists());
        assert_eq!(
            device.ws.read_page_meta(&reply).unwrap()["project"],
            mail.as_str()
        );
        assert_eq!(device.ws.read_notes(&mail).unwrap(), "- Be brief\n- And kind\n");
        assert!(device.engine.trash().unwrap().is_empty());
    }
}

#[test]
fn an_agent_deleted_in_format_6_comes_back_as_a_project() {
    let net = Net::new();
    let a = net.device("a");
    let mail = a.ws.create_project("Mail", "").unwrap();
    let kept = a.ws.create_project("Kept", "").unwrap();
    let reply = a.ws.create_skill(&mail, "Reply", "Write back.\n").unwrap();
    let db = a.ws.create_database("Drafts", &[]).unwrap();
    a.ws.set_database_project(&db, Some(&mail)).unwrap();
    a.ws.add_note(&mail, "Be brief").unwrap();
    write_format_6(&a);
    a.commit();
    // Deleted as the app did it then.
    let root = a.root().to_path_buf();
    fs::remove_dir_all(root.join(format!("agents/{mail}"))).unwrap();
    fs::remove_dir_all(root.join(format!("pages/{reply}"))).unwrap();
    fs::remove_dir_all(root.join(format!("databases/{db}"))).unwrap();
    a.commit();

    let a = net.reopen(a);
    assert_eq!(a.ws.list_projects().unwrap(), std::slice::from_ref(&kept));
    // Only what was deleted: the project that was moved isn't.
    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1, "{trash:#?}");
    assert_eq!(
        (trash[0].kind, trash[0].title.as_str()),
        (DeletedKind::Project, "Mail")
    );
    assert_eq!(
        trash[0].folders,
        [
            format!("agents/{mail}"),
            format!("pages/{reply}"),
            format!("databases/{db}")
        ]
    );

    a.engine.restore_deleted(&trash[0].key).unwrap();
    a.commit();
    assert!(!root.join("agents").exists());
    assert!(a.ws.project_dir(&mail).unwrap().join("project.json").is_file());
    assert_eq!(a.ws.read_notes(&mail).unwrap(), "- Be brief\n");
    assert_eq!(a.ws.read_page_meta(&reply).unwrap()["project"], mail.as_str());
    assert_eq!(a.ws.list_skills(&mail).unwrap().len(), 1);
    assert_eq!(a.ws.project_databases(&mail).unwrap(), std::slice::from_ref(&db));
    assert!(a.engine.trash().unwrap().is_empty());

    // Deleted again, as a project: one item, and the old one stays gone.
    a.ws.delete_project(&mail).unwrap();
    a.commit();
    let trash = a.engine.trash().unwrap();
    assert_eq!(trash.len(), 1, "{trash:#?}");
    assert_eq!(trash[0].folders[0], format!("projects/{mail}"));
}
