//! The [`GitBackend`] operations, each done with one or more `git` commands
//! run by [`CliGit`].

use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::Ordering;

use super::super::{
    BlobRef, CommitInfo, ConflictEntry, Deletion, GitBackend, MergeTreeResult, Oid, PushResult, Signature,
    TextMerge, TreeEdit, TreeEntry,
};
use super::{CliGit, TEMP_COUNTER, fs_create_dir, git_error, is_within, nul_records, path_str, stderr_of};
use crate::{Error, Result};

impl GitBackend for CliGit {
    fn version(&self) -> Result<String> {
        let out = self.run(None, &["--version"], None, &[])?;
        let text = String::from_utf8_lossy(&out);
        Ok(text.trim().trim_start_matches("git version ").to_string())
    }

    fn init(&self, dir: &Path, branch: &str) -> Result<()> {
        self.run(None, &["init", "-q", "-b", branch, path_str(dir)?], None, &[])?;
        Ok(())
    }

    fn set_remote_url(&self, repo: &Path, remote: &str, url: &str) -> Result<()> {
        let existing = self.exec(Some(repo), &["remote", "get-url", remote], None, &[])?;
        let action = if existing.status.success() {
            "set-url"
        } else {
            "add"
        };
        self.run(Some(repo), &["remote", action, remote, url], None, &[])?;
        Ok(())
    }

    fn head_ref(&self, repo: &Path) -> Result<Option<String>> {
        let args = ["symbolic-ref", "-q", "HEAD"];
        let out = self.exec(Some(repo), &args, None, &[])?;
        match out.status.code() {
            Some(0) => Ok(Some(String::from_utf8_lossy(&out.stdout).trim().to_string())),
            Some(1) => Ok(None),
            _ => Err(git_error(&args, &out)),
        }
    }

    fn resolve(&self, repo: &Path, rev: &str) -> Result<Option<Oid>> {
        let out = self.exec(
            Some(repo),
            &["rev-parse", "--verify", "-q", "--end-of-options", rev],
            None,
            &[],
        )?;
        if out.status.success() {
            Ok(Some(Oid::new(String::from_utf8_lossy(&out.stdout).trim())))
        } else {
            Ok(None)
        }
    }

    fn stage_all(&self, repo: &Path) -> Result<()> {
        self.run(Some(repo), &["add", "-A"], None, &[])?;
        Ok(())
    }

    fn unstage(&self, repo: &Path, paths: &[String]) -> Result<()> {
        let mut args = vec!["reset", "-q", "HEAD", "--"];
        args.extend(paths.iter().map(String::as_str));
        self.run(Some(repo), &args, None, &[])?;
        Ok(())
    }

    fn write_index_tree(&self, repo: &Path) -> Result<Oid> {
        Ok(Oid::new(self.run_str(repo, &["write-tree"])?))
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
        let mut args = vec!["commit-tree", tree.as_str()];
        for parent in parents {
            args.push("-p");
            args.push(parent.as_str());
        }
        let date = format!("@{} +0000", author.time);
        let committed = format!("@{} +0000", committer.time);
        let env = [
            ("GIT_AUTHOR_NAME", author.name.as_str()),
            ("GIT_AUTHOR_EMAIL", author.email.as_str()),
            ("GIT_AUTHOR_DATE", date.as_str()),
            ("GIT_COMMITTER_NAME", committer.name.as_str()),
            ("GIT_COMMITTER_EMAIL", committer.email.as_str()),
            ("GIT_COMMITTER_DATE", committed.as_str()),
        ];
        let out = self.run(Some(repo), &args, Some(message.as_bytes()), &env)?;
        Ok(Oid::new(String::from_utf8_lossy(&out).trim()))
    }

    fn update_ref(&self, repo: &Path, refname: &str, new: &Oid, expected_old: Option<&Oid>) -> Result<()> {
        let mut args = vec!["update-ref", "-m", "docsync", refname, new.as_str()];
        if let Some(old) = expected_old {
            args.push(old.as_str());
        }
        self.run(Some(repo), &args, None, &[])?;
        Ok(())
    }

