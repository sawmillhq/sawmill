//! What reaches a remote: fetch, push, listing its refs, and publishing to
//! a folder remote.

use std::cell::Cell;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use git2::{
    AutotagOption, Cred, CredentialType, Direction, ErrorCode, FetchOptions, ProxyOptions, PushOptions,
    Remote, RemoteCallbacks, Repository, RepositoryOpenFlags,
};

use super::super::{Oid, PushResult};
use super::{LibGit, from_git2, to_git2};
use crate::{Error, Result};

static TEMP_COUNTER: AtomicU64 = AtomicU64::new(0);

impl LibGit {
    /// Callbacks that answer a remote's request for credentials once from
    /// [`LibGit::with_credentials`]: libgit2 asks again after a refusal,
    /// and the same answer would only be refused again.
    fn callbacks<'a>(&'a self, asked: &'a Cell<bool>) -> RemoteCallbacks<'a> {
        let mut callbacks = RemoteCallbacks::new();
        callbacks.credentials(move |url, _user, allowed| {
            if !allowed.contains(CredentialType::USER_PASS_PLAINTEXT) {
                return Err(git2::Error::from_str(&format!(
                    "authentication required: {url} needs credentials this app can't give"
                )));
            }
            if asked.replace(true) {
                return Err(git2::Error::from_str(&format!("authentication failed for {url}")));
            }
            match self.credentials.as_ref().and_then(|source| source(url)) {
                Some((user, password)) => Cred::userpass_plaintext(&user, &password),
                None => Err(git2::Error::from_str(&format!(
                    "authentication required: not signed in for {url}"
                ))),
            }
        });
        callbacks
    }

    pub(super) fn fetch_branch(&self, repo: &Repository, remote: &str, branch: &str) -> Result<Option<Oid>> {
        let tracking = format!("refs/remotes/{remote}/{branch}");
        let wanted = format!("refs/heads/{branch}");
        let refspec = format!("+{wanted}:{tracking}");
        let asked = Cell::new(false);
        let mut remote = find_remote(repo, remote)?;
        if let Some(folder) = local_folder(&remote) {
            return fetch_from_folder(repo, &folder, &wanted, &tracking);
        }
        let mut options = FetchOptions::new();
        options
            .remote_callbacks(self.callbacks(&asked))
            .proxy_options(proxy())
            .download_tags(AutotagOption::None)
            .update_fetchhead(false);
        remote
            .fetch(&[refspec.as_str()], Some(&mut options), None)
            .map_err(network)?;
        // A branch the remote doesn't have is fetched without complaint:
        // its list of refs, kept from the fetch, says whether there is one.
        let has_branch = remote
            .list()
            .map_err(network)?
            .iter()
            .any(|head| head.name() == wanted);
        if !has_branch {
            return Ok(None);
        }
        Ok(repo.refname_to_id(&tracking).ok().map(from_git2))
    }

    pub(super) fn push_commit(
        &self,
        repo: &Repository,
        remote: &str,
        commit: &Oid,
        branch: &str,
    ) -> Result<PushResult> {
        let refspec = format!("{commit}:refs/heads/{branch}");
        let refused: Cell<Option<String>> = Cell::new(None);
        let asked = Cell::new(false);
        let mut callbacks = self.callbacks(&asked);
        callbacks.push_update_reference(|_, status| {
            if let Some(reason) = status {
                refused.set(Some(reason.to_string()));
            }
            Ok(())
        });
        let mut options = PushOptions::new();
        options.remote_callbacks(callbacks).proxy_options(proxy());
        let mut remote = find_remote(repo, remote)?;
        match remote.push(&[refspec.as_str()], Some(&mut options)) {
            Ok(()) => {}
            // libgit2 refuses on its own when the remote has moved on.
            Err(e) if e.code() == ErrorCode::NotFastForward => {
                return Ok(PushResult::Rejected(e.message().to_string()));
            }
            Err(e) => return Err(network(e)),
        }
        Ok(match refused.take() {
            Some(reason) => PushResult::Rejected(reason),
            None => PushResult::Pushed,
        })
    }

    pub(super) fn list_remote_refs(
        &self,
        repo: &Repository,
        remote: &str,
        prefix: &str,
    ) -> Result<Vec<(String, Oid)>> {
        let asked = Cell::new(false);
        let mut remote = find_remote(repo, remote)?;
        if let Some(folder) = local_folder(&remote) {
            return folder_refs(&folder, prefix);
        }
        let connection = remote
            .connect_auth(Direction::Fetch, Some(self.callbacks(&asked)), Some(proxy()))
            .map_err(network)?;
        let mut refs: Vec<(String, Oid)> = connection
            .list()
            .map_err(network)?
            .iter()
            .filter(|head| head.name().starts_with(prefix) && !head.name().ends_with("^{}"))
            .map(|head| (head.name().to_string(), from_git2(head.oid())))
            .collect();
        refs.sort();
        Ok(refs)
    }
}

