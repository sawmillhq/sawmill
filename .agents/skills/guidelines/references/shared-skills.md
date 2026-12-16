# Shared skills

A workflow in the repo (often `.github/workflows/shared-skills.yml`) calls
the baseline's `sync-skills.yml`. `skills` in the settings says which
baseline to use, and which of its skills to use and to ignore. An older
setup names the skills on the workflow's `skills` line instead.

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
  the update first. When you find that an update clashes with the
  `project` skill, fix the `project` skill, in a PR for review.
