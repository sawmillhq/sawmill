//! A folder remote's packs: copying one in, checking that one has fully
//! arrived, and combining several into one (sync-design.md, "Combining
//! packs").

use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use git2::{Indexer, Repository};

use super::super::CombinedPack;
use crate::{Error, Result};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

/// A folder in `repo`'s git folder for writing packs before they're copied
/// into a folder remote, removed when dropped.
pub(super) struct Staging(PathBuf);

impl Staging {
    pub(super) fn new(repo: &Repository) -> Result<Self> {
        let n = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
        let path = repo
            .path()
            .join(format!("docsync-pack-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&path).map_err(|source| Error::Io {
            path: path.clone(),
            source,
        })?;
        Ok(Self(path))
    }

    pub(super) fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Staging {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// Fails with [`Error::Network`]: `folder` couldn't be written.
pub(super) fn unwritable(folder: &Path) -> impl Fn(std::io::Error) -> Error + '_ {
    move |e| Error::Network(format!("couldn't write to {}: {e}", folder.display()))
}

/// Copy the pack `pack-<hash>` from `staging` into the folder remote's
/// `objects/pack/`: the `.pack` before its `.idx`, as git ignores an index
/// whose pack is missing but not the other way around. Each is renamed into
/// place from a temp file, and one already there is left as it is: a pack's
/// name is its checksum, so it holds the same bytes.
pub(super) fn install(staging: &Path, folder: &Path, hash: &str) -> Result<()> {
    let packs = folder.join("objects").join("pack");
    std::fs::create_dir_all(&packs).map_err(unwritable(folder))?;
    let n = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
    for ext in ["pack", "idx"] {
        let name = format!("pack-{hash}.{ext}");
        let target = packs.join(&name);
        if target.exists() {
            continue;
        }
        let temp = packs.join(format!("{name}.docsync-tmp-{}-{n}", std::process::id()));
        std::fs::copy(staging.join(&name), &temp).map_err(unwritable(folder))?;
        std::fs::rename(&temp, &target).map_err(unwritable(folder))?;
    }
    Ok(())
}

/// Index the folder remote's `pack` into `into`, reading every object and
/// checking the checksum. False when it can't be read in full, or holds something
/// other than its name says.
fn read_whole(folder: &Path, pack: &str, into: &Path) -> bool {
    let Some(hash) = pack.strip_prefix("pack-") else {
        return false;
    };
    let path = folder.join("objects").join("pack").join(format!("{pack}.pack"));
    let Ok(mut file) = File::open(&path) else {
        return false;
    };
    // Not `verify`: that checks every object a pack's objects point to is
    // in it too, and a publish's pack builds on the ones before. Reading
    // checks each object and the checksum all the same.
    let Ok(mut indexer) = Indexer::new(None, into, 0, false) else {
        return false;
    };
    if std::io::copy(&mut file, &mut indexer).is_err() {
        return false;
    }
    indexer.commit().is_ok_and(|name| name == hash)
}

/// A repository in `dir` holding only the folder remote's `packs` that read
/// in full, and which those were.
fn store_of(dir: &Path, folder: &Path, packs: &[String]) -> Result<(Repository, Vec<String>)> {
    let store = Repository::init_bare(dir)?;
    let store_packs = store.path().join("objects").join("pack");
    std::fs::create_dir_all(&store_packs).map_err(|source| Error::Io {
        path: store_packs.clone(),
        source,
    })?;
    let read: Vec<String> = packs
        .iter()
        .filter(|pack| read_whole(folder, pack, &store_packs))
        .cloned()
        .collect();
    // Opened again, to see the packs.
    Ok((Repository::open_bare(dir)?, read))
}

fn objects(store: &Repository) -> Result<Vec<git2::Oid>> {
    let mut objects = Vec::new();
    store.odb()?.foreach(|oid| {
        objects.push(*oid);
        true
    })?;
    Ok(objects)
}

pub(super) fn folder_packs_held(
    repo: &Repository,
    folder: &Path,
    pack: &str,
    packs: &[String],
) -> Result<Option<Vec<String>>> {
    let staging = Staging::new(repo)?;
    let (combined, read) = store_of(&staging.path().join("combined"), folder, &[pack.to_string()])?;
    if read.is_empty() {
        return Ok(None);
    }
    let odb = combined.odb()?;
    let mut held = Vec::new();
    for (n, other) in packs.iter().enumerate() {
        if other == pack {
            continue;
        }
        let (store, read) = store_of(
            &staging.path().join(format!("other-{n}")),
            folder,
            std::slice::from_ref(other),
        )?;
        if !read.is_empty() && objects(&store)?.into_iter().all(|oid| odb.exists(oid)) {
            held.push(other.clone());
        }
    }
    Ok(Some(held))
}

pub(super) fn combine_folder_packs(
    repo: &Repository,
    folder: &Path,
    packs: &[String],
) -> Result<Option<CombinedPack>> {
    let staging = Staging::new(repo)?;
    // What it has is exactly the objects of the packs that read in full.
    let (store, replaces) = store_of(&staging.path().join("store"), folder, packs)?;
    if replaces.len() < 2 {
        return Ok(None);
    }
    let mut builder = store.packbuilder()?;
    for oid in objects(&store)? {
        builder.insert_object(oid, None)?;
    }
    let out = staging.path().join("out");
    std::fs::create_dir_all(&out).map_err(|source| Error::Io {
        path: out.clone(),
        source,
    })?;
    builder.write(&out, 0)?;
    let hash = builder
        .name()?
        .ok_or_else(|| Error::Other("libgit2 wrote a pack without a name".into()))?
        .to_string();
    install(&out, folder, &hash)?;
    let name = format!("pack-{hash}");
    // Never one that is the combined pack itself, which would be deleted.
    let replaces = replaces.into_iter().filter(|pack| *pack != name).collect();
    Ok(Some(CombinedPack { name, replaces }))
}
