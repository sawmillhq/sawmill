//! The [`GitBackend`] operations on libgit2.

use std::collections::BTreeMap;
use std::path::Path;

use git2::build::{CheckoutBuilder, TreeUpdateBuilder};
use git2::{
    ErrorCode, FileMode, IndexAddOption, MergeFileInput, MergeFileOptions, MergeOptions, ObjectType,
    Repository, RepositoryInitOptions, Signature as GitSignature, StatusOptions, Time, TreeWalkMode,
    TreeWalkResult,
};

use super::super::{
    BlobRef, CombinedPack, CommitInfo, ConflictEntry, Deletion, GitBackend, MergeTreeResult, Oid, PushResult,
    Signature, TextMerge, TreeEdit, TreeEntry,
};
use super::{
    LibGit, from_git2, history, is_within, keep_symlinks_off, mode_string, packs, to_git2, transfer,
};
use crate::{Error, Result};

/// The stage bits of an index entry's flags.
const STAGE_MASK: u16 = 0x3000;

impl GitBackend for LibGit {
    fn version(&self) -> Result<String> {
        let (major, minor, patch) = git2::Version::get().libgit2_version();
        Ok(format!("libgit2 {major}.{minor}.{patch}"))
    }

    fn init(&self, dir: &Path, branch: &str) -> Result<()> {
        self.traced("init", || {
            let mut options = RepositoryInitOptions::new();
            options
                .initial_head(branch)?
                .mkpath(true)
                .external_template(false);
            let repo = Repository::init_opts(dir, &options)?;
            keep_symlinks_off(&repo)
        })
    }

    fn set_remote_url(&self, repo: &Path, remote: &str, url: &str) -> Result<()> {
        self.with_repo("set the remote", repo, |repo| {
            match repo.find_remote(remote) {
                Ok(_) => repo.remote_set_url(remote, url)?,
                Err(e) if e.code() == ErrorCode::NotFound => {
                    repo.remote(remote, url)?;
                }
                Err(e) => return Err(e.into()),
            }
            Ok(())
        })
    }

    fn head_ref(&self, repo: &Path) -> Result<Option<String>> {
        self.with_repo("read HEAD", repo, |repo| {
            let head = repo.find_reference("HEAD")?;
            Ok(head.symbolic_target()?.map(str::to_string))
        })
    }

    fn resolve(&self, repo: &Path, rev: &str) -> Result<Option<Oid>> {
        // A revision that isn't there, or no repository, is "not found".
        Ok(self
            .with_repo(&format!("resolve {rev}"), repo, |repo| {
                Ok(repo.revparse_single(rev)?.id())
            })
            .ok()
            .map(from_git2))
    }

    fn has_changes(&self, repo: &Path) -> Result<bool> {
        self.with_repo("read the status", repo, |repo| {
            let mut options = StatusOptions::new();
            options
                .include_untracked(true)
                .recurse_untracked_dirs(true)
                .exclude_submodules(true)
                // Only read: libgit2 would refresh the index's file times
                // otherwise, and this runs outside the sync lock.
                .update_index(false);
            Ok(!repo.statuses(Some(&mut options))?.is_empty())
        })
    }

    fn stage_all(&self, repo: &Path) -> Result<()> {
        self.with_repo("stage all", repo, |repo| {
            let mut index = repo.index()?;
            index.add_all(["*"], IndexAddOption::DEFAULT, None)?;
            index.update_all(["*"], None)?;
            index.write()?;
            Ok(())
        })
    }

    fn unstage(&self, repo: &Path, paths: &[String]) -> Result<()> {
        self.with_repo("unstage", repo, |repo| {
            let head = match repo.head() {
                Ok(head) => Some(head.peel(ObjectType::Commit)?),
                Err(e) if e.code() == ErrorCode::UnbornBranch => None,
                Err(e) => return Err(e.into()),
            };
            repo.reset_default(head.as_ref(), paths)?;
            Ok(())
        })
    }

    fn write_index_tree(&self, repo: &Path) -> Result<Oid> {
        self.with_repo("write the index", repo, |repo| {
            Ok(from_git2(repo.index()?.write_tree()?))
        })
    }

