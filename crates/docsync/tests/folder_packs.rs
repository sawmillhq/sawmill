//! Combining a folder remote's packs, so they don't grow by one with every
//! publish; see "Combining packs" in docs/sync-design.md. The harness
//! combines once a folder has more than 4 packs.

mod common;

use std::path::PathBuf;
use std::time::Duration;

use common::{Device, Net};

/// The packs in `device`'s copy of the folder, by name.
fn packs(device: &Device) -> Vec<String> {
    let dir = folder(device).join("objects").join("pack");
    let mut names: Vec<String> = std::fs::read_dir(dir)
        .unwrap()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().to_string_lossy().into_owned();
            name.strip_suffix(".pack").map(str::to_string)
        })
        .collect();
    names.sort();
    names
}

/// The notes of combined packs waiting in `device`'s copy of the folder.
fn notes(device: &Device) -> usize {
    std::fs::read_dir(folder(device).join("docsync").join("combined"))
        .map_or(0, |entries| entries.flatten().count())
}

/// The combined pack of the one note waiting in `device`'s copy.
fn combined_pack(device: &Device) -> String {
    let dir = folder(device).join("docsync").join("combined");
    let entry = std::fs::read_dir(dir).unwrap().flatten().next().unwrap();
    let note: serde_json::Value = serde_json::from_slice(&std::fs::read(entry.path()).unwrap()).unwrap();
    note["pack"].as_str().unwrap().to_string()
}

fn folder(device: &Device) -> PathBuf {
    device.engine.folder_path().unwrap()
}

/// Write a new page on `device` and sync: one more pack in its copy.
fn publish(device: &Device, page: &str) {
    device.ws.create_page_with_id(page, page, None).unwrap();
    device.commit();
    assert!(device.sync().pushed, "{page}");
}

#[test]
fn packs_are_combined_once_there_are_too_many() {
    let net = Net::folder();
    let (a, b) = (net.device("a"), net.device("b"));
    net.settle(&[&a, &b]);
    for i in 0..6 {
        publish(&a, &format!("p{i}"));
    }
    assert_eq!(notes(&a), 1, "a combined its packs and left a note");

    net.settle(&[&a, &b]);
    assert_eq!(notes(&a), 0, "b deleted the packs it replaced");
    assert!(packs(&a).len() <= 4, "{:?}", packs(&a));
    assert_eq!(packs(&a), packs(&b));

    let c = net.device("c");
    net.settle(&[&a, &b, &c]);
    for i in 0..6 {
        assert!(c.ws.page_exists(&format!("p{i}")), "p{i}");
    }
}

#[test]
fn the_device_that_combined_leaves_deleting_to_another() {
    let net = Net::folder();
    let (a, b) = (net.device("a"), net.device("b"));
    net.settle(&[&a, &b]);
    for i in 0..6 {
        publish(&a, &format!("p{i}"));
    }
    let before = packs(&a);
    a.sync();
    a.sync();
    assert_eq!(packs(&a), before, "a only knows the pack is in its own copy");
    assert_eq!(notes(&a), 1);

    // b seeing the combined pack proves it reached the cloud service.
    net.cloud.as_ref().unwrap().settle();
    b.sync();
    assert_eq!(notes(&b), 0);
    assert!(packs(&b).len() < before.len());
}

#[test]
fn a_device_alone_deletes_once_the_grace_period_is_over() {
    let mut net = Net::folder();
    net.pack_grace = Duration::from_secs(3 * 24 * 60 * 60);
    let a = net.device("a");
    for i in 0..6 {
        publish(&a, &format!("p{i}"));
    }
    assert_eq!(notes(&a), 1);
    let before = packs(&a);

    net.clock.advance(2 * 24 * 60 * 60);
    a.sync();
    assert_eq!(packs(&a), before, "two days in, the old packs stay");

    net.clock.advance(24 * 60 * 60);
    a.sync();
    assert_eq!(notes(&a), 0);
    assert!(packs(&a).len() < before.len());

    let late = net.device("late");
    for i in 0..6 {
        assert!(late.ws.page_exists(&format!("p{i}")), "p{i}");
    }
}