    fn checkout(&self, repo: &Path, from: &Oid, to: &Oid) -> Result<()> {
        // Refresh stat information so unchanged files are not reported dirty.
        self.exec(Some(repo), &["update-index", "-q", "--refresh"], None, &[])?;
        let args = ["read-tree", "-m", "-u", from.as_str(), to.as_str()];
        let out = self.exec(Some(repo), &args, None, &[])?;
        if out.status.success() {
            return Ok(());
        }
        let stderr = stderr_of(&out);
        if stderr.contains("not uptodate")
            || stderr.contains("would be overwritten")
            || stderr.contains("would be lost")
        {
            Err(Error::WorkingTreeChanged(stderr))
        } else {
            Err(git_error(&args, &out))
        }
    }

    fn fetch(&self, repo: &Path, remote: &str, branch: &str) -> Result<Option<Oid>> {
        let tracking = format!("refs/remotes/{remote}/{branch}");
        let refspec = format!("+refs/heads/{branch}:{tracking}");
        let out = self.exec(
            Some(repo),
            &[
                "fetch",
                "-q",
                "--no-tags",
                "--no-recurse-submodules",
                remote,
                &refspec,
            ],
            None,
            &[],
        )?;
        if out.status.success() {
            return self.resolve(repo, &tracking);
        }
        let stderr = stderr_of(&out);
        if stderr.contains("couldn't find remote ref") {
            Ok(None)
        } else {
            Err(Error::Network(stderr))
        }
    }

    fn push(&self, repo: &Path, remote: &str, commit: &Oid, branch: &str) -> Result<PushResult> {
        let target = format!("refs/heads/{branch}");
        let refspec = format!("{commit}:{target}");
        let out = self.exec(
            Some(repo),
            &["push", "--porcelain", "--no-verify", remote, &refspec],
            None,
            &[],
        )?;
        let stdout = String::from_utf8_lossy(&out.stdout);
        // Porcelain lines look like "<flag>\t<from>:<to>\t<summary>".
        for line in stdout.lines() {
            let fields: Vec<&str> = line.split('\t').collect();
            if fields.len() >= 3 && fields[1].ends_with(&format!(":{target}")) {
                return Ok(if fields[0] == "!" {
                    PushResult::Rejected(fields[2..].join(" "))
                } else {
                    PushResult::Pushed
                });
            }
        }
        if out.status.success() {
            Ok(PushResult::Pushed)
        } else {
            Err(Error::Network(stderr_of(&out)))
        }
    }

    fn init_folder_remote(&self, dir: &Path) -> Result<()> {
        self.run(
            None,
            &["init", "-q", "--bare", "-b", "main", path_str(dir)?],
            None,
            &[],
        )?;
        // Devices only ever add files here: packs that never change and one
        // ref each. Nothing may repack, prune or pack refs, since that
        // rewrites files other devices write or read through the cloud.
        for (key, value) in [
            ("gc.auto", "0"),
            ("gc.autoPackLimit", "0"),
            ("gc.packRefs", "false"),
            ("receive.autogc", "false"),
            ("core.logAllRefUpdates", "false"),
        ] {
            self.run(Some(dir), &["config", key, value], None, &[])?;
        }
        Ok(())
    }

    fn remote_url(&self, repo: &Path, remote: &str) -> Result<Option<String>> {
        let out = self.exec(Some(repo), &["remote", "get-url", remote], None, &[])?;
        Ok(out
            .status
            .success()
            .then(|| String::from_utf8_lossy(&out.stdout).trim().to_string()))
    }

    fn remote_refs(&self, repo: &Path, remote: &str, prefix: &str) -> Result<Vec<(String, Oid)>> {
        let pattern = format!("{prefix}*");
        let out = self.exec(Some(repo), &["ls-remote", "--refs", remote, &pattern], None, &[])?;
        if !out.status.success() {
            return Err(Error::Network(stderr_of(&out)));
        }
        let mut refs: Vec<(String, Oid)> = String::from_utf8_lossy(&out.stdout)
            .lines()
            .filter_map(|line| {
                let (oid, name) = line.split_once('\t')?;
                name.starts_with(prefix)
                    .then(|| (name.to_string(), Oid::new(oid)))
            })
            .collect();
        refs.sort();
        Ok(refs)
    }