    fn commit_tree(
        &self,
        repo: &Path,
        tree: &Oid,
        parents: &[Oid],
        message: &str,
        author: &Signature,
        committer: &Signature,
    ) -> Result<Oid> {
        self.with_repo("commit", repo, |repo| {
            let tree = repo.find_tree(to_git2(tree)?)?;
            let parents = parents
                .iter()
                .map(|parent| Ok(repo.find_commit(to_git2(parent)?)?))
                .collect::<Result<Vec<_>>>()?;
            let parents: Vec<&git2::Commit<'_>> = parents.iter().collect();
            let sign = |s: &Signature| GitSignature::new(&s.name, &s.email, &Time::new(s.time, 0));
            let commit = repo.commit(None, &sign(author)?, &sign(committer)?, message, &tree, &parents)?;
            Ok(from_git2(commit))
        })
    }

    fn update_ref(&self, repo: &Path, refname: &str, new: &Oid, expected_old: Option<&Oid>) -> Result<()> {
        self.with_repo(&format!("update {refname}"), repo, |repo| {
            let new = to_git2(new)?;
            match expected_old {
                Some(old) => repo.reference_matching(refname, new, true, to_git2(old)?, "docsync")?,
                None => repo.reference(refname, new, true, "docsync")?,
            };
            Ok(())
        })
    }

    fn checkout(&self, repo: &Path, from: &Oid, to: &Oid) -> Result<()> {
        self.with_repo("check out", repo, |repo| {
            // libgit2 compares the files with HEAD's tree, which is `from`
            // wherever the engine checks out.
            let head = match repo.head() {
                Ok(head) => Some(head.peel_to_tree()?.id()),
                Err(e) if e.code() == ErrorCode::UnbornBranch => None,
                Err(e) => return Err(e.into()),
            };
            let from = repo.find_object(to_git2(from)?, None)?.peel_to_tree()?;
            let empty = from.is_empty() && head.is_none();
            if head != Some(from.id()) && !empty {
                return Err(Error::InvalidState(format!(
                    "can only check out from HEAD, not {}",
                    from.id()
                )));
            }
            let to = repo.find_object(to_git2(to)?, None)?.peel(ObjectType::Tree)?;
            let mut options = CheckoutBuilder::new();
            options.safe();
            match repo.checkout_tree(&to, Some(&mut options)) {
                Ok(()) => Ok(()),
                Err(e) if e.code() == ErrorCode::Conflict => {
                    Err(Error::WorkingTreeChanged(e.message().to_string()))
                }
                Err(e) => Err(e.into()),
            }
        })
    }

    fn fetch(&self, repo: &Path, remote: &str, branch: &str) -> Result<Option<Oid>> {
        self.with_repo(&format!("fetch {remote} {branch}"), repo, |repo| {
            self.fetch_branch(repo, remote, branch)
        })
    }

    fn push(&self, repo: &Path, remote: &str, commit: &Oid, branch: &str) -> Result<PushResult> {
        self.with_repo(&format!("push {remote} {branch}"), repo, |repo| {
            self.push_commit(repo, remote, commit, branch)
        })
    }

    fn init_folder_remote(&self, dir: &Path) -> Result<()> {
        self.traced("make a folder remote", || {
            let mut options = RepositoryInitOptions::new();
            options
                .bare(true)
                .initial_head("main")?
                .mkpath(true)
                .external_template(false);
            let repo = Repository::init_opts(dir, &options)?;
            // Devices only ever add files here: packs that never change and
            // one ref each. Nothing may repack, prune or pack refs, since
            // that rewrites files other devices write or read through the
            // cloud.
            let mut config = repo.config()?;
            config.set_i32("gc.auto", 0)?;
            config.set_i32("gc.autoPackLimit", 0)?;
            config.set_bool("gc.packRefs", false)?;
            config.set_bool("receive.autogc", false)?;
            config.set_bool("core.logAllRefUpdates", false)?;
            Ok(())
        })
    }

