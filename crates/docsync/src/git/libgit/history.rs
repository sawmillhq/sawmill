//! Walking the history for the commits that touch some paths, as
//! `git log -- <paths>` does by default.

use std::collections::{BinaryHeap, HashSet};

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

pub(super) fn deletions(repo: &Repository, until: &Oid, pathspecs: &[&str]) -> Result<Vec<Deletion>> {
    let specs: Vec<Pathspec> = pathspecs.iter().map(|spec| Pathspec::parse(spec)).collect();
    let matches = |path: &str| specs.iter().any(|spec| spec.matches(path));
    // Every change to the paths in a commit, as (path, deleted blob).
    let changes = |tree: &Tree<'_>, parent: Option<&Tree<'_>>| -> Result<Vec<(String, Option<git2::Oid>)>> {
        let mut options = DiffOptions::new();
        if specs.iter().all(|spec| !spec.prefix().is_empty()) {
            for spec in &specs {
                options.pathspec(spec.prefix());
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
    let commits = walk(repo, None, until, |tree, parent| {
        Ok(!changes(tree, parent)?.is_empty())
    })?;
    let mut found = Vec::new();
    for commit in &commits {
        let parent = commit.parents().next().map(|p| p.tree()).transpose()?;
        let files: Vec<(String, Oid)> = changes(&commit.tree()?, parent.as_ref())?
            .into_iter()
            .filter_map(|(path, deleted)| Some((path, from_git2(deleted?))))
            .collect();
        if !files.is_empty() {
            let mut info = commit_info(commit);
            info.person_id = None;
            found.push(Deletion { commit: info, files });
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
}
