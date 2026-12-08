---
name: architecture
description: Write or update docs/architecture.md, the description of how the project is designed and built (text and Mermaid diagrams, from the code and the other docs), and review that design to suggest improvements. Use when asked to describe, document, explain or map the architecture or design of the project, to bring that document up to date, or to evaluate or review the design or architecture.
---

# Architecture

This skill has two jobs. Do the one you're asked for. A review always works
from an up-to-date document, so a review starts with the first job.

1. **Describe:** write `docs/architecture.md`, or bring it up to date.
2. **Review:** evaluate the design and suggest improvements. "No changes
   needed" is a fine answer.

The document is for the maintainer and for coding agents: one shared
picture of how the system is set up **now**. It is not a plan and not a
wish list. The plan is in `docs/roadmap.md`, and the reasons for choices are
in `docs/decisions.md`.

The project's own details (where its parts live, its concepts, the flows
that matter most, where to link the document from) are under
"Architecture" in the `project` skill. Where it says more than this file,
it wins.

## Job 1: describe

### Sources

Read the code and its assets, not only the docs. The docs say what was meant;
the code says what is there. Where they differ, the code wins: fix a small
difference in the other doc (or a stale comment) in the same change, and
open an issue for one that needs more than a few lines. Mention both in
your summary.

Start from the places the `project` skill names. Without them, look for:

- **The layout:** the top-level folders, the workspace or monorepo
  manifest, the packages or crates or apps inside it.
- **Entry points:** `main` files, the app's setup, the routes or commands
  it registers, what each package exports.
- **The boundaries:** where one part talks to another or to the outside:
  an API, IPC or events, a CLI, a database, a queue, programs it starts,
  outside services.
- **The data:** what is stored where (files, a database and its schema or
  migrations, settings, caches), and its format.
- **Dependencies:** the manifests (under "Setup" in the `project` skill).
  Name the ones that shape the design, not every package.
- **Build and release:** `.github/workflows/`, build configuration, the
  "Release" section of the `project` skill.
- **The docs:** `README.md`, the other files in `docs/`, `SECURITY.md` if any,
  the gotchas in the `project` skill.

For a whole-repo read, fan the reading out (an agent per part) only when
asked to use agents; otherwise read it yourself, part by part. `ls`, a
`grep -n` for the public functions and types, and the module or import
lines show a module's shape faster than reading every file.

### What the document holds

**As big as the system, no bigger.** A large app gets every section below.
A small one gets a page: a library may need only the paragraph, the
concepts, the parts and its public API; a CLI or a small site, the
paragraph, one diagram and the table. One diagram that shows the whole
thing beats three that repeat each other. Leave out a section the project
doesn't have (a single process has no concurrency), without a heading
for it.

The sections, in this order. Keep each as short as it can be while still
true; link to a design doc for detail instead of repeating it.

1. **In one paragraph:** what the project is and the few ideas everything
   rests on.
2. **Concepts:** the things the code is about, one line each, and a
   **class diagram** of how they relate: what holds what, what refers to
   what, which are stored and which only live in memory. Use the code's
   names, and the product's word beside it where they differ.
3. **Parts:** the processes and modules and what each is responsible for,
   with a **component diagram** (a Mermaid `flowchart`) showing who calls
   whom and over what (a function call, HTTP, an event, a process, a file,
   a database).
4. **Where things live:** a table from responsibility to folder or file,
   so a reader knows where to look for a change.
5. **Flows:** a **sequence diagram** for each of the few paths that matter
   most, as they run now: the ones the `project` skill lists, the start
   of the app or a request from end to end, and any other path that
   crosses three or more parts.
6. **State and data:** what is stored, where, what is only in memory, and
   who may write each.
7. **Concurrency:** the processes, threads or workers, the locks, and how
   they hear of each other's changes.
8. **Security boundaries:** what each part, user or outside program may
   reach, briefly, pointing to `SECURITY.md` if there is one and to the
   security questions in the `housekeeping` and `project` skills.
9. **Build and release:** how it is built, tested in CI and shipped.
10. **Known limits:** what the design doesn't do yet or does on purpose
    in a simple way, as facts, with a link to the roadmap item or decision.
    Not the review's suggestions: those go to the maintainer (job 2).

Start the document with a line saying it describes the code as of a commit
(`git rev-parse --short HEAD`) and a date, and that the architecture skill
keeps it up to date.

### Diagrams

