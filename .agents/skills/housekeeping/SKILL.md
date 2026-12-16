---
name: housekeeping
description: Review and tidy code before finishing development work in this repo — simplicity, performance, unused code and dependencies, design, security, and (through ui-consistency) the look of the UI. Run the short pass before finishing any change (before saying it's done, committing or opening a PR); run the full pass when asked for housekeeping or a cleanup, or on a weekly schedule: it changes nothing and files issues, and also checks for updates, known vulnerabilities, stale suppressions and stale skills.
---

# Housekeeping

The code quality rules. Where the `project` skill says more, it wins.

## When

- **Short pass:** before you say work is done, commit or open a PR. Ask
  the questions of the change and the code right around it:
  `git diff $(git merge-base HEAD origin/main)`. Then run the commands
  under "Checks" in the `project` skill for the parts you touched. Fix a
  finding in this change when the fix stays in the files the change
  touches and keeps the change's purpose. Anything else becomes an issue
  ("Tracking work in GitHub issues" in the `guidelines` skill).
- **Full pass:** when asked for housekeeping or a cleanup, and when
  scheduled (weekly). Ask the same questions of a folder, a module or the
  whole repo, then follow
  `.agents/skills/housekeeping/references/full-pass.md`. For a website
  (the `project` skill has a "Website" section), a full pass of the whole
  repo runs the `site-audit` skill too.
- **The full pass changes nothing**: no commits, branches, PRs, merges or
  deleted branches. Each finding becomes an issue, except a security
  problem, which goes only in the summary. To
  try something, such as removing a suppression, use a throwaway worktree
  and remove it afterwards.
- "Nothing to tidy" is a valid result.

## The questions

1. **Shortest solution.** Is this the shortest solution that fully solves
   the problem? Could another approach, an existing function or the
   standard library remove most of the new code?
2. **Simpler, same behaviour.** Can code be removed, merged or
   straightened without losing behaviour? Prefer fewer branches, states
   and layers, and a few clear lines over a clever general solution.
3. **Unused things.** Remove code, parameters, types, style rules, test
   helpers, files and dependencies that nothing uses, including what this
   change made obsolete. A dependency is used only if something imports
   it: grep for it.
4. **Performance, cheaply.** Take an easy win that adds no complexity:
   work repeated in a loop or on every render or request, a read or query
   that could happen once, a quadratic search over something that grows.
   Skip any win that needs a cache, extra state or new machinery.
5. **Design.** No abstraction, option or extension point "for later".
   Each rule, format or constant lives in one place, but three similar
   lines beat a premature helper. Each function, module and file does
   one thing: split or move code that mixes concerns or has no natural
   home. Parts talk through small interfaces, never each other's
   internals. An abstraction hides something real. Restructure only to
   make the code clearer now.
6. **Easier to work on.** Would a better name, a short comment saying
   _why_, a test for the case just fixed, or a gotcha in a skill save the
   next person time? Do the docs (READMEs, `docs/`) still match the
   code? When the change adds, removes or renames a part, a boundary, a
   stored format or a main flow, update `docs/architecture.md` in the
   same change (the `architecture` skill).
7. **Rules into code.** Is there a rule in Markdown that a machine could
   check, or a step an agent does by hand that is the same every time?
   Write the check or the script, and cut the prose to one line that
   names it ("Checks over prose" in the `guidelines` skill).
8. **Security.** Skip this question unless the code handles one of these.
   Then read it as an attacker would:
   - input from outside (a form, a request, a file, a URL, a repository):
     can it read or write where it should not, reach another user's
     data, or get run?
   - a command the code starts: can outside input reach its arguments,
     environment or config?
   - a token or other credential: can it reach a page, a log, a commit or
     another program?
   - permissions: is the check where the work happens, not only a hidden
     button? Does each part reach only what it needs?
   - updates and releases: the workflows in `.github/workflows/`, their
     secrets and permissions;
   - the places under "Security" in the `project` skill.

   A problem you can't fix in this change goes only in your summary
   ("Security problems" in the `guidelines` skill).
9. **One look.** When the change touches what a person sees (a
   stylesheet, a component, a label), ask the questions of the
   `ui-consistency` skill.

## Report

In a line or two of your summary: what housekeeping changed or that it
found nothing, and the issues for what is left.
