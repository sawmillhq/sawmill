---
name: release
description: How to release a new version — check main, write the release notes in CHANGELOG.md, pick the version, tag, and verify the GitHub release. Use when asked to release, publish or ship a new version.
---

# Releasing

Release only when the maintainer asks. Pushing a tag `vX.Y.Z` makes the
release, through the workflow named under "Release" in the `project`
skill. Where that section says more, it wins.

1. **What changed:** `sh .agents/skills/release/release.sh prs` checks
   that `main` is clean, current and green, then lists the PRs merged
   since the last release.
2. **The version:**
   - From 1.0: **major** when something people rely on stops working the
     way it did, **minor** for a new feature or change in behaviour,
     **patch** for fixes and upkeep only.
   - Before 1.0: **minor** for any new feature or change in behaviour,
     **patch** for fixes and upkeep only.
   - When no PR changes anything users notice (only docs and chores), do
     not release: tell the maintainer, and release only if they still
     ask.
3. **The notes:** add a section at the top of `CHANGELOG.md`, under the
   comment, from `.agents/skills/release/templates/changelog-entry.md`.
   - Write for the people who use the project: what they can do now.
     Leave out chores, docs, refactoring and CI.
   - Most notable first, a **bold** lead for each feature, small fixes
     grouped in one line.
   - The last line names the kinds of smaller change the list leaves out,
     with no count, from the PR descriptions (style, wording, performance,
     security, fixes).
   - Show the maintainer the notes, then merge them in a PR titled
     "Release notes for X.Y.Z" with the `documentation` label.
4. **Tag:** `sh .agents/skills/release/release.sh tag X.Y.Z <release
   workflow file>`. It checks `main` and the notes, tags, waits for the
   workflow, and checks the release is not a draft and shows the notes.
   Then check the files it lists, and that what was released works, as
   "Release" in the `project` skill says. A project whose "Release"
   section makes releases another way follows that section instead.

## When it fails

Fix the cause in a PR, run `sh .agents/skills/release/release.sh undo
X.Y.Z`, and tag again. When people may already have downloaded the
release, never reuse its number: release the next patch version.
