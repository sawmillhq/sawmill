<!--
Fill in each section from the code. Keep a section only when the project
has it: a library may need only In one paragraph, Concepts and Parts,
with its public API under Parts; a CLI or a small site In one paragraph,
one diagram and Where things live. Keep each section as short as it can be
while true, and link to a design doc for detail.

Diagrams: Mermaid in ```mermaid blocks, no pictures. One idea per diagram,
at most 12 boxes: split a bigger one. Label every arrow with what goes
over it. Use the code's names, so a reader can grep for them.

Delete this comment.
-->

# Architecture

Describes the code as of <`git rev-parse --short HEAD`>, <date>. The
architecture skill keeps it up to date.

## In one paragraph

<What the project is, and the few ideas everything rests on.>

## Concepts

<One line per thing the code is about, in the code's names, with the
product's word beside it where they differ. Then a class diagram: what
holds what, what refers to what, what is stored and what lives only in
memory.>

## Parts

<Each process and module and what it is responsible for. Then a component
diagram (a Mermaid flowchart): who calls whom, and over what: a function
call, HTTP, an event, a process, a file, a database.>

## Where things live

| Responsibility | Folder or file |
| --- | --- |
| <…> | `<path>` |

## Flows

<A sequence diagram for each path that matters most, as it runs now: the
ones the project skill lists, the start of the app or a request end to
end, and any other path that crosses three or more parts.>

## State and data

<What is stored and where, what lives only in memory, and who may write
each.>

## Concurrency

<The processes, threads or workers, the locks, and how they learn of each
other's changes.>

## Security boundaries

<What each part, user or outside program may reach. Link SECURITY.md if
there is one, and the security questions of the housekeeping and project
skills.>

## Build and release

<How it is built, tested in CI and shipped.>

## Known limits

<What the design does not do yet, or does simply on purpose, as facts,
with a link to the roadmap item or decision. Not review suggestions.>