    fn remote_url(&self, repo: &Path, remote: &str) -> Result<Option<String>> {
        self.with_repo("read the remote", repo, |repo| match repo.find_remote(remote) {
            Ok(found) => Ok(Some(found.url()?.to_string())),
            Err(e) if matches!(e.code(), ErrorCode::NotFound | ErrorCode::InvalidSpec) => Ok(None),
            Err(e) => Err(e.into()),
        })
    }

    fn remote_refs(&self, repo: &Path, remote: &str, prefix: &str) -> Result<Vec<(String, Oid)>> {
        self.with_repo(&format!("list {remote} {prefix}"), repo, |repo| {
            self.list_remote_refs(repo, remote, prefix)
        })
    }

    fn publish_to_folder(
        &self,
        repo: &Path,
        folder: &Path,
        commit: &Oid,
        exclude: Option<&Oid>,
        refname: &str,
    ) -> Result<()> {
        self.with_repo(&format!("publish {refname}"), repo, |repo| {
            transfer::publish_to_folder(repo, folder, commit, exclude, refname)
        })
    }

    fn combine_folder_packs(
        &self,
        repo: &Path,
        folder: &Path,
        packs: &[String],
    ) -> Result<Option<CombinedPack>> {
        self.with_repo("combine the folder's packs", repo, |repo| {
            packs::combine_folder_packs(repo, folder, packs)
        })
    }

    fn folder_packs_held(
        &self,
        repo: &Path,
        folder: &Path,
        pack: &str,
        packs: &[String],
    ) -> Result<Option<Vec<String>>> {
        self.with_repo(&format!("read {pack}"), repo, |repo| {
            packs::folder_packs_held(repo, folder, pack, packs)
        })
    }

    fn is_ancestor(&self, repo: &Path, ancestor: &Oid, descendant: &Oid) -> Result<bool> {
        self.with_repo("compare histories", repo, |repo| {
            let (ancestor, descendant) = (to_git2(ancestor)?, to_git2(descendant)?);
            Ok(ancestor == descendant || repo.graph_descendant_of(descendant, ancestor)?)
        })
    }

    fn merge_base(&self, repo: &Path, a: &Oid, b: &Oid) -> Result<Option<Oid>> {
        self.with_repo("find the merge base", repo, |repo| {
            match repo.merge_base(to_git2(a)?, to_git2(b)?) {
                Ok(base) => Ok(Some(from_git2(base))),
                Err(e) if e.code() == ErrorCode::NotFound => Ok(None),
                Err(e) => Err(e.into()),
            }
        })
    }

    fn merge_bases(&self, repo: &Path, a: &Oid, b: &Oid) -> Result<Vec<Oid>> {
        self.with_repo("find the merge bases", repo, |repo| {
            match repo.merge_bases(to_git2(a)?, to_git2(b)?) {
                Ok(bases) => Ok(bases.iter().copied().map(from_git2).collect()),
                Err(e) if e.code() == ErrorCode::NotFound => Ok(Vec::new()),
                Err(e) => Err(e.into()),
            }
        })
    }

    fn root_commits(&self, repo: &Path, commit: &Oid) -> Result<Vec<(Oid, String)>> {
        self.with_repo("find the first commits", repo, |repo| {
            let mut walk = repo.revwalk()?;
            walk.push(to_git2(commit)?)?;
            let mut roots = Vec::new();
            for id in walk {
                let commit = repo.find_commit(id?)?;
                if commit.parent_count() == 0 {
                    let message = String::from_utf8_lossy(commit.message_bytes()).into_owned();
                    roots.push((from_git2(commit.id()), message));
                }
            }
            Ok(roots)
        })
    }

