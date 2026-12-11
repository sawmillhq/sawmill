---
name: housekeeping
description: Review and tidy code before finishing development work in this repo — simplicity, performance, unused code and dependencies, design, security, and (through ui-consistency) the look of the UI. Run the short pass before finishing any change (before saying it's done, committing or opening a PR); run the full pass when asked for housekeeping or a cleanup, or on a weekly schedule: it changes nothing and files issues, and also checks for updates, known vulnerabilities, stale suppressions and stale skills.
---

# Housekeeping

The code quality rules for this repo live here. Other docs point to this
skill instead of keeping their own.

## When

- **Short pass:** before finishing any development work: before saying it's
  done, committing, or opening a PR. Look at the change and the code
  right around it, not the whole repo: `git diff $(git merge-base HEAD
  origin/main)` (local `main` is often behind, and would show other
  people's work too). Then run the checks: the commands under "Checks" in
  the `project` skill, for the parts you touched.
- **Full pass:** when asked for housekeeping or a cleanup, and on a
  schedule (see "Running it on a schedule"). Same questions, over a
  folder, a module or the whole repo, and then "Upkeep" below. For a
  website (the `project` skill has a "Website" section), a full pass over
  the whole repo runs the `site-audit` skill too.

The project's own commands and questions are in the `project` skill
("Checks", "Upkeep", "Security"); where it says more than this file, it
wins.

**In the short pass**, fix what you find as part of the work when it's
small and clearly better. Something bigger or out of scope becomes an
issue (see "Tracking work in GitHub issues" in the `guidelines` skill).

**The full pass changes nothing.** No commits, branches, PRs, merges or
deleted branches, and no edits it keeps. What it finds becomes issues (see
"Filing issues"), small and large; the maintainer or an `unattended-work`
run does the work from there. To try something, such as taking out a
suppression to see whether the checks still pass, use a throwaway
worktree and remove it afterwards.

Don't make changes or issues just to have something to show: "nothing to
tidy" is a fine answer.

## The questions

1. **Shortest solution.** Looking at the problem as a whole, is this the
   shortest solution that fully solves it? Could a different approach, an
   existing function, or the standard library make most of the new code
   unnecessary?
2. **Simpler, same behaviour.** Can code be removed, merged or straightened
   without losing functionality? Fewer branches, fewer states, fewer
   layers; a few clear lines over a clever general solution.
3. **Unused things.** Is there code, a parameter, a type, a style rule, a
   test helper, a file or a dependency that nothing uses any more,
   including what this change made obsolete? Remove it. A dependency is
   used only if something imports it: grep for it, don't trust the name.
4. **Performance, cheaply.** Is there an easy win that adds no complexity:
   work repeated in a loop or on every render or request, a file read or a
   query that could happen once, a quadratic search over something that
   grows? Skip anything that needs caches, extra state or new machinery to
   pay off.
5. **Design.**
   - **KISS / YAGNI:** no speculative abstractions, options or extension
     points "for later".
   - **DRY:** the same knowledge (a rule, a format, a constant) lives in one
     place. Three similar lines beat a premature helper; repeated logic
     that must change together does not.
   - **Single responsibility and cohesion:** each function, module and file
     does one thing, and what belongs together sits together. If a file
     grows too big, mixes concerns, or new code has no natural home, split
     a module, move a file or add a folder.
   - **Coupling and abstraction:** modules talk through small, clear
     interfaces; nothing reaches into another's internals. An abstraction
     earns its place by hiding something real, not by wrapping one call.

   Keep restructuring proportional: move things because it makes the code
   clearer now, not for hypothetical needs.
6. **Easier to work on.** Would a better name, a short comment saying _why_,
   a test for the case just fixed, or a gotcha added to a skill save the
   next person time? Do the docs (READMEs, `docs/`) still match the code?
   Does the change add, remove or rename a part, a boundary between
   parts, a stored format or one of the main flows? Then update
   `docs/architecture.md` in the same change, as the `architecture` skill
   says (job 1, "Updating").
7. **Security.** Does the code touch one of these? Then read it as someone
   who wants to misuse it would. Otherwise there is nothing to do here.

   The usual places, and then the project's own, under "Security" in the
   `project` skill:

   - **Something that comes from outside** (a form, a request, a file, a
     URL, a repository): can it read or write where it shouldn't, reach
     someone else's data, or end up being run?
   - **A command the code starts:** can anything from outside get into its
     arguments, its environment or its config?
   - **A token or another credential:** can it reach a page, the log, a
     commit or another program?
   - **Who may do what:** is the check where the work happens, not only a
     hidden button? Does each part still reach no more than it needs?
   - **Updates and releases:** the workflows in `.github/workflows/`, and
     their secrets and permissions.

   One you can't fix in this change, and every one the full pass finds,
   goes only in your summary ("Security problems" in the `guidelines`
   skill).
8. **One look.** Does the change touch what a person sees (a stylesheet,
   a component, a label)? Then ask the questions of the `ui-consistency`
   skill. Otherwise there is nothing to do here.

## Upkeep

Only in the full pass, and always for the whole repo, even when the pass
is about one folder: these checks need the network and aren't about one
piece of code. Each finding becomes an issue, as "Filing issues" says.

1. **Updates.** What has a newer version?
   - The dependencies: the command under "Upkeep" in the `project` skill.
   - What no tool reports: the actions in `.github/workflows/`, and the
     language and runtime versions CI uses.

   The patch and minor updates go in one issue together, listing each
   package with its current and newest version. Each major version gets
   its own issue, with what its release notes say breaks.
2. **Known vulnerabilities.** The audit command under "Upkeep" in the
   `project` skill, and the open Dependabot alerts:

   ```sh
   gh api 'repos/{owner}/{repo}/dependabot/alerts?state=open' --jq '.[] |
     "\(.security_advisory.severity)  \(.dependency.package.name)  \(.dependency.manifest_path)  \(.security_advisory.summary)"'
   ```

   Name each one in the issue for the update that fixes it. One that no
   update fixes yet gets an issue that says so. These advisories are
   public already, so an issue is fine.
3. **Suppressions.** Is every lint-disable comment, type-check ignore and
   skipped or ignored test still needed? Take each out in the throwaway
   worktree and run the checks: the ones that pass without it go in one
   issue together.
4. **Skills.** Is every gotcha in `.agents/skills/` still true? Does the
   file, function or setting it names still exist? The ones that aren't,
   and the ones that say the same thing, go in an issue. One in a shared
   skill (see "Shared skills" in the `guidelines` skill) belongs to the
   baseline repo: name it in the summary instead. And does every section
   one skill sends the reader to still exist?
   `sh .agents/skills/housekeeping/check-skill-refs.sh` lists the ones
   that don't.
5. **Architecture.** When `docs/architecture.md` exists and the code
   changed since the commit it names, open an issue to bring it up to
   date with the `architecture` skill (job 1, "Updating").
6. **The repo.** Which open issues look done (a merged PR did the work)
   and which merged branches still exist? Name them in the summary.

## Filing issues

Only the full pass files issues this way. Each one follows "Tracking work
in GitHub issues" in the `guidelines` skill (what and why, then "Done
when", one label for its kind), and also:

- **The `housekeeping` label**, so the next pass and the maintainer can
  find it (`gh label create housekeeping` if the repo has none yet).
- **One issue, one PR.** Each issue is a piece of work one PR finishes:
  the patch and minor updates together, one major update, the stray UI
  values together, a module that needs splitting.
- **Small or large, both are fine.** Say which way it goes: when the
  repo has the `unattended-work` skill and the work fits one of its
  "Merge without review" categories that is on, name the category; otherwise say it
  needs review and what makes it so, such as a choice to make or a
  visible change. Never add the `automerge` label: that's the maintainer's.
- **No duplicates.** Before opening one, look for the same finding:
  `gh issue list --label housekeeping --state all --search "<words>"`.
  - Open already: comment only when something changed (a newer version,
    more places), and open no new one.
  - Closed as done but back: open a new one that names the old one.
  - Closed as not planned, or labelled `wontfix`: leave it. Only when it
    got worse (a vulnerability appeared) name it in the summary.
- **At most ten new issues a run**, the most important first. The rest
  go in the summary; the next pass finds them again.
- **No security problems and no private details** in an issue (question
  7, and "No private details" in `guidelines`).

## Running it on a schedule

The full pass can run unattended, once a week at night, before the
nightly `unattended-work` run, so that run picks up the new issues.

- It needs to read the code and the Dependabot alerts and to write
  issues, nothing more: give the run no right to push or merge.
- `unattended-work` only takes issues opened by a collaborator, so the
  account the run files issues as must be one.
- With nobody watching, the summary is the only place for security
  problems and the other things meant for the maintainer: send it where
  they'll read it.

## Report

After the short pass, say in a line or two in the summary of the work
what housekeeping changed, or that it found nothing. Mention anything left
for later with its issue.

After a full pass, list:

- the issues opened and the ones commented on, each with its link and
  whether it can go unattended or needs review;
- what it found but filed no issue for: past the limit of ten, closed
  as not planned but worse now, or stale gotchas in a shared skill;
- security problems, described only here;
- issues that look done and merged branches still there;
- or that it found nothing.