/// Write one pack of what `commit` has and `exclude` hasn't, then `refname`
/// pointing at it, into the bare repository at `folder` (see
/// [`GitBackend::publish_to_folder`](super::super::GitBackend::publish_to_folder)).
pub(super) fn publish_to_folder(
    repo: &Repository,
    folder: &Path,
    commit: &Oid,
    exclude: Option<&Oid>,
    refname: &str,
) -> Result<()> {
    let unreachable =
        |e: std::io::Error| Error::Network(format!("couldn't write to {}: {e}", folder.display()));
    if !folder.join("objects").is_dir() {
        return Err(Error::Network(format!(
            "{} isn't there or isn't a workspace folder",
            folder.display()
        )));
    }
    let n = TEMP_COUNTER.fetch_add(1, Ordering::SeqCst);
    let staging = repo
        .path()
        .join(format!("docsync-pack-{}-{n}", std::process::id()));
    std::fs::create_dir_all(&staging).map_err(|source| Error::Io {
        path: staging.clone(),
        source,
    })?;
    let result = (|| {
        let mut walk = repo.revwalk()?;
        walk.push(to_git2(commit)?)?;
        if let Some(exclude) = exclude {
            walk.hide(to_git2(exclude)?)?;
        }
        let mut pack = repo.packbuilder()?;
        pack.insert_walk(&mut walk)?;
        if pack.object_count() > 0 {
            pack.write(&staging, 0)?;
            let hash = pack
                .name()?
                .ok_or_else(|| Error::Other("libgit2 wrote a pack without a name".into()))?
                .to_string();
            let packs = folder.join("objects").join("pack");
            std::fs::create_dir_all(&packs).map_err(unreachable)?;
            // The pack before its index: git ignores an index whose pack
            // is missing, but not the other way around.
            for ext in ["pack", "idx"] {
                let name = format!("pack-{hash}.{ext}");
                let target = packs.join(&name);
                if target.exists() {
                    continue;
                }
                let temp = packs.join(format!("{name}.docsync-tmp-{n}"));
                std::fs::copy(staging.join(&name), &temp).map_err(unreachable)?;
                std::fs::rename(&temp, &target).map_err(unreachable)?;
            }
        }
        let ref_path = folder.join(refname);
        if let Some(dir) = ref_path.parent() {
            std::fs::create_dir_all(dir).map_err(unreachable)?;
        }
        // Not next to the ref, where git would read it as another ref.
        let temp = folder.join(format!("docsync-ref-{}-{n}.tmp", std::process::id()));
        std::fs::write(&temp, format!("{commit}\n")).map_err(unreachable)?;
        std::fs::rename(&temp, &ref_path).map_err(unreachable)?;
        Ok(())
    })();
    let _ = std::fs::remove_dir_all(&staging);
    result
}

/// The folder a remote is, when it's one on this device. Those are read
/// directly rather than through libgit2's transport, which refuses to list
/// any ref when one of them points at objects that haven't arrived yet (a
/// folder synced by a cloud service fills in any order).
fn local_folder(remote: &Remote<'_>) -> Option<PathBuf> {
    let url = remote.url().ok()?;
    let path = Path::new(url.strip_prefix("file://").unwrap_or(url));
    path.is_absolute().then(|| path.to_path_buf())
}

fn open_folder(folder: &Path) -> Result<Repository> {
    Repository::open_ext(
        folder,
        RepositoryOpenFlags::NO_SEARCH | RepositoryOpenFlags::BARE,
        std::iter::empty::<&str>(),
    )
    .map_err(network)
}

fn folder_refs(folder: &Path, prefix: &str) -> Result<Vec<(String, Oid)>> {
    let source = open_folder(folder)?;
    let mut refs = Vec::new();
    for reference in source.references_glob(&format!("{prefix}*")).map_err(network)? {
        let reference = reference.map_err(network)?;
        let (Ok(name), Some(target)) = (reference.name(), reference.target()) else {
            continue;
        };
        if name.starts_with(prefix) {
            refs.push((name.to_string(), from_git2(target)));
        }
    }
    refs.sort();
    Ok(refs)
}

/// Fetch `wanted` from the folder remote at `folder` into `tracking`: one
/// pack of what it has that this repository's refs don't, written straight
/// into this repository. Fails with [`Error::Network`] while any object it
/// needs hasn't arrived in the folder.
fn fetch_from_folder(repo: &Repository, folder: &Path, wanted: &str, tracking: &str) -> Result<Option<Oid>> {
    let source = open_folder(folder)?;
    let tip = match source.refname_to_id(wanted) {
        Ok(tip) => tip,
        Err(e) if e.code() == ErrorCode::NotFound => return Ok(None),
        Err(e) => return Err(network(e)),
    };
    let incomplete = |e: git2::Error| {
        Error::Network(format!(
            "{wanted} in {} isn't complete yet: {}",
            folder.display(),
            e.message()
        ))
    };
    let mut walk = source.revwalk()?;
    walk.push(tip).map_err(incomplete)?;
    let theirs = source.odb()?;
    for reference in repo.references()? {
        if let Some(ours) = reference?.target()
            && theirs.exists(ours)
        {
            walk.hide(ours).map_err(incomplete)?;
        }
    }
    let mut pack = source.packbuilder()?;
    pack.insert_walk(&mut walk).map_err(incomplete)?;
    if pack.object_count() > 0 {
        pack.write(&repo.path().join("objects").join("pack"), 0)
            .map_err(incomplete)?;
    }
    repo.reference(tracking, tip, true, "docsync: fetch")?;
    Ok(Some(from_git2(tip)))
}

/// The remote named `name`, or one for a URL or path given in its place.
fn find_remote<'r>(repo: &'r Repository, name: &str) -> Result<Remote<'r>> {
    match repo.find_remote(name) {
        Ok(remote) => Ok(remote),
        Err(e) if e.code() == ErrorCode::NotFound && name.contains(['/', '\\', ':']) => {
            repo.remote_anonymous(name).map_err(network)
        }
        Err(e) => Err(network(e)),
    }
}

/// The system's proxy settings, as the environment gives them.
fn proxy<'a>() -> ProxyOptions<'a> {
    let mut proxy = ProxyOptions::new();
    proxy.auto();
    proxy
}

/// A failure to reach a remote. [`super::super::is_access_denied`] reads
/// the message.
fn network(e: git2::Error) -> Error {
    Error::Network(e.message().to_string())
}
