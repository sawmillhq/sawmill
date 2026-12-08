---
name: housekeeping
description: Review and tidy code before finishing development work in this repo — simplicity, performance, unused code and dependencies, design (coupling, cohesion, DRY, KISS, YAGNI, single responsibility), security, one consistent look in the UI (shared controls, colours, sizes, states, wording). Run the short pass before finishing any change (before saying it's done, committing or opening a PR); run the full pass when asked for housekeeping or a cleanup: it also checks for updates, known vulnerabilities, stale suppressions and stale skills.
---

# Housekeeping

The code quality rules for this repo live here. Other docs point to this
skill instead of keeping their own.

## When

- **Short pass:** before finishing any development work: before saying it's
  done, committing, or opening a PR. Look at the change (`git diff main`)
  and the code right around it, not the whole repo.
- **Full pass:** when asked for housekeeping or a cleanup. Same questions,
  over a folder, a module or the whole repo, and then "Upkeep" below. For
  a website (the `project` skill has a "Website" section), a full pass
  over the whole repo runs the `site-audit` skill too.

The project's own commands and questions are in the `project` skill
("Checks", "Upkeep", "Security"); where it says more than this file, it
wins.

Fix what you find as part of the work when it's small and clearly better.
Something bigger or out of scope becomes an issue (see "Tracking work in
GitHub issues" in the `guidelines` skill). Don't make changes just to have
something to show: "nothing to tidy" is a fine answer.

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

   One you can't fix in this change does not get a public issue: describe
   it in your summary, so the maintainer decides where it goes.
8. **One look.** Does the change touch what a person sees (a stylesheet,
   a component, a label)? Then compare it with the nearest thing of the
   same kind: another menu, dialog, row or button. Otherwise there is
   nothing to do here.
   - **A control that exists already:** does the new code style again what
     a shared control or class does? Use that.
   - **Colours:** a variable or token of the theme, never a colour written
     out in a rule. A shadow is a colour too.
   - **The same kind of thing, the same values:** corner radius, font size
     and weight, padding and gaps, shadow, how long a transition takes,
     icon size. The value most used for that kind of thing is the
     standard, and a value of its own (0.15s beside 0.12s) needs a reason.
   - **States:** hover, keyboard focus, disabled and selected, as its
     neighbours have them.
   - **Motion:** the same kind of thing appears and leaves the same way,
     in the same time.
   - **Waiting:** something that's usually quick doesn't flash a spinner;
     something that takes long says what it's waiting for, never just
     "Working…".
   - **Both themes:** does it read in light and in dark? A value that
     only suits one of them is a variable missing.
   - **Words:** labels in sentence case, "…" as one character, and the
     same word for the same thing everywhere.
   - **Errors:** a message says what couldn't be done, then why.

   A diff shows values, not how they look together. When the change is
   about looks, look at it, in both themes.

   In the full pass, count what the stylesheets and components use (font
   sizes and weights, radii, shadows, transitions, icon sizes, colours
   written out) and read the tail of each list, where the odd ones are.
   Look at where a value is used before changing it: some are meant (a
   round avatar). Bring a stray one in line as part of the pass. Moving a
   whole kind of value to a shared variable, or anything that changes how
   a screen looks at a glance, is an issue, for the maintainer to look at
   first.

## Upkeep

Only in the full pass, and always for the whole repo, even when the pass
is about one folder: these checks need the network and aren't about one
piece of code.

1. **Updates.** What has a newer version?
   - The dependencies: the command under "Upkeep" in the `project` skill.
   - What no tool reports: the actions in `.github/workflows/`, and the
     language and runtime versions CI uses.
   - An update also moves what the package itself depends on, so run the
     checks even for a patch.

   Updates are done by hand, here: take the patch and minor ones together
   in one PR, with every check under "Checks" run. A major version, or an
   update that breaks something, gets its own issue.
2. **Known vulnerabilities.** The audit command under "Upkeep" in the
   `project` skill, and the open Dependabot alerts:

   ```sh
   gh api 'repos/{owner}/{repo}/dependabot/alerts?state=open' --jq '.[] |
     "\(.security_advisory.severity)  \(.dependency.package.name)  \(.dependency.manifest_path)  \(.security_advisory.summary)"'
   ```

   Fix each one by updating. One that can't be fixed yet gets an issue that
   says so. These advisories are public already, so an issue is fine.
3. **Suppressions.** Is every lint-disable comment, type-check ignore and
   skipped or ignored test still needed? Take it out and run the checks:
   if they pass, it stays out.
4. **Skills.** Is every gotcha in `.agents/skills/` still true? Does the
   file, function or setting it names still exist? Fix or remove the ones
   that aren't, and merge the ones that say the same thing. A shared skill
   (see "Shared skills" in the `guidelines` skill) is fixed in the
   baseline repo, not here.
5. **The repo.** Close issues whose work is done and tick their roadmap
   items. Delete branches that are merged.

## Checks

The commands are under "Checks" in the `project` skill. Run the ones for
the parts you touched. CI runs them too.

## Report

In the summary of the work, say in a line or two what housekeeping changed,
or that it found nothing. Mention anything left for later with its issue.
After a full pass, also say what upkeep found: what was updated, what is
waiting for a major version, and which alerts are open. And say which
differences in the UI's look were brought in line and which are left.
