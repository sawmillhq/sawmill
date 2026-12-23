//! Walking the history for the commits that touch some paths, as
//! `git log -- <paths>` does by default.

use std::collections::{BinaryHeap, HashMap, HashSet};

use git2::{Commit, Delta, DiffOptions, Repository, Tree};

use super::super::{CommitInfo, Deletion};
use super::{from_git2, is_within, to_git2};
use crate::Result;
use crate::git::Oid;

/// The non-merge commits reachable from `until` but not from `since` for
/// which `touches(tree, parent's tree)` holds, newest first.
///
/// Like git's default history simplification, a merge that kept a path as
/// one of its parents had it (`touches` false for that parent) is followed
/// to that parent only: what the other side did there didn't survive.
fn walk<'r>(
    repo: &'r Repository,
    since: Option<&Oid>,
    until: &Oid,
    mut touches: impl FnMut(&Tree<'_>, Option<&Tree<'_>>) -> Result<bool>,
) -> Result<Vec<Commit<'r>>> {
    let mut reachable = repo.revwalk()?;
    reachable.push(to_git2(until)?)?;
    if let Some(since) = since {
        reachable.hide(to_git2(since)?)?;
    }
    let allowed: HashSet<git2::Oid> = reachable.collect::<Result<_, _>>()?;

    let mut found = Vec::new();
    let mut seen = HashSet::new();
    // Newest first, by commit time, as git log shows them.
    let mut queue = BinaryHeap::new();
    let start = repo.find_commit(to_git2(until)?)?;
    queue.push((start.time().seconds(), start.id()));
    while let Some((_, id)) = queue.pop() {
        if !allowed.contains(&id) || !seen.insert(id) {
            continue;
        }
        let commit = repo.find_commit(id)?;
        let tree = commit.tree()?;
        let parents: Vec<Commit<'_>> = commit.parents().collect();
        let mut follow = |parent: &Commit<'_>| queue.push((parent.time().seconds(), parent.id()));
        match parents.as_slice() {
            [] => {
                if touches(&tree, None)? {
                    found.push(commit);
                }
            }
            [parent] => {
                if touches(&tree, Some(&parent.tree()?))? {
                    found.push(commit.clone());
                }
                follow(parent);
            }
            merge => {
                let mut same = None;
                for parent in merge {
                    if !touches(&tree, Some(&parent.tree()?))? {
                        same = Some(parent);
                        break;
                    }
                }
                match same {
                    Some(parent) => follow(parent),
                    None => merge.iter().for_each(&mut follow),
                }
            }
        }
    }
    Ok(found)
}

pub(super) fn path_history(
    repo: &Repository,
    since: Option<&Oid>,
    until: &Oid,
    path: &str,
) -> Result<Vec<CommitInfo>> {
    let at = |tree: &Tree<'_>| tree.get_path(std::path::Path::new(path)).ok().map(|e| e.id());
    let commits = walk(repo, since, until, |tree, parent| {
        Ok(at(tree) != parent.and_then(at))
    })?;
    Ok(commits.iter().map(commit_info).collect())
}

/// A commit's tree and its first parent's, if any.
type Trees = (git2::Oid, Option<git2::Oid>);

pub(super) fn deletions(repo: &Repository, until: &Oid, pathspecs: &[&str]) -> Result<Vec<Deletion>> {
    let specs: Vec<Pathspec> = pathspecs.iter().map(|spec| Pathspec::parse(spec)).collect();
    let matches = |path: &str| specs.iter().any(|spec| spec.matches(path));
    // Every change to the paths in a commit, as (path, deleted blob).
    let changes = |tree: &Tree<'_>, parent: Option<&Tree<'_>>| -> Result<Vec<(String, Option<git2::Oid>)>> {
        let mut options = DiffOptions::new();
        if specs.iter().all(|spec| !spec.prefix().is_empty()) {
            for spec in &specs {
                options.pathspec(spec.prefix())?;
            }
        }
        let diff = repo.diff_tree_to_tree(parent, Some(tree), Some(&mut options))?;
        Ok(diff
            .deltas()
            .filter_map(|delta| {
                let file = match delta.status() {
                    Delta::Deleted => delta.old_file(),
                    _ => delta.new_file(),
                };
                let path = file.path()?.to_str()?.to_string();
                matches(&path).then(|| (path, (delta.status() == Delta::Deleted).then(|| file.id())))
            })
            .collect())
    };
    // The files each pair of trees deleted, recorded while walking, so no
    // commit is diffed twice.
    let mut deleted: HashMap<Trees, Vec<(String, Oid)>> = HashMap::new();
    let commits = walk(repo, None, until, |tree, parent| {
        let changes = changes(tree, parent)?;
        let files: Vec<(String, Oid)> = changes
            .iter()
            .filter_map(|(path, deleted)| Some((path.clone(), from_git2((*deleted)?))))
            .collect();
        if !files.is_empty() {
            deleted.insert((tree.id(), parent.map(Tree::id)), files);
        }
        Ok(!changes.is_empty())
    })?;
    let mut found = Vec::new();
    for commit in &commits {
        let parent = commit.parents().next().map(|p| p.tree_id());
        // Not taken out: a page deleted, restored and deleted again gives
        // two commits with the same trees.
        if let Some(files) = deleted.get(&(commit.tree_id(), parent)) {
            let mut info = commit_info(commit);
            info.person_id = None;
            found.push(Deletion {
                commit: info,
                files: files.clone(),
            });
        }
    }
    Ok(found)
}

