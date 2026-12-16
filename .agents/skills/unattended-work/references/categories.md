# The categories of "Merge without review"

`unattended.merge-without-review` in the settings is a list of these
names, `all` or `none`. A PR fits only when each part of it fits a
category that is on.

## On by default

1. **`dependencies`**: updates within the current major version, all
   patch and minor updates in one PR, as the `housekeeping` issue lists
   them. Look for newer versions first. Run every check, even for a
   patch. Pinned packages stay exact.
2. **`typos`**: typos and grammar in the docs, the README, the `project`
   skill, the repo's own skills or the text the software shows, where the
   meaning does not change. Never in a shared skill.
3. **`links`**: a dead link fixed to point at the page it was clearly
   meant for.
4. **`accessibility`**: fixes that do not change the look: alt text,
   labels, ARIA attributes, heading order, landmark roles, focus order.
5. **`bug-fixes`**: a bug fix with the expected behaviour stated in the
   issue, a test that fails before the fix and passes after, and no
   visible change to the design or wording.
6. **`tests`**: a flaky or wrong test, a lint error or a type error,
   fixed without changing what the software does.
7. **`lessons`**: a new gotcha, command or pattern in the `project` skill
   or one of the repo's own skills, never a shared one. A change to a rule
   goes to review.
8. **`reverts`**: the complete revert of a PR merged under this skill
   that broke something: `git revert -m 1 <sha>` for a merge commit,
   `git revert <sha>` for a squashed PR, `git revert <oldest>^..<newest>`
   for a rebased one.

## Off unless the settings name them

Nothing a person sees changes:

- **`docs`**: changes to the docs and the README beyond a typo, with no
  code in the PR.
- **`seo`**: meta tags, the sitemap, structured data and sharing tags, as
  the `site-audit` skill finds them, with no visible change to a page.
- **`new-tests`**: tests for behaviour that had none, with no change to
  the code they test.
- **`unused-code`**: removing code, files or dependencies that nothing
  uses. Something a person can still reach is a feature: deleting it
  goes to review.
- **`refactors`**: simpler code with the same behaviour, where the
  existing tests pass unchanged.
- **`performance`**: a cheap win with the same behaviour and no new cache,
  state or dependency.

Something visible or wider changes:

- **`ui-fixes`**: a control, colour, size or state brought in line with
  the shared ones (the `ui-consistency` skill).
- **`wording`**: changes to the text the software shows, beyond a typo.
- **`features`**: a small enhancement whose issue says when it is done,
  with tests.
- **`major-updates`**: one dependency update across a major version per
  PR, after reading what its release notes say breaks.
- **`new-dependencies`**: adding a dependency the issue names.

## `all`

Every PR merges when its checks pass, unless part of it is under "Always
for review". The size limit still holds. The checks are then the only
gate.
