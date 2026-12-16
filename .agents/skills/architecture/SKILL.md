---
name: architecture
description: Write or update docs/architecture.md, the description of how the project is designed and built (text and Mermaid diagrams, from the code and the other docs), and review that design to suggest improvements. Use when asked to describe, document, explain or map the architecture or design of the project, to bring that document up to date, or to evaluate or review the design or architecture.
---

# Architecture

Two jobs. Do the one you are asked for. A review starts with the first job,
so that it works from a current document.

`docs/architecture.md` describes how the system is set up **now**, for
the maintainer and coding agents. It is not a plan: the plan is in
`docs/roadmap.md`, and the reasons for choices in `docs/decisions.md`.
The project's details are under "Architecture" in the `project` skill;
where it says more, it wins.

## Job 1: describe

- **New document:** start from
  `.agents/skills/architecture/templates/architecture.md`, and follow the
  notes in it.
- **Existing document:** do not rewrite it. List what changed since the
  commit it names (`git log --stat <commit>..HEAD`), check each section
  against the code it describes, and change only what is no longer true
  or is missing. Then update the commit and date at the top.
- **Sources:** the code, not only the docs. Start from the places the
  `project` skill names; otherwise the layout, entry points, boundaries
  (APIs, IPC, events, CLIs, databases, queues, child processes, outside
  services), stored data, the dependencies that shape the design,
  `.github/workflows/`, `README.md`, `docs/`, `SECURITY.md` and the
  gotchas. `ls`, `grep -n` for public names and the imports show a
  module's shape fast. Use one agent per part only when asked to.
- **Where docs and code differ, the code wins.** Fix a small difference in
  the other doc or comment in the same change. Open an issue for one that
  needs more than a few lines. Name both in your summary.
- **Check:** `sh .agents/skills/architecture/check-names.sh` lists each
  path and name in backticks that the repo does not have, and fails when
  a Mermaid diagram does not parse or mermaid-cli cannot run. Fix or remove each one, except files
  the app writes at runtime. Without mermaid-cli, keep the diagrams to
  plain syntax: no HTML in labels, and quote a label with brackets or
  parentheses (`A["sync (git)"]`). Also grep the names in diagrams that are not
  in backticks.
- **Style:** short sentences, the product's words, no marketing. Link code
  as `` `path/file` `` and other docs with relative links. Link the
  document once from `README.md`, where the `project` skill says.

## Job 2: review

Follow `.agents/skills/architecture/references/review.md`. Change no code
and open no issues until the maintainer says which suggestions to take.