    fn publish_to_folder(
        &self,
        repo: &Path,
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
            .join(".git")
            .join(format!("docsync-pack-{}-{n}", std::process::id()));
        fs_create_dir(&staging)?;
        let result = (|| {
            let mut revs = format!("{commit}\n");
            if let Some(exclude) = exclude {
                revs.push_str(&format!("^{exclude}\n"));
            }
            let base = staging.join("pack");
            let out = self.run(
                Some(repo),
                &[
                    "-c",
                    "pack.writeReverseIndex=false",
                    "pack-objects",
                    "--revs",
                    "-q",
                    path_str(&base)?,
                ],
                Some(revs.as_bytes()),
                &[],
            )?;
            let hash = String::from_utf8_lossy(&out).trim().to_string();
            if !hash.is_empty() {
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
                    std::fs::copy(staging.join(format!("pack-{hash}.{ext}")), &temp).map_err(unreachable)?;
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

    fn is_ancestor(&self, repo: &Path, ancestor: &Oid, descendant: &Oid) -> Result<bool> {
        let args = [
            "merge-base",
            "--is-ancestor",
            ancestor.as_str(),
            descendant.as_str(),
        ];
        let out = self.exec(Some(repo), &args, None, &[])?;
        match out.status.code() {
            Some(0) => Ok(true),
            Some(1) => Ok(false),
            _ => Err(git_error(&args, &out)),
        }
    }

    fn merge_base(&self, repo: &Path, a: &Oid, b: &Oid) -> Result<Option<Oid>> {
        let args = ["merge-base", a.as_str(), b.as_str()];
        let out = self.exec(Some(repo), &args, None, &[])?;
        match out.status.code() {
            Some(0) => Ok(Some(Oid::new(String::from_utf8_lossy(&out.stdout).trim()))),
            Some(1) => Ok(None),
            _ => Err(git_error(&args, &out)),
        }
    }

    fn root_commits(&self, repo: &Path, commit: &Oid) -> Result<Vec<(Oid, String)>> {
        let args = ["log", "--max-parents=0", "--format=%H%x00%B%x1e", commit.as_str()];
        let out = String::from_utf8_lossy(&self.run(Some(repo), &args, None, &[])?).into_owned();
        Ok(out
            .split('\x1e')
            .filter_map(|record| record.trim_start().split_once('\0'))
            .map(|(oid, message)| (Oid::new(oid), message.to_string()))
            .collect())
    }

    fn merge_trees(&self, repo: &Path, ours: &Oid, theirs: &Oid) -> Result<MergeTreeResult> {
        let args = [
            "merge-tree",
            "--write-tree",
            "-z",
            "--no-messages",
            "--allow-unrelated-histories",
            ours.as_str(),
            theirs.as_str(),
        ];
        let out = self.exec(Some(repo), &args, None, &[])?;
        if !matches!(out.status.code(), Some(0) | Some(1)) {
            return Err(git_error(&args, &out));
        }
        let mut records = nul_records(&out.stdout);
        let tree = Oid::new(records.next().ok_or_else(|| git_error(&args, &out))?);
        let mut conflicts: BTreeMap<String, ConflictEntry> = BTreeMap::new();
        for record in records {
            // "<mode> <oid> <stage>\t<path>"
            let (meta, path) = record
                .split_once('\t')
                .ok_or_else(|| Error::Other(format!("unexpected merge-tree output: {record}")))?;
            let mut meta = meta.split(' ');
            let (Some(mode), Some(oid), Some(stage)) = (meta.next(), meta.next(), meta.next()) else {
                return Err(Error::Other(format!("unexpected merge-tree output: {record}")));
            };
            let blob = Some(BlobRef {
                mode: mode.to_string(),
                oid: Oid::new(oid),
            });
            let entry = conflicts
                .entry(path.to_string())
                .or_insert_with(|| ConflictEntry {
                    path: path.to_string(),
                    base: None,
                    ours: None,
                    theirs: None,
                });
            match stage {
                "1" => entry.base = blob,
                "2" => entry.ours = blob,
                "3" => entry.theirs = blob,
                other => return Err(Error::Other(format!("unexpected merge stage {other}"))),
            }
        }
        Ok(MergeTreeResult {
            tree,
            conflicts: conflicts.into_values().collect(),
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
        let marker = format!("--marker-size={marker_size}");
        let args = [
            "merge-file",
            "-p",
            "--object-id",
            &marker,
            "-L",
            labels[0],
            "-L",
            labels[1],
            "-L",
            labels[2],
            ours.as_str(),
            base.as_str(),
            theirs.as_str(),
        ];
        let out = self.exec(Some(repo), &args, None, &[])?;
        // Exit code is the number of conflicts; >127 signals an error.
        match out.status.code() {
            Some(code @ 0..=127) => Ok(TextMerge {
                content: out.stdout,
                conflicts: code as u32,
            }),
            _ => Err(git_error(&args, &out)),
        }
    }

    fn read_blob(&self, repo: &Path, oid: &Oid) -> Result<Vec<u8>> {
        self.run(Some(repo), &["cat-file", "blob", oid.as_str()], None, &[])
    }

    fn write_blob(&self, repo: &Path, data: &[u8]) -> Result<Oid> {
        let out = self.run(
            Some(repo),
            &["hash-object", "-w", "--no-filters", "--stdin"],
            Some(data),
            &[],
        )?;
        Ok(Oid::new(String::from_utf8_lossy(&out).trim()))
    }

    fn list_tree(&self, repo: &Path, treeish: &Oid, prefix: Option<&str>) -> Result<Vec<TreeEntry>> {
        let mut args = vec!["ls-tree", "-r", "-z", "--full-tree", treeish.as_str()];
        if let Some(prefix) = prefix {
            args.push("--");
            args.push(prefix);
        }
        let out = self.run(Some(repo), &args, None, &[])?;
        let mut entries = Vec::new();
        for record in nul_records(&out) {
            // "<mode> <type> <oid>\t<path>"
            let Some((meta, path)) = record.split_once('\t') else {
                continue;
            };
            let fields: Vec<&str> = meta.split(' ').collect();
            if fields.len() != 3 || fields[1] != "blob" {
                continue;
            }
            if prefix.is_some_and(|prefix| !is_within(path, prefix)) {
                continue;
            }
            entries.push(TreeEntry {
                mode: fields[0].to_string(),
                oid: Oid::new(fields[2]),
                path: path.to_string(),
            });
        }
        Ok(entries)
    }

    fn changed_paths(&self, repo: &Path, from: &Oid, to: &Oid) -> Result<Vec<String>> {
        let out = self.run(
            Some(repo),
            &[
                "diff-tree",
                "-r",
                "-z",
                "--name-only",
                "--no-renames",
                "--no-commit-id",
                from.as_str(),
                to.as_str(),
            ],
            None,
            &[],
        )?;
        Ok(nul_records(&out).collect())
    }

    fn edit_tree(&self, repo: &Path, base: &Oid, edits: &[TreeEdit]) -> Result<Oid> {
        let index = repo.join(".git").join(format!(
            "docsync-index-{}-{}",
            std::process::id(),
            TEMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        let index_str = path_str(&index)?.to_string();
        let env = [("GIT_INDEX_FILE", index_str.as_str())];
        let zero = "0".repeat(base.as_str().len());

        let mut input = Vec::new();
        for edit in edits {
            match edit {
                TreeEdit::Upsert { path, mode, oid } => {
                    input.extend_from_slice(format!("{mode} {oid}\t{path}").as_bytes())
                }
                TreeEdit::Remove { path } => input.extend_from_slice(format!("0 {zero}\t{path}").as_bytes()),
            }
            input.push(0);
        }

        let result = (|| {
            self.run(Some(repo), &["read-tree", base.as_str()], None, &env)?;
            self.run(
                Some(repo),
                &["update-index", "-z", "--index-info"],
                Some(&input),
                &env,
            )?;
            let out = self.run(Some(repo), &["write-tree"], None, &env)?;
            Ok(Oid::new(String::from_utf8_lossy(&out).trim()))
        })();
        let _ = std::fs::remove_file(&index);
        result
    }

    fn path_history(
        &self,
        repo: &Path,
        since: Option<&Oid>,
        until: &Oid,
        path: &str,
    ) -> Result<Vec<CommitInfo>> {
        let range = match since {
            Some(since) => format!("{since}..{until}"),
            None => until.to_string(),
        };
        let out = self.run(
            Some(repo),
            &[
                "log",
                "--no-merges",
                // A record separator at the end: a trailer could hold a newline.
                &format!(
                    "--format=%H%x00%ct%x00%an%x00%ae%x00%cn%x00%ce%x00%(trailers:key={},valueonly,separator=%x2C)%x1e",
                    crate::PERSON_ID_TRAILER
                ),
                &range,
                "--",
                path,
            ],
            None,
            &[],
        )?;
        let text = String::from_utf8_lossy(&out);
        Ok(text
            .split('\x1e')
            .map(|record| record.trim_start_matches(['\n', '\r']))
            .filter(|record| !record.is_empty())
            .filter_map(|line| {
                let mut parts = line.split('\0');
                let oid = parts.next()?;
                let time = parts.next()?.parse().ok()?;
                let mut name = || parts.next().unwrap_or("").to_string();
                Some(CommitInfo {
                    oid: Oid::new(oid),
                    time,
                    author: name(),
                    author_email: name(),
                    committer: name(),
                    committer_email: name(),
                    // The first, if a commit somehow has several.
                    person_id: parts
                        .next()
                        .and_then(|ids| ids.split(',').next())
                        .map(str::trim)
                        .filter(|id| !id.is_empty())
                        .map(String::from),
                })
            })
            .collect())
    }

    fn deletions(&self, repo: &Path, until: &Oid, pathspecs: &[&str]) -> Result<Vec<Deletion>> {
        let mut args = vec![
            "log",
            "--no-merges",
            "--no-renames",
            "--diff-filter=D",
            "--raw",
            "--no-abbrev",
            "-z",
            // A record separator first, then the fields; git ends them with
            // a NUL, and the files follow.
            "--format=%x1e%H%x00%ct%x00%an%x00%ae%x00%cn%x00%ce",
            until.as_str(),
            "--",
        ];
        args.extend_from_slice(pathspecs);
        let out = self.run(Some(repo), &args, None, &[])?;
        let text = String::from_utf8_lossy(&out);
        Ok(text
            .split('\x1e')
            .filter_map(|record| {
                let mut parts = record.split('\0');
                let oid = parts.next()?;
                let time = parts.next()?.parse().ok()?;
                let mut name = || parts.next().unwrap_or("").to_string();
                let commit = CommitInfo {
                    oid: Oid::new(oid),
                    time,
                    author: name(),
                    author_email: name(),
                    committer: name(),
                    committer_email: name(),
                    person_id: None,
                };
                // ":<mode> <mode> <old> <new> D", then the path.
                let mut files = Vec::new();
                while let (Some(raw), Some(path)) = (parts.next(), parts.next()) {
                    let old = raw.trim_start().split(' ').nth(2);
                    if let Some(old) = old.filter(|_| !path.is_empty()) {
                        files.push((path.to_string(), Oid::new(old)));
                    }
                }
                Some(Deletion { commit, files })
            })
            .collect())
    }

    fn read_blobs(&self, repo: &Path, oids: &[Oid]) -> Result<Vec<Vec<u8>>> {
        if oids.is_empty() {
            return Ok(Vec::new());
        }
        let input: String = oids.iter().map(|oid| format!("{oid}\n")).collect();
        let out = self.run(Some(repo), &["cat-file", "--batch"], Some(input.as_bytes()), &[])?;
        // Each: "<oid> blob <size>\n<bytes>\n", or "<oid> missing\n".
        let mut blobs = Vec::with_capacity(oids.len());
        let mut rest = &out[..];
        for oid in oids {
            let line_end = rest.iter().position(|b| *b == b'\n').unwrap_or(rest.len());
            let header = String::from_utf8_lossy(&rest[..line_end]).into_owned();
            rest = rest.get(line_end + 1..).unwrap_or_default();
            let size = header
                .split(' ')
                .nth(2)
                .and_then(|size| size.parse::<usize>().ok())
                .filter(|_| header.split(' ').nth(1) == Some("blob"))
                .ok_or_else(|| Error::InvalidState(format!("git has no blob {oid}: {header}")))?;
            let blob = rest
                .get(..size)
                .ok_or_else(|| Error::InvalidState(format!("blob {oid} was cut short")))?;
            blobs.push(blob.to_vec());
            rest = rest.get(size + 1..).unwrap_or_default();
        }
        Ok(blobs)
    }
}