- Mermaid in fenced ` ```mermaid ` blocks: GitHub renders them, and they
  diff as text. No pictures.
- One idea per diagram, and no more than about 12 boxes. Split a big one
  (the whole backend, say) rather than shrink it.
- Label every arrow with what goes over it. Use the code's names, so a
  reader can grep for them.
- Check each one parses: `npx -y @mermaid-js/mermaid-cli -i
  docs/architecture.md -o <temp folder>/out.md </dev/null` renders every
  block, and fails on one that doesn't parse. If that can't run, keep to
  plain syntax (no HTML in labels, quote labels with brackets or
  parentheses: `A["sync (git)"]`).

### Checking names

Every name in the document should be one a reader can grep for. Before
finishing, check that each path in it matches a file in the repo (a
short path like `commands/user.rs` or a glob like `src/*.tsx` counts when
some file's path contains it):

```sh
grep -o '`[^` <>]*/[^` <>]*`' docs/architecture.md | tr -d '`' | sort -u |
  while read -r p; do
    re=$(printf '%s' "${p%/}" | sed 's/[.]/\\./g; s/\*/[^\/]*/g')
    git ls-files | grep -q -- "$re" || echo "missing: $p"
  done
```

What it lists is either wrong or a file the app writes at runtime (in a
data folder, under `.git/`): those are expected. And grep for the types, functions and commands the diagrams and the text
name (`git grep -n -w <name>`), at least the ones you wrote from memory.
Fix or remove each one that isn't there.

### Updating

When `docs/architecture.md` exists, don't rewrite it from scratch. Find
what changed since the commit it names (`git log --stat <commit>..HEAD`,
`git diff --stat <commit>..HEAD`), check each part of the document against
the code it describes, and change only what is no longer true or is
missing. Check the names again (above), then update the commit and date
at the top.

### Style

Plain and short: short sentences, the product's words, no marketing. Link
to code as `` `path/file` `` and to other docs with relative links. Link
the document once from `README.md` (where, the `project` skill says).

## Job 2: review

Review the design as it is in `docs/architecture.md` and the code, the
whole system, not one change. The `housekeeping` skill's questions
(simplicity, performance, design, security) apply here too, at the scale
of parts instead of functions; the questions below are what only shows
when you look at the whole.
Know what the project is for before judging it: `README.md` and any
product doc, `docs/roadmap.md` (what comes next, so a suggestion doesn't
fight it) and `docs/decisions.md` (what was chosen on purpose, and why:
don't suggest undoing a decision without saying why its reason no longer
holds).

### The questions

1. **Fewer parts?** Can parts, layers, processes or file formats be
   combined or removed without losing what they do? Are there two ways of
   doing the same thing (two kinds of storage, two event mechanisms, two
   places that know a format)? Is there machinery for a case that doesn't
   happen?
2. **Concepts clear?** Is every concept the product needs represented
   once, under one name, with clear relationships? Look for a concept that
   lives only implicitly (spread over flags or conventions), one with two
   names, a relationship nobody owns, and code whose names don't match the
   product's words.
3. **Seams in the right places?** Does each boundary between parts sit
   where the system actually changes, and is it small? Look for parts
   that reach into each other's data, a boundary nobody tests, and a
   gotcha that keeps biting (the `project` skill's list is a good source:
   one the design could remove is worth more than one to remember). For
   the roadmap's next steps: is there a small change that makes them
   easier without building for them now? Only what costs little today;
   KISS and YAGNI win over "for later".
4. **Cost across the whole?** What only shows end to end: the same work
   done in several parts, whole scans, waking on every change, startup
   time, cost per use of paid services and AI (tokens sent each time,
   model choice, sessions not reused), the size of the build and of the
   stored data. Say how you know (a measurement, a log line, the code
   path), and how big the win is.
5. **Anything else** you notice: security boundaries that are wider than
   needed, failure handling (offline, a full disk, a service or program
   that's missing).

### What to report

Report to the maintainer in the conversation. Change no code, and open no
issues, until the maintainer says which suggestions to take. Then each
taken one becomes an issue ("Tracking work in GitHub issues" in the
`guidelines` skill), and a change of direction a dated entry in
`docs/decisions.md`.

For each suggestion:

- **What** in one line, and **where** (files, parts of the diagram).
- **Why:** the problem it solves, with the evidence.
- **Cost and risk:** small, medium or large, and what could break.
- **Gain:** what gets simpler, faster, cheaper or easier, as concretely as
  you can.

Order them by gain for the cost, best first, and keep the list short: a
handful of good suggestions over a long list of small ones. Group the
answers by the questions above, and say for each question with nothing to
suggest that you found nothing. When the design holds up, say so plainly:
"no changes needed" is a good result, not a failure.

A security problem goes only to the maintainer, never in a public issue
("Security problems" in the `guidelines` skill).