    fn merge_trees(&self, repo: &Path, ours: &Oid, theirs: &Oid) -> Result<MergeTreeResult> {
        self.with_repo("merge", repo, |repo| {
            let ours = repo.find_commit(to_git2(ours)?)?;
            let theirs = repo.find_commit(to_git2(theirs)?)?;
            let mut options = MergeOptions::new();
            options.find_renames(false);
            let mut index = repo.merge_commits(&ours, &theirs, Some(&options))?;

            let blob = |entry: &Option<git2::IndexEntry>| {
                entry.as_ref().map(|entry| BlobRef {
                    mode: mode_string(entry.mode),
                    oid: from_git2(entry.id),
                })
            };
            let mut conflicts = BTreeMap::new();
            let mut kept = Vec::new();
            for conflict in index.conflicts()? {
                let conflict = conflict?;
                let Some(any) = [&conflict.our, &conflict.their, &conflict.ancestor]
                    .into_iter()
                    .flatten()
                    .next()
                else {
                    continue;
                };
                let path = String::from_utf8_lossy(&any.path).into_owned();
                let entry = ConflictEntry {
                    path: path.clone(),
                    base: blob(&conflict.ancestor),
                    ours: blob(&conflict.our),
                    theirs: blob(&conflict.their),
                };
                // The tree holds our version, or theirs where we deleted it;
                // the engine replaces it anyway.
                if let Some(kept_entry) = conflict.our.or(conflict.their) {
                    kept.push(kept_entry);
                }
                conflicts.insert(path, entry);
            }
            for path in conflicts.keys() {
                index.conflict_remove(Path::new(path))?;
            }
            for mut entry in kept {
                entry.flags &= !STAGE_MASK;
                index.add(&entry)?;
            }
            Ok(MergeTreeResult {
                tree: from_git2(index.write_tree_to(repo)?),
                conflicts: conflicts.into_values().collect(),
            })
        })
    }

    fn merge_text(
        &self,
        repo: &Path,
        base: &Oid,
        ours: &Oid,
        theirs: &Oid,
        labels: [&str; 3],
        marker_size: usize,
    ) -> Result<TextMerge> {
        self.with_repo("merge text", repo, |repo| {
            let [base, ours, theirs] = [base, ours, theirs]
                .map(|oid| -> Result<git2::Blob<'_>> { Ok(repo.find_blob(to_git2(oid)?)?) });
            let (base, ours, theirs) = (base?, ours?, theirs?);
            fn input<'a>(blob: &'a git2::Blob<'_>) -> MergeFileInput<'a> {
                let mut input = MergeFileInput::new();
                input.content(blob.content());
                input
            }
            let mut options = MergeFileOptions::new();
            options
                .our_label(labels[0])?
                .ancestor_label(labels[1])?
                .their_label(labels[2])?
                .marker_size(u16::try_from(marker_size).unwrap_or(u16::MAX))
                // As `git merge-file` merges.
                .simplify_alnum(true);
            let merged = git2::merge_file(&input(&base), &input(&ours), &input(&theirs), Some(&mut options))?;
            let content = merged.content().to_vec();
            let conflicts = if merged.is_automergeable() {
                0
            } else {
                count_conflicts(&content, marker_size).max(1)
            };
            Ok(TextMerge { content, conflicts })
        })
    }

    fn read_blob(&self, repo: &Path, oid: &Oid) -> Result<Vec<u8>> {
        self.with_repo("read a file", repo, |repo| {
            Ok(repo.find_blob(to_git2(oid)?)?.content().to_vec())
        })
    }

    fn write_blob(&self, repo: &Path, data: &[u8]) -> Result<Oid> {
        self.with_repo("write a file", repo, |repo| Ok(from_git2(repo.blob(data)?)))
    }

    fn list_tree(&self, repo: &Path, treeish: &Oid, prefix: Option<&str>) -> Result<Vec<TreeEntry>> {
        self.with_repo("list files", repo, |repo| {
            let tree = repo.find_object(to_git2(treeish)?, None)?.peel_to_tree()?;
            let mut entries = Vec::new();
            let mut failed = None;
            tree.walk(TreeWalkMode::PreOrder, |folder, entry| {
                // Into a folder only on the way to the prefix, or inside it.
                let path = format!("{folder}{}", entry.name().unwrap_or_default());
                let wanted = prefix.is_none_or(|prefix| is_within(&path, prefix) || is_within(prefix, &path));
                if !wanted {
                    return TreeWalkResult::Skip;
                }
                if entry.kind() == Some(ObjectType::Blob)
                    && prefix.is_none_or(|prefix| is_within(&path, prefix))
                {
                    match entry.name() {
                        Ok(_) => entries.push(TreeEntry {
                            mode: mode_string(entry.filemode() as u32),
                            oid: from_git2(entry.id()),
                            path,
                        }),
                        Err(_) => {
                            failed = Some(Error::InvalidData {
                                path,
                                message: "a file name that isn't UTF-8".into(),
                            });
                            return TreeWalkResult::Abort;
                        }
                    }
                }
                TreeWalkResult::Ok
            })
            .or_else(|e| if failed.is_some() { Ok(()) } else { Err(e) })?;
            match failed {
                Some(e) => Err(e),
                None => Ok(entries),
            }
        })
    }

    fn changed_paths(&self, repo: &Path, from: &Oid, to: &Oid) -> Result<Vec<String>> {
        self.with_repo("compare trees", repo, |repo| {
            let tree = |oid: &Oid| -> Result<git2::Tree<'_>> {
                Ok(repo.find_object(to_git2(oid)?, None)?.peel_to_tree()?)
            };
            let diff = repo.diff_tree_to_tree(Some(&tree(from)?), Some(&tree(to)?), None)?;
            Ok(diff
                .deltas()
                .filter_map(|delta| {
                    let file = delta.new_file().path().or_else(|| delta.old_file().path())?;
                    Some(file.to_string_lossy().into_owned())
                })
                .collect())
        })
    }