fn commit_info(commit: &Commit<'_>) -> CommitInfo {
    let author = commit.author();
    let committer = commit.committer();
    let text = |value: &[u8]| String::from_utf8_lossy(value).into_owned();
    let person_id = commit.message().ok().and_then(|message| {
        let trailers = git2::message_trailers_strs(message).ok()?;
        // The first, if a commit somehow has several.
        trailers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(crate::PERSON_ID_TRAILER))
            .map(|(_, value)| value.trim().to_string())
            .filter(|id| !id.is_empty())
    });
    CommitInfo {
        oid: from_git2(commit.id()),
        time: commit.time().seconds(),
        author: text(author.name_bytes()),
        author_email: text(author.email_bytes()),
        person_id,
        committer: text(committer.name_bytes()),
        committer_email: text(committer.email_bytes()),
        summary: commit.summary_bytes().map(text).unwrap_or_default(),
    }
}

/// A pathspec as git reads it: a path (a file, or a folder and everything
/// in it), or with `:(glob)` a pattern where `*` stays within one folder
/// and `**` crosses them.
enum Pathspec {
    Path(String),
    Glob(String),
}

impl Pathspec {
    fn parse(spec: &str) -> Self {
        match spec.strip_prefix(":(glob)") {
            Some(glob) => Pathspec::Glob(glob.to_string()),
            None => Pathspec::Path(spec.trim_end_matches('/').to_string()),
        }
    }

    fn matches(&self, path: &str) -> bool {
        match self {
            Pathspec::Path(prefix) => is_within(path, prefix),
            Pathspec::Glob(glob) => glob_matches(glob.as_bytes(), path.as_bytes()),
        }
    }

    /// The folder every match is in, to limit libgit2's diff to it.
    fn prefix(&self) -> &str {
        match self {
            Pathspec::Path(path) => path,
            Pathspec::Glob(glob) => {
                let literal = &glob[..glob.find(['*', '?', '[']).unwrap_or(glob.len())];
                &literal[..literal.rfind('/').unwrap_or(0)]
            }
        }
    }
}

fn glob_matches(glob: &[u8], path: &[u8]) -> bool {
    match glob {
        [] => path.is_empty(),
        [b'*', b'*', b'/', rest @ ..] => {
            glob_matches(rest, path)
                || path
                    .iter()
                    .enumerate()
                    .any(|(i, c)| *c == b'/' && glob_matches(rest, &path[i + 1..]))
        }
        [b'*', b'*'] => true,
        [b'*', rest @ ..] => (0..=path.len())
            .take_while(|&i| i == 0 || path[i - 1] != b'/')
            .any(|i| glob_matches(rest, &path[i..])),
        [b'?', rest @ ..] => matches!(path, [c, tail @ ..] if *c != b'/' && glob_matches(rest, tail)),
        [c, rest @ ..] => matches!(path, [p, tail @ ..] if p == c && glob_matches(rest, tail)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn globs_match_as_git_reads_them() {
        let glob = |g: &str, p: &str| Pathspec::parse(&format!(":(glob){g}")).matches(p);
        assert!(glob("pages/*/meta.json", "pages/abc/meta.json"));
        assert!(!glob("pages/*/meta.json", "pages/abc/def/meta.json"));
        assert!(!glob("pages/*/meta.json", "pages/abc/meta.jsonx"));
        assert!(glob("agents/*/skills/*/SKILL.md", "agents/a/skills/b/SKILL.md"));
        assert!(glob("a/**/b.md", "a/b.md"));
        assert!(glob("a/**/b.md", "a/x/y/b.md"));
        assert!(Pathspec::parse("pages/abc").matches("pages/abc/meta.json"));
        assert!(!Pathspec::parse("pages/abc").matches("pages/abcd/meta.json"));
        assert_eq!(Pathspec::parse(":(glob)pages/*/meta.json").prefix(), "pages");
        assert_eq!(Pathspec::parse(":(glob)*.md").prefix(), "");
    }

    #[test]
    fn a_file_deleted_twice_the_same_way_is_two_deletions() {
        let dir = tempfile::tempdir().unwrap();
        let repo = Repository::init(dir.path()).unwrap();
        let blob = repo.blob(b"{}").unwrap();
        let tree = |with_page: bool| {
            let mut page = repo.treebuilder(None).unwrap();
            page.insert("meta.json", blob, 0o100644).unwrap();
            let page = page.write().unwrap();
            let mut pages = repo.treebuilder(None).unwrap();
            pages.insert("other", page, 0o040000).unwrap();
            if with_page {
                pages.insert("page", page, 0o040000).unwrap();
            }
            let pages = pages.write().unwrap();
            let mut root = repo.treebuilder(None).unwrap();
            root.insert("pages", pages, 0o040000).unwrap();
            repo.find_tree(root.write().unwrap()).unwrap()
        };
        let person = git2::Signature::new("A", "a@example.com", &git2::Time::new(1, 0)).unwrap();
        let mut head: Option<git2::Oid> = None;
        // Made, deleted, put back as it was, deleted again: the two
        // deletions have the same trees.
        for with_page in [true, false, true, false] {
            let parents: Vec<Commit<'_>> = head.iter().map(|id| repo.find_commit(*id).unwrap()).collect();
            let parents: Vec<&Commit<'_>> = parents.iter().collect();
            head = Some(
                repo.commit(None, &person, &person, "Change", &tree(with_page), &parents)
                    .unwrap(),
            );
        }
        let found = deletions(&repo, &from_git2(head.unwrap()), &["pages/page"]).unwrap();
        assert_eq!(found.len(), 2, "{found:#?}");
        for deletion in &found {
            assert_eq!(
                deletion.files,
                [("pages/page/meta.json".to_string(), from_git2(blob))]
            );
        }
    }
}
