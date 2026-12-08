---
name: guidelines
description: Standard working guidelines for this codebase. Use for any development work in this repo — writing or changing code, adding dependencies, restructuring files, tracking work in issues, and merging PRs.
---

# Working guidelines

Follow these whenever you work in this repo. They are the same in every
repo that uses them. What this project is, its commands and its gotchas
are in the `project` skill: read it too before any work. Where it says
something different from this file, it wins.

## Work in a worktree

Several development jobs run at the same time, so each one gets its own
git worktree; nobody edits the main checkout directly.

- **Before changing any file**, get a worktree on a new branch from the
  latest `origin/main`, and do all the work there. Questions that only read
  the code need none.
  - If your coding tool manages worktrees itself, let it make the
    worktree. Its own commands (running the app, a terminal) then start
    in that folder; with a worktree made behind its back they start in
    the main checkout, without the change.
  - Otherwise: `git fetch origin && git worktree add .worktrees/<name> -b
    <branch> origin/main`. Git ignores `.worktrees/`.
- A new worktree has no installed dependencies and no build output:
  install them (the command is under "Setup" in the `project` skill)
  before building or testing there.
- **When the PR is merged**, clean up: leave the worktree, remove it (`git
  worktree remove <path>`, the path `git worktree list` gives), delete the branch locally and on GitHub (`git branch -D
  <branch>`, `git push origin --delete <branch>` if the merge didn't),
  `git worktree prune`, and `git pull` on `main` in the main checkout. The
  main checkout's dependencies may be behind after a pull that added
  packages: install there too.

## Code quality: the housekeeping skill

- The rules for simple, well-designed code (shortest solution, KISS, YAGNI,
  DRY, cohesion, coupling, structure, unused code and dependencies,
  security, one consistent look in the UI) are in the `housekeeping`
  skill. Write code with them in mind from the start.
- Updating dependencies and checking for known vulnerabilities happen in
  that skill's full pass ("Upkeep"), by hand: there are no automatic
  update PRs, apart from the one for the shared skills (below).
- **Before finishing any development work** (saying it's done, committing,
  opening a PR), run the housekeeping skill's short pass.

## Prefer existing dependencies

- Before adding a dependency, check what's already in use: the project's
  manifests (under "Setup" in the `project` skill).
- Use an existing dependency (or the standard library) when it can do the
  job reasonably.
- Only add a new dependency when nothing in place fits, and say why in
  your summary.

## Capture lessons as skills

- When you learn something during development that would make the work go
  better next time (a gotcha, a working command, a pattern that fits this
  codebase, a mistake to avoid), record it as a skill in `.agents/skills/`.
- Skills live only in `.agents/skills/` (the open Agent Skills format), so
  every coding agent can read them. A tool that looks for skills somewhere
  else gets a symlink to that folder, as `.claude/skills` is. The root
  `AGENTS.md` points every other agent at it (don't list the skills
  there).
- Add it to an existing skill when it fits one: a gotcha goes under
  "Gotchas" in the `project` skill. Otherwise create a new skill with a
  focused name and a clear `description` saying when to use it. Never
  edit a shared skill for it (below).
- Keep entries short and concrete. Update or remove ones that turn out to
  be wrong.

## Shared skills

The skills that are the same in every repo can come from one baseline
repo, which keeps them up to date everywhere. A repo that does this has a
workflow that calls the baseline's `sync-skills.yml`; its `skills` line
lists the shared ones (often in `.github/workflows/shared-skills.yml`).

- **Don't edit a shared skill here.** The next update would undo it. A
  change that's right for every repo goes to the baseline repo as a PR
  (tell the maintainer, as it's another repo). One that's only right for
  this project goes in the `project` skill, which wins.
- The `project` skill and any other skill of this repo's own are never
  shared: change those here as usual.
- **The update PR** ("Update the shared skills") comes from the workflow,
  once a day when the baseline changed. Check that it doesn't clash with
  the `project` skill, and merge it when the maintainer asks, like any
  other PR. A diff that undoes something means a shared skill was edited
  here: move that edit as above before merging.
- To start sharing in a repo that has its own copies, follow the
  baseline's README ("Keep the skills up to date"): the project's own
  parts move to the `project` skill first, then the copies are replaced.

## Gotchas

These hold in every repo. The project's own are under "Gotchas" in the
`project` skill.

- Run interactive-looking commands (a test runner in watch mode, `cat >`)
  with `</dev/null`, or a stray stdin read hangs the shell.

## Tracking work in GitHub issues

Bugs, features and chores are tracked as GitHub issues. `docs/roadmap.md`
is the plan: the order of the work. The reasons for that order, and changes
to it, go in `docs/decisions.md` as a dated entry. Issues hold the concrete
work.

- **Before starting work**, look for its issue (`gh issue list --search
  "<words>"`, or `--state all`). If there is none, open one, unless the
  change is trivial (a typo, a one-line fix).
- **One label per issue for its kind:** `bug` (something broken),
  `enhancement` (a feature or a change in behaviour), `chore` (upkeep:
  dependencies, CI, refactoring, tests, tooling) or `documentation`.
- **Keep issues short:** what and why in a few lines, then "Done when" with
  what has to be true. For a bug: the steps, what happens, what should
  happen.
- **Found something you won't fix now?** A bug the tests turned up that is
  out of scope, a follow-up, a "still to do" in a PR: open an issue for it
  instead of leaving it only in a PR description, and mention its number
  in the PR.
- **PRs close their issue:** put `Closes #N` in the PR description (one
  line per issue) so merging closes it.
- **Roadmap items and issues:** when an issue is opened for a roadmap item,
  add its number to the item (`- [ ] **Trash.** (#61) …`). Tick the item
  when the issue closes. Only open issues for roadmap items that are about
  to be worked on, not the whole list in advance.
- **Finishing a roadmap item:** tick it in the PR that finishes it and
  shrink it to one line with the PR numbers. The details belong in the PR
  and the docs; a follow-up the item mentioned becomes an open item or an
  issue.
- **No private details.** Issues and PRs must not contain real email
  contents, names of customers, tokens or paths with personal data.
  Describe the case in general terms instead.

## Merging PRs

- **The maintainer approves the work first.** When the work is done, say
  so and stop: the maintainer reviews it and tries it. Open a PR only when
  asked for one. Never open a PR and merge it on your own.
- **The one exception:** work done unattended (scheduled or background
  runs) in the categories the `unattended-work` skill approves in advance,
  or on an issue the maintainer labelled `automerge`. Everything else goes
  back for review.
- **Then merge it yourself once CI passes:** after opening a PR you were
  asked for, watch it and merge it as soon as all its CI jobs pass,
  without asking again. A PR that triggers no workflow merges right away.
  Failed checks get fixed, not merged. Don't use GitHub's auto-merge
  (`gh pr merge --auto`) unless `main` has required status checks:
  without them it merges before CI finishes.
- After merging a PR, clean up its worktree and branch and pull `main` in
  the main checkout (see "Work in a worktree") **before** you hand the
  work back.
