---
name: architecture
description: Write or update docs/architecture.md, the description of how the Sawmill app is designed and built (text and Mermaid diagrams, from the code and the other docs), and review that design to suggest improvements. Use when asked to describe, document, explain or map the architecture or design of the app, to bring that document up to date, or to evaluate or review the design or architecture.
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

## Job 1: describe

### Sources

Read the code and its assets, not only the docs. The docs say what was meant;
the code says what is there. Where they differ, the code wins. Write down
the difference at the end of your summary, so the docs can be fixed.

- **The layout:** the root `Cargo.toml` (the workspace), `crates/*`,
  `apps/desktop` (the window, in React) and `apps/desktop/src-tauri` (the
  app's Rust side, outside the root workspace), `packages/*`, `brand/`,
  `scripts/`.
- **Entry points:** `src-tauri/src/main.rs` and `lib.rs` (setup, the
  commands registered with Tauri, `sawmill mcp`), `apps/desktop/src/main.tsx`
  and `App.tsx`, `packages/editor/src` (what it exports).
- **The boundaries:** the Tauri commands and events (`src-tauri/src/commands/`,
  `api.ts` in the window), the MCP tools (`src-tauri/src/mcp/`), the
  AI programs the app starts (`src-tauri/src/ai/`), git
  (`crates/docsync/src/git/cli.rs`), GitHub, the updater.
- **The data:** the files in a workspace ("On-disk format" in
  `docs/sync-design.md`) and on the device (settings, `.docsync/`).
- **Dependencies:** each `Cargo.toml` and `package.json`. Name the ones that
  shape the design (Tauri, Milkdown/ProseMirror, git as a program), not
  every crate.
- **Build and release:** `.github/workflows/`, `tauri.conf.json`,
  `apps/desktop/git.json`.
- **The docs:** `README.md`, `apps/desktop/README.md`, `docs/*-design.md`,
  `docs/markdown.md`, `docs/decisions.md`, `SECURITY.md`, the gotchas in
  `.agents/skills/sawmill-guidelines/SKILL.md`.

For a whole-repo read, fan the reading out (an Explore agent per part)
only when asked to use agents; otherwise read it yourself, part by part.
`ls`, `grep -n "pub fn\|pub struct\|pub enum"` and the `mod` lines show a
module's shape faster than reading every file.

### What the document holds

In this order. Keep each part as short as it can be while still true;
link to a design doc for detail instead of repeating it.

1. **In one paragraph:** what the app is and the few ideas everything
   rests on (plain files in git, one repository per space, the app owns
   sync, agents through Claude Code or Codex over MCP).
2. **Concepts:** the things the code is about (space/workspace, page,
   database, row, view, agent, run, inbox item, chat, person, device,
   remote …), one line each, and a **class diagram** of how they relate:
   what holds what, what refers to what, which are files and which only
   live on the device. Use the code's names, and the product's word
   beside it where they differ.
3. **Parts:** the processes and modules (the window, the editor package,
   the Tauri backend, `docsync`, the MCP server, the AI providers, git,
   GitHub, the cloud folder or remote) and what each is responsible for,
   with a **component diagram** (a Mermaid `flowchart`) showing who calls
   whom and over what (Tauri command, event, MCP over stdio, a process, a
   file, HTTPS).
4. **Where things live:** a table from responsibility to folder or file,
   so a reader knows where to look for a change.
5. **Flows:** a **sequence diagram** for each of the few paths that matter
   most, as they run now. At least: opening the app to the first page,
   an edit being saved and synced (and a conflict), an agent run (the app
   starting `claude`, the MCP server writing through `SyncEngine::edit`,
   the window hearing of it). Add one for any other path that crosses
   three or more parts.
6. **State and data:** what is in the workspace's files, what is on the
   device only, what is in memory, and who may write each (the window,
   the sync worker, the MCP server).
7. **Concurrency:** the processes and threads (the sync worker, the folder
   watcher, the MCP server as another process), the sync lock, and how
   they hear of each other's changes.
8. **Security boundaries:** what the window, an agent and a repository may
   reach, briefly, pointing to `SECURITY.md` and the housekeeping skill's
   security questions.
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
  docs/architecture.md -o <scratchpad>/out.md </dev/null` renders every
  block, and fails on one that doesn't parse. If that can't run, keep to
  plain syntax (no HTML in labels, quote labels with brackets or
  parentheses: `A["sync (git)"]`).

### Updating

When `docs/architecture.md` exists, don't rewrite it from scratch. Find
what changed since the commit it names (`git log --stat <commit>..HEAD`,
`git diff --stat <commit>..HEAD`), check each part of the document against
the code it describes, and change only what is no longer true or is
missing. Then update the commit and date at the top.

### Style

The repo's docs are plain and short: short sentences, the product's words
("space", "this device"), no marketing. Link to code as
`` `path/file.rs` `` and to other docs with relative links. Link the
document once from `README.md`, under "Building it".

## Job 2: review

Review the design as it is in `docs/architecture.md` and the code, the
whole system, not one change (the housekeeping skill covers a change).
Know what the app is for before judging it: `docs/product-design.md`,
`docs/roadmap.md` (what comes next, so a suggestion doesn't fight it) and
`docs/decisions.md` (what was chosen on purpose, and why: don't suggest
undoing a decision without saying why its reason no longer holds).

### The questions

1. **As simple as it can be?** Can parts, layers, concepts, file formats,
   processes or code paths be combined or removed without losing what they
   do? Are there two ways of doing the same thing (two kinds of storage,
   two event mechanisms, two places that know a format)? Is there
   machinery for a case that doesn't happen?
2. **Concepts clear?** Is every concept the product needs represented
   once, under one name, with clear relationships? Look for a concept that
   lives only implicitly (spread over flags or conventions), one with two
   names (workspace/space, task/agent), a relationship nobody owns, and
   code whose names don't match the product's words.
3. **Flexible, cheaply?** Are there small changes that make likely next
   steps (the roadmap's) easier without building for them now: a seam
   between two parts, a format with room for a field, a hard-coded choice
   that could be a setting? Only suggest what costs little today. KISS
   and YAGNI win over "for later".
4. **Faster or cheaper?** Work done more often than needed: git or file
   calls repeated, whole-workspace scans, rereading what's cached, waking
   on every file change. AI cost: tokens sent each turn (instructions,
   tool lists, page contents), model choice, sessions not reused. Startup
   time. Size of the app and of a workspace's history. Say how you know
   (a measurement, a log line, the code path), and how big the win is.
5. **Easier to change?** Modules too big or with mixed concerns, coupling
   through internals, knowledge kept in two places (the window and the
   backend both knowing a format), missing tests around a boundary, a
   gotcha that keeps biting (the sawmill-guidelines list is a good source:
   a gotcha the design could remove is worth more than one to remember).
6. **Anything else** you notice: security boundaries that are wider than
   needed, failure handling (what happens offline, on a full disk, when
   `claude` is missing), docs that disagree with the code.

### What to report

Report to the maintainer in the conversation. Change no code, and open no
issues, until the maintainer says which suggestions to take. Then each
taken one becomes an issue (sawmill-guidelines, "Tracking work in GitHub
issues"), and a change of direction a dated entry in `docs/decisions.md`.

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

Security problems follow `SECURITY.md`: describe them to the maintainer,
never in a public issue.
