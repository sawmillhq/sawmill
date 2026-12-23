# Shared skills

A workflow in the repo (often `.github/workflows/shared-skills.yml`) calls
the baseline's `sync-skills.yml`. `skills` in the settings says which
baseline to use, and which of its skills to use and to ignore. An older
setup names the skills on the workflow's `skills` line instead.

- **A release is pinned** in that workflow's `uses:`, as
  `…/sync-skills.yml@<commit> # vX.Y.Z`: the commit of the release's
  tag, with the tag as a comment. Without `skills.ref`, the skills come
  from that same commit. A workflow still on `@main` follows the
  baseline's `main`: suggest pinning the latest release to the
  maintainer.
- **The next release** comes as a Dependabot PR that moves the pin, when
  `.github/dependabot.yml` has an entry for `github-actions`. Read the
  release's notes in the baseline's `CHANGELOG.md`, and handle it as a
  change to `.github/`: it waits for the maintainer.
- **Drop a shared skill** by naming it under `skills.ignore` in the
  settings, when the maintainer says so. The next update removes it.
  Deleting only its folder does not last: the update brings it back.
- **A script in a shared skill** may run in a repo's CI. In the baseline,
  a script keeps its name, path and arguments. A breaking change gets a
  new name, not a rename.
- **The update PR** ("Update the shared skills") comes once a day when the
  baseline changed. Check that it does not clash with the `project`
  skill, and merge when the maintainer asks. A diff that undoes something
  means a shared skill was edited here: move that edit first.
- **With `skills.updates: merge`**, the workflow merges that PR itself once
  its checks pass, unless `involvement.merge` is `maintainer`. Nobody reads
  the update first, so with a pinned release it merges only what that
  release holds. When you find that an update clashes with the
  `project` skill, fix the `project` skill, in a PR for review.
