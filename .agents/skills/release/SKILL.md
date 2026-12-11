---
name: release
description: How to release a new version — check main, write the release notes in CHANGELOG.md, pick the version, tag, and verify the GitHub release. Use when asked to release, publish or ship a new version.
---

# Releasing

Pushing a tag `vX.Y.Z` makes the release: the workflow named under
"Release" in the `project` skill builds and publishes it. These are the
steps around it. What the project does differently (more rules for the
notes, more to check, a release made another way) is in that section too,
and wins.

Release only when the maintainer asks for one.

## 1. Check main

- `git switch main && git pull`, `git status` clean.
- The latest CI run on `main` passed: `gh run list --branch main -L 1`. If
  it's still running, wait for it (`gh run watch <id> --exit-status`).

## 2. Pick the version

- `git describe --tags --abbrev=0` is the last release. The PRs merged
  since, however they were merged:

  ```sh
  gh pr list --state merged --base main --limit 200 \
    --search "merged:>$(git log -1 --format=%cI <tag>)" \
    --json number,title,body
  ```

  The PR the tag itself is on can show up too: it was in the last
  release, so leave it out. Before the first release, drop `--search`.
- From 1.0 on: **major** (1.4.2 → 2.0.0) when something people rely on
  stops working the way it did, **minor** for a new feature or change in
  behaviour, **patch** for fixes and upkeep only.
- Before 1.0: **minor** (0.3.0 → 0.4.0) when any new feature or change in
  behaviour went in, **patch** (0.3.0 → 0.3.1) for fixes and upkeep only.
- Nothing users would notice (docs, chores only)? Don't release.

## 3. Write the release notes

Add a section at the top of `CHANGELOG.md` (under the comment):

```markdown
## 0.4.0 — 6 December 2026

- **Feature name.** What people can do now, in a sentence.
- A smaller change, in one line.
- Fixes for …
- Plus smaller improvements to style, wording and security, and fixes.
```

- Written for the people using the project, not developers: what they can
  do, not how it was built. Leave out chores, docs, refactoring and CI.
- Most notable first; a **bold** lead for features. Group small fixes into
  one line.
- End with one line naming the kinds of smaller changes the list leaves
  out, without a count. Take the kinds from every PR's description since
  the last release (style, wording, performance, security, fixes); not
  chores, docs, CI or changes only developers see.
- Merge it in a PR (`documentation` label, title "Release notes for
  X.Y.Z"). Show the maintainer the notes before opening it.

## 4. Tag

Once the notes PR is merged, its CI run on `main` must pass too (as in
step 1):

```sh
git switch main && git pull
git tag vX.Y.Z && git push origin vX.Y.Z
```

## 5. Check the release

- `gh run list --workflow <the release workflow> -L 1`, then `gh run
  watch <id> --exit-status`.
- `gh release view vX.Y.Z --json isDraft,assets,body`: not a draft, the
  notes on top, and the files you expect.
- What was released works, as "Release" in the `project` skill says.

## When it fails

Fix the cause in a PR, then move the tag to the new `main`:

```sh
gh release delete vX.Y.Z --yes   # if a release was made
git push origin :refs/tags/vX.Y.Z && git tag -d vX.Y.Z
```

and tag again. Never reuse a version number for a release that people may
already have downloaded: take the next patch version instead.
