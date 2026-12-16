# Reviewing the architecture

Review the design in `docs/architecture.md` and the code as a whole, not
one change. The questions of the `housekeeping` skill apply too, at the
scale of parts. First learn what the project is for: `README.md`, any
product doc, `docs/roadmap.md` (so a suggestion does not fight the next
steps) and `docs/decisions.md` (never suggest undoing a decision without
saying why its reason no longer holds).

## The questions

1. **Fewer parts?** Can parts, layers, processes or file formats be
   combined or removed without losing what they do? Are there two ways
   of doing one thing (two kinds of storage, two event mechanisms, two
   places that know a format)? Is there machinery for a case that does
   not happen?
2. **Concepts clear?** Is each concept the product needs represented
   once, under one name, with clear relationships? Look for a concept
   spread over flags or conventions, one with two names, a relationship
   nobody owns, and code names that differ from the product's words.
3. **Seams in the right places?** Does each boundary sit where the system
   changes, and is it small? Look for parts that reach into each other's
   data, a boundary no test covers, and a gotcha in the `project` skill
   that the design could remove. For the roadmap's next steps, suggest
   only a change that costs little now.
4. **Cost across the whole?** Look for what shows only end to end: the
   same work in several parts, whole scans, waking on every change,
   startup time, the cost per use of paid services and AI (tokens per
   call, model choice, sessions not reused), the size of the build and
   of the stored data. Say how you know (a measurement, a log line, the
   code path) and how big the win is.
5. **Anything else:** security boundaries wider than needed, and failure
   handling (offline, a full disk, a missing service or program).

## The report

Report to the maintainer in the conversation. For each suggestion:

- **What** in one line, and **where** (files, parts of the diagram);
- **Why:** the problem it solves, with the evidence;
- **Cost and risk:** small, medium or large, and what could break;
- **Gain:** what gets simpler, faster or cheaper, as concretely as you
  can.

Order them by gain for the cost, best first, and keep the list to the
few that matter most. Group them by question, and say for each question
without a suggestion that you found nothing. When the design holds up,
say "no changes needed".

After the maintainer picks suggestions, each becomes an issue ("Tracking
work in GitHub issues" in the `guidelines` skill), and a change of
direction becomes a dated entry in `docs/decisions.md`. A security
problem goes only to the maintainer ("Security problems" in the
`guidelines` skill).