    fn edit_tree(&self, repo: &Path, base: &Oid, edits: &[TreeEdit]) -> Result<Oid> {
        self.with_repo("edit a tree", repo, |repo| {
            let base = repo.find_object(to_git2(base)?, None)?.peel_to_tree()?;
            let mut update = TreeUpdateBuilder::new();
            for edit in edits {
                match edit {
                    TreeEdit::Upsert { path, mode, oid } => {
                        update.upsert(path.as_str(), to_git2(oid)?, file_mode(mode)?)?;
                    }
                    // Removing what isn't there is nothing to do.
                    TreeEdit::Remove { path } => {
                        if base.get_path(Path::new(path)).is_ok() {
                            update.remove(path.as_str())?;
                        }
                    }
                }
            }
            Ok(from_git2(update.create_updated(repo, &base)?))
        })
    }

    fn path_history(
        &self,
        repo: &Path,
        since: Option<&Oid>,
        until: &Oid,
        path: &str,
    ) -> Result<Vec<CommitInfo>> {
        self.with_repo(&format!("history of {path}"), repo, |repo| {
            history::path_history(repo, since, until, path)
        })
    }

    fn deletions(&self, repo: &Path, until: &Oid, pathspecs: &[&str]) -> Result<Vec<Deletion>> {
        self.with_repo("find deletions", repo, |repo| {
            history::deletions(repo, until, pathspecs)
        })
    }

    fn read_blobs(&self, repo: &Path, oids: &[Oid]) -> Result<Vec<Vec<u8>>> {
        self.with_repo("read files", repo, |repo| {
            oids.iter()
                .map(|oid| Ok(repo.find_blob(to_git2(oid)?)?.content().to_vec()))
                .collect()
        })
    }
}

fn file_mode(mode: &str) -> Result<FileMode> {
    Ok(match mode {
        "100644" => FileMode::Blob,
        "100755" => FileMode::BlobExecutable,
        "120000" => FileMode::Link,
        "040000" | "40000" => FileMode::Tree,
        "160000" => FileMode::Commit,
        other => return Err(Error::InvalidState(format!("unknown file mode {other}"))),
    })
}

/// How many conflicts a merged text has: its lines that open one.
fn count_conflicts(content: &[u8], marker_size: usize) -> u32 {
    let marker = vec![b'<'; marker_size];
    content
        .split(|b| *b == b'\n')
        .filter(|line| {
            line.starts_with(&marker) && matches!(line.get(marker_size), None | Some(b' ') | Some(b'\r'))
        })
        .count() as u32
}