#[test]
fn a_pack_whose_ref_has_not_arrived_keeps_its_objects() {
    let net = Net::folder();
    // No ref of b's ever reaches a's copy before the end.
    let (a, b) = (net.device("a"), net.device("b"));
    let cloud = net.cloud.as_ref().unwrap();

    // b's pack reaches a's copy, its ref doesn't.
    let before = packs(&b);
    publish(&b, "from-b");
    let from_b: Vec<String> = packs(&b).into_iter().filter(|p| !before.contains(p)).collect();
    assert_eq!(from_b.len(), 1);
    cloud.transfer(|copy, path, upload| {
        let pack = path.starts_with("objects/pack/pack-");
        pack && (upload && copy == "b" || !upload && copy == "a")
    });
    assert!(packs(&a).contains(&from_b[0]));

    // a has the folder to itself, as far as it knows, so it combines and
    // deletes right away, b's pack among them.
    for i in 0..6 {
        publish(&a, &format!("p{i}"));
    }
    a.sync();
    assert_eq!(notes(&a), 0);
    assert!(
        !packs(&a).contains(&from_b[0]),
        "b's pack was combined and deleted"
    );

    net.settle(&[&a, &b]);
    assert!(a.ws.page_exists("from-b"));
    let late = net.device("late");
    assert!(late.ws.page_exists("from-b"));
}

#[test]
fn a_device_that_is_behind_waits_for_the_combined_pack() {
    let net = Net::folder();
    let (a, b, c) = (net.device("a"), net.device("b"), net.device("c"));
    net.settle(&[&a, &b, &c]);
    let cloud = net.cloud.as_ref().unwrap();
    for i in 0..6 {
        publish(&a, &format!("p{i}"));
    }
    let combined = combined_pack(&a);

    // b gets it all and deletes the replaced packs; c gets everything but
    // the combined pack.
    cloud.transfer(|copy, _, upload| copy != "c" || upload);
    b.sync();
    assert_eq!(notes(&b), 0);
    cloud.transfer(|copy, path, upload| upload || copy != "c" || !path.contains(combined.as_str()));
    assert!(!packs(&c).contains(&combined));
    assert!(!c.sync().incomplete_devices.is_empty(), "a's ref waits");
    assert!(!c.ws.page_exists("p0"));

    net.settle(&[&a, &b, &c]);
    for i in 0..6 {
        assert!(c.ws.page_exists(&format!("p{i}")), "p{i}");
    }
}

#[test]
fn a_note_deletes_only_packs_whose_objects_are_kept() {
    let net = Net::folder();
    let a = net.device("a");
    publish(&a, "p0");
    publish(&a, "p1");
    let packs_before = packs(&a);
    let (kept, other) = (&packs_before[0], &packs_before[1]);
    let notes = folder(&a).join("docsync").join("combined");
    std::fs::create_dir_all(&notes).unwrap();
    // A note from elsewhere whose combined pack doesn't hold what it
    // replaces, and one that names a file outside the packs.
    let note = |name: &str, replaces: serde_json::Value| {
        let note = serde_json::json!({ "pack": kept, "replaces": replaces, "device": "other", "at": 0 });
        std::fs::write(notes.join(name), note.to_string()).unwrap();
    };
    note("other-1.json", serde_json::json!([other]));
    note("other-2.json", serde_json::json!(["../../HEAD"]));

    a.sync();
    assert_eq!(packs(&a), packs_before);
    assert!(folder(&a).join("HEAD").is_file());
    assert!(
        !notes.join("other-1.json").exists(),
        "done with: nothing it may delete"
    );
    assert!(notes.join("other-2.json").exists(), "not a note this reads");
}
