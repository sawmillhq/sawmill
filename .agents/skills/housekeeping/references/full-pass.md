# The full pass

After the questions, over the whole repo.

## Upkeep

Only in the full pass, always for the whole repo. Each finding becomes an
issue, except where this list says the summary.

1. **Updates.** Run the command under "Upkeep" in the `project` skill.
   Also check the actions in `.github/workflows/` and the language and
   runtime versions CI uses. Put all patch and minor updates in one issue,
   with each package's current and newest version. Give each major update
   its own issue, with what its release notes say breaks.
2. **The rest:** run `sh .agents/skills/housekeeping/upkeep.sh` and the
   audit command under "Upkeep" in the `project` skill. Then:
   - **Vulnerabilities:** name each in the issue of the update that fixes
     it. One that no update fixes gets its own issue. These advisories
     are public, so an issue is safe.
   - **Suppressions:** take each one out in the throwaway worktree and run
     the checks. Put the ones that pass without it in one issue.
   - **Skills:** file the broken section references it lists. Check that
     each gotcha in `.agents/skills/` is still true and that the file,
     function or setting it names exists. File the stale and duplicate
     ones in one issue; one in a shared skill goes in the summary.
   - **Rules into code:** list in one issue the rules in `AGENTS.md`,
     `docs/` and the skills that aren't shared that a check could enforce,
     and the steps in them that a script could do ("Checks over prose" in
     the `guidelines` skill). One in a shared skill goes in the summary.
   - **Architecture:** when commits landed since the commit the document
     names, open an issue to update it (the `architecture` skill).
   - **The repo:** the open issues a merged PR closes or names may be
     done: check each. Name the done ones and the merged branches in the
     summary.

## Filing issues

Each issue follows "Tracking work in GitHub issues" in the `guidelines`
skill, and also:

- It has the `housekeeping` label.
- One PR can finish it: all patch and minor updates, one major update,
  all stray UI values, one module to split.
- It says how it can be merged: the category of "Merge without review"
  in the `unattended-work` skill that it fits and that the settings turn
  on, or "needs review" and why. Never add the `automerge` label.
- First search: `gh issue list --label housekeeping --state all --search
  "<words>"`. Open: comment only when something changed (a newer version,
  more places). Closed as done but back: open a new one that names the
  old one. Closed as not planned or `wontfix`: leave it, and name it in
  the summary only when it got worse.
- At most ten new issues a run, the most important first. The rest go in
  the summary.
- No security problems and no private details.

A scheduled full pass runs before the nightly `unattended-work` run, with
the right to read the code and alerts and to write issues, but not to
push or merge. It files issues as a collaborator, and sends its summary
where the maintainer reads it.

## Report

The issues opened and commented on, each with its link and how it can
merge; what the pass found but filed no issue for; security problems;
issues that may be done and merged branches; or that it found nothing.
