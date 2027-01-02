//! A project's code in the space ([`docsync::scripts`]): it syncs to every
//! device, and its runtime, large files and secrets stay where they are.

mod common;

use std::fs;

use common::{Device, Net, git_command};
use docsync::scripts::MAX_SCRIPT_FILE;

/// What `device` committed, by path.
fn committed(device: &Device) -> Vec<String> {
    let out = git_command()
        .current_dir(device.root())
        .args(["ls-tree", "-r", "--name-only", "HEAD"])
        .output()
        .unwrap();
    String::from_utf8(out.stdout)
        .unwrap()
        .lines()
        .map(String::from)
        .collect()
}

/// `from` commits and syncs, then `to` syncs.
fn pass_on(from: &Device, to: &Device) {
    from.commit();
    from.sync();
    to.sync();
}

#[test]
fn a_projects_code_syncs_and_what_stays_on_the_device_does() {
    let net = Net::new();
    let a = net.device("laptop");
    let b = net.device("desktop");
    let project = a.ws.create_project("Videos", "").unwrap();
    let scripts = a.ws.project_scripts_dir(&project).unwrap();
    let stats = scripts.join("stats");
    fs::create_dir_all(stats.join("node_modules/chart")).unwrap();
    fs::create_dir_all(stats.join(".venv/bin")).unwrap();
    fs::write(stats.join("main.py"), "print('views')\n").unwrap();
    fs::write(stats.join(".env.example"), "TOKEN=\n").unwrap();
    fs::write(stats.join(".env"), "TOKEN=abc\n").unwrap();
    fs::write(stats.join("node_modules/chart/index.js"), "x").unwrap();
    fs::write(stats.join(".venv/bin/python"), "x").unwrap();
    fs::write(stats.join("export.csv"), vec![b'x'; MAX_SCRIPT_FILE as usize + 1]).unwrap();
    pass_on(&a, &b);

    let top = format!("projects/{project}/scripts/stats");
    let on_b = b.files();
    assert_eq!(
        on_b.get(&format!("{top}/main.py")).map(Vec::as_slice),
        Some(&b"print('views')\n"[..])
    );
    assert!(on_b.contains_key(&format!("{top}/.env.example")));
    for kept in [
        ".env",
        "node_modules/chart/index.js",
        ".venv/bin/python",
        "export.csv",
    ] {
        assert!(
            !on_b.contains_key(&format!("{top}/{kept}")),
            "{kept} reached the other device"
        );
        assert!(
            !committed(&a).contains(&format!("{top}/{kept}")),
            "{kept} was committed"
        );
        assert!(stats.join(kept).exists(), "{kept} is gone from its own device");
    }

    // A script that gets a key in it keeps the version committed before.
    fs::write(
        stats.join("main.py"),
        "KEY = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789'\n",
    )
    .unwrap();
    pass_on(&a, &b);
    assert_eq!(b.file(&format!("{top}/main.py")).unwrap(), "print('views')\n");
    assert!(a.file(&format!("{top}/main.py")).unwrap().contains("ghp_"));

    // Taken out again, the change goes through.
    fs::write(stats.join("main.py"), "KEY = os.environ['KEY']\n").unwrap();
    pass_on(&a, &b);
    assert_eq!(
        b.file(&format!("{top}/main.py")).unwrap(),
        "KEY = os.environ['KEY']\n"
    );
}

#[test]
fn the_ignore_rules_keep_what_else_is_there() {
    let net = Net::new();
    let a = net.device("laptop");
    let exclude = a.root().join(".git/info/exclude");
    fs::write(&exclude, "# mine\n*.bak\n").unwrap();
    fs::write(a.root().join("notes.bak"), "x").unwrap();
    a.commit();
    a.commit();
    let rules = fs::read_to_string(&exclude).unwrap();
    assert!(rules.starts_with("# mine\n*.bak\n"));
    assert_eq!(rules.matches("node_modules").count(), 1);
    assert!(!committed(&a).contains(&"notes.bak".to_string()));
    assert!(committed(&a).contains(&".gitignore".to_string()));
}
