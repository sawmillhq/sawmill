# Tasks: work with an end, in steps

**Status: steps 1 to 3 of the [order](#order) are built** (#380, #448,
#387): the `task` field, a task for every skill started and every Inbox
item reported from a conversation without one, `finish`, Activity listing
tasks, steps an agent plans and a person changes, and the Inbox by task.
So is marking a task done (#386). The main
choices were decided on 2026-12-14 ([Decided so far](#decided-so-far));
the rest is the design proposed to go with them, not confirmed point by
point. It builds on
[product-design.md](product-design.md) and
[agents-design.md](agents-design.md), and says at the end what it changes
in them.

## The problem

Today a conversation stands in for a task, and a task is more than one
conversation:

- **Work is spread over several conversations.** The email agent's 8:00
  start is one conversation. Each answer given in the Inbox starts
  another, which nobody has to open. Nothing ties them together.
- **Inbox items belong to an agent,** not to the work they came from. Six
  replies to approve don't say they are this morning's round, or how many
  of the round are left.
- **Nothing says "this is finished".** Activity shows which conversations
  ended, not whether the work did: whether every approved reply was sent,
  or one failed after its conversation was already out of sight.
- **Work in steps has no place.** A video goes through scripting,
  recording, editing, thumbnails, uploading and shorts, over weeks, by a
  person and several agents. Where it stands is in someone's head.
- **Conversations stay on one device,** so on another device even less of
  the work shows.

## Decided so far

Decided on 2026-12-14:

- **A task is a page,** with its steps kept in the page's `meta.json`
  ([The format](#the-format)). Not a file of its own.
- **Every skill that is started makes a task,** the scheduled ones too,
  so every piece of work can say it's done
  ([When there is a task](#when-there-is-a-task)).
- **One list in the sidebar.** Activity holds the tasks and the chats
  that belong to none, not a list for each
  ([Activity lists the work](#activity-lists-the-work)).
- **A person's step isn't an Inbox item.** "Your turn: Record" shows on
  the task and in Activity. The Inbox stays for what's answered in a
  click.
- **A person starts the next step,** with "Start". A step can be set to
  start by itself when the one before is done.
- **"Start" and "you check" are what the app holds back.** "Asks first"
  as an item of its own was dropped the same day: the app can't stop
  what a running agent does through its scripts, but it decides when a
  step starts and when it counts as done
  ([agents-design.md](agents-design.md#asks-first)).

## The idea

A **task** is a piece of work with an end. It has a title, a text that
says what is wanted, and steps. It gathers everything done for it, and it
says where it stands.

A **step** is one part of a task: one job for a person or for an agent.
Every task has at least one.

| | Today | With tasks |
|---|---|---|
| Conversation | Stands alone, on one device | Can belong to a task, and to one of its steps |
| Inbox item | Belongs to its agent | Also belongs to the task it came from |
| Run record | Designed, not built | Says which task and step it worked on |
| Page | Something a conversation is about | What a step made or changed, linked from the step |

A chat is talk; a task is work that has to end. Asking Sawyer a question
stays a chat. Handling this morning's email and producing episode 42 are
tasks.

**A task is a page.** Its title is the page's title and its text is the
page's text: the brief, notes along the way, and the result. Its steps
are kept with the page, as a row's properties are
([The format](#the-format)). So a task is edited, linked with `[[`,
found by search, shown beside a conversation and moved to the Trash as
any page is, and a database's row can be a task
([Workflows](#workflows)). This follows what was decided for skills on
2026-12-11: what looks like a page is one.

The page also solves something conversations can't: it syncs. What an
agent writes there (what it did this round, where the rough cut is) shows
on every device, and it's what the next conversation reads, with another
agent or on another day. The task is the memory the conversations share.

## When there is a task

- **A skill is started:** by its button, by "Run", or by a schedule. The
  task is named after the skill and what it's about: "Triage the inbox,
  Mon 8:00", "Check the hook: Ep. 42". It has one step, the skill.
- **A person makes one:** "New task" in Work, with a title and, if they
  like, steps. Or "Add to a task" on a conversation with an agent that
  works on none (#428): it joins an open step of one of the tasks, or
  "New task" makes a task of it, with one step for
  its agent.
- **An agent makes one** in a conversation, when what was asked takes
  several steps or won't end in this conversation. It says so, and the
  steps show in the conversation.
- **The app makes one** when a conversation without a task reports an
  Inbox item: from then on the work outlives the conversation. So every
  Inbox item has a task, and its answer carries on in that task.
- **A row is added** to a database that is a workflow
  ([Workflows](#workflows)).

Anything else stays a chat, as today.

## Where a task stands

Nobody sets a task's state. It follows from its steps and from what is
open in it, in this order:

| State | When |
|---|---|
| **Needs you** | One of its Inbox items is open, one of its conversations asks something, or the next step is a person's ("Your turn: Record") |
| **Working** | One of its conversations is at work, on this device or another |
| **Stuck** | Its last conversation failed or was stopped, and steps are left |
| **Ready** | Nothing moves and the next step is an agent's: "Next: Thumbnail", with "Start" |
| **Done** | Every step is done or skipped, and nothing of it is open, or someone marked it done |

A step is done when someone says so:

- **An agent finishes its step** with a line on what came of it and the
  pages it made ("Rough cut ready, 11:42"). Until it does, the step is
  open, however its conversation ended.
- **A person ticks a step,** theirs or an agent's, or skips it.
- **The app never guesses.** A conversation that ends without finishing
  its step, with nothing open, leaves the task at "Needs you: is this
  done?", with "Mark done" and "Carry on". "Done" on a task then always
  means someone said so, and nothing is still waiting or at work.
- **A step can wait for a look.** A step set to "you check" isn't done by
  its agent: finishing it leaves an Inbox item, "Edit is ready: look at
  the rough cut", answered with "Looks good" or in a few words.
- **Done can be undone.** Unticking a step, or a new conversation in a
  finished task, opens it again.

Steps have an order, which is the plan, and no rules about it: a step can
start while an earlier one is open (the thumbnail while the edit runs).
An agent sees the whole task, so it can say when it's too early.

### Marking a task done

Decided on 2026-12-14 (#386). Work often ends before every step does: the
rest isn't needed any more, or it was done another way. **"Mark as
done"**, a button by the task's progress line, says so, whatever its
steps say. Scheduled tasks work the same way.

- **Its open steps become skipped,** not done, so it stays clear what
  was really done.
- **What's still open of it is asked about first:** its open Inbox items
  leave the Inbox, and its conversations at work are stopped.
- **It's done at once,** and listed under "Done tasks" ([Activity lists
  the work](#activity-lists-the-work)).
- **"Reopen" undoes it,** skipped steps and all, and so does a new
  conversation in it, as "Done can be undone" above.
- **It's kept as what someone said:** a `done` field in the task (when,
  and by whom), as a step keeps `done` and a skipped step `skipped`, so
  it syncs.

## In the window

### Activity lists the work

Activity in Work's sidebar lists tasks and the conversations that belong
to none, in the order it has today: what needs you, what is at work, what
finished since it was seen, then the last others.

```text
| Inbox                4 |
| [ New chat           ] |
| v Activity             |
|   ! Ep. 42         4/7 |
|   ~ Email, Mon 8:00    |
|   ✓ Posts for Ep. 41   |
|     Title ideas        |
|   All activity         |
```

- **A task is one row,** with its state and how far it is. The six
  conversations of an email round are no longer six rows.
- **Its conversations fold out under it,** as skills do under an agent:
  by themselves while the task or one of them is open, with the open one
  marked (2026-12-17), so it's clear which shows and which others there
  are; the person can still fold them in.
- **A task with one step and one conversation looks as a conversation
  does today,** and a click opens that conversation. Nothing gets heavier
  for simple work.
- **"All activity"** lists every task and chat still going on, and the
  chats that finished, to search and filter by state, agent and space.
- **"Done tasks"**, under it, lists the tasks that are done, the last
  done first. It opens from there, and can be reopened. Decided on
  2026-12-17 (#428): a done task also stays in Activity, among what's
  done, as a finished conversation does, and leaves the sidebar only as
  newer work pushes it out of the last few listed. It used to leave once
  seen, which happened at whatever click next updated the sidebar.

### The task

A task opens in Work's main pane, as a skill does. Under its title are
its steps, then its text, then a message box.

```text
| Ep. 42: Git worktrees explained           4 of 7 · Needs you  [...] |
| Content · started 2 Dec                                              |
|                                                                      |
| ✓ Script       You, Script coach   1,840 words            [Script]   |
| ✓ Hook check   Script coach        Rewrote the first line            |
| ✓ Record       You                 5 Dec                             |
| ~ Edit         Video editor        Working, on Arjan's Mac mini      |
| ! Thumbnail    Thumbnails          Needs you: pick one of three      |
| o Upload       Video editor        You check                         |
| o Shorts       Shorts                                      [Start]   |
| + Add a step                                                         |
|                                                                      |
| Aim for 12 minutes. The sponsor read goes after the intro.           |
|                                                                      |
| Ask about this task...                                               |
```

- **A step's row says who does it, where it stands and what came of
  it.** A person's step has a box to tick. An agent's step that hasn't
  started has "Start", which starts its skill in a conversation on that
  step.
- **A step folds out** to its conversations, its Inbox items and the
  pages it made. A conversation on another device is listed with that
  device's name and what it did; it opens only there.

```text
| v Edit         Video editor        Working, on Arjan's Mac mini      |
|     ~ Rough cut                    Today 9:12, on Arjan's Mac mini   |
|     ✓ Remove the silences          Yesterday, on this device         |
|     New chat on this step                                            |
```

- **What's picked opens beside,** as from any list: a conversation or a
  page in the side pane, with the task keeping its place. An Inbox item
  opens in the Inbox, where it holds its conversation
  ([product-design.md](product-design.md#the-inbox)).
- **Steps are edited in place:** add, rename, drag to another place, set
  who does it (a person, or an agent and one of its skills), remove.
- **The message box starts a conversation in the task:** with the agent
  of the step that's next, or one picked with `@`.

### In a conversation

A conversation that belongs to a task says so at its top, with the steps
as one line, so where the work stands shows without leaving it:

```text
| Ep. 42 › Edit › Rough cut                                    [...] |
| Script ✓  Hook check ✓  Record ✓  Edit ~  Thumbnail !  Upload  Shorts |
```

The task's name leads to the task, and a step in the line to that step.
The message box says "About: Ep. 42 · Edit".

Where the task has more than one conversation, they are all listed under
that line, "2 conversations in this task", each with its step (where
there are several) and when it was last answered, and the one showing
marked "Showing". A click on another shows it in this one's place. The
list is the same whichever of them is open. Decided on 2026-12-17: before,
only a task of one step listed them, with the open one barely marked, so
a click on "the other one" seemed to make the conversation disappear.

A long list there, of conversations or of a task's Inbox items, shows its
first three and "Show 9 more"; all of it scrolls inside a few rows, so the
conversation keeps its room. It starts open when the one showing is past
the first three. Decided on 2026-12-22: twelve Inbox items left the
conversation a few lines.

### In the Inbox

- **A card names its task,** and how far it is: "Email, Mon 8:00 · 2 of
  6 answered".
- **Items of one task stand together,** under one line for the task.
  This is the grouping left open for the email agent
  ([agents-design.md](agents-design.md#open-issues)): the task is the
  group, and "Send all" can be per task.
- **An answer carries on in the task,** in a conversation on the item's
  step: from 2026-12-17 (#428) the one the items were reported in, when
  it's on this device and not answering, so the agent has its context
  and the task one conversation more at most. A chat about an item is
  on its task too. When the last answer's work is finished, the task is
  done, and that is where to look for whether every reply went out.
- **The empty Inbox's overview** lists tasks, not conversations: done
  today, at work, ready for their next step.
- **Grouping can be turned off** from the Inbox's header ("By task" or
  "One list", per device, by task at first): as one list, a card names
  its task on its line.

### In Library

A task made in Work stays out of Library's page tree, as skills do;
search finds it, and it opens in Work. A row that is a task is in its
database, and its page shows the same steps under its title.

## Two examples

**The morning's email.** At 8:00 the schedule starts "Triage the inbox".

1. The app makes the task "Triage the inbox, Mon 8:00" with one step, and
   starts the conversation on it. Activity: one row, working.
2. The agent archives 14 emails and reports six replies to approve. The
   row says "Needs you", and the Inbox shows the six under the task.
3. "Send all" answers them. One conversation in the task sends five and
   skips one, writes what it did in the task's text and finishes the
   step: "14 archived, 5 sent, 1 skipped". The row gets its green tick.
4. Had one failed to send, the step stays open and the row says "Stuck:
   1 reply not sent", with the conversation to open and "Try again".

At 16:00 the next start makes its own task. An item of the morning that
still waits keeps the morning's task open until it's answered or
withdrawn.

**A video.** "New task", or a new row in Videos, with the seven steps.

- Scripting takes three conversations with Script coach over a week. All
  three are under "Script", and the step links the script's page.
- "Record" is the person's: the task says "Your turn: Record" until they
  tick it.
- "Edit" runs on the Mac mini for an hour. The laptop shows "Working, on
  Arjan's Mac mini", and afterwards the step's line and the page with the
  editor's notes.
- "Thumbnail" started meanwhile and left an Inbox item with three to
  choose from.
- "Upload" starts when the person presses "Start", and is set to "you
  check": the video goes up unlisted, and the step is done when they
  have looked at it.
- Any day, the task's row and the line of steps say where the video is.

## What an agent gets

With each question in a task, as it gets its notes and its open Inbox
items today:

- the task's title and text;
- every step: who does it, whether it's done, what came of it and the
  pages it links;
- the step this conversation is on.

It doesn't get the other conversations. What the next step needs has to
be in the step's result, the task's text or a page, which is also what
makes it show on other devices.

Two tools, beside `report` and `withdraw`:

- **`plan`** sets or changes the steps that aren't done yet: titles,
  order, who does each. In a conversation without a task it makes one.
- **`finish`** marks the conversation's own step done, with one line on
  the result and the pages it made. It refuses another step's, and a step
  set to "you check" becomes an Inbox item.

`report` stays as it is: the app adds the task and the step. How to work
in a task goes in the built-in skills, never shown
([agents-design.md](agents-design.md#built-in-skills)).

## The format

A task is a page whose `meta.json` has a `task` field, as a skill's has
`agent` and a row's has `row`:

```json
{
  "id": "<page-id>",
  "name": "Ep. 42: Git worktrees explained",
  "task": {
    "made": 1765700000,
    "by": {"person": "<person-id>"},
    "done": {"at": 1765800000, "by": {"person": "<person-id>"}},
    "steps": {
      "<step-id>": {
        "title": "Edit",
        "position": 4,
        "agent": "<agent-id>",
        "skill": "<skill page id>",
        "check": false,
        "done": {
          "at": 1765790000,
          "by": {"agent": "<agent-id>"},
          "result": "Rough cut ready, 11:42",
          "pages": ["<page-id>"]
        }
      }
    }
  }
}
```

- **Steps are keyed by id,** as columns and views are, so two devices
  that change different steps, or different fields of one, merge without
  a conflict.
- **Only what someone said is stored:** who does a step, that it's
  done or skipped (`skipped`, with `at` and `by`: by itself, or with
  every open step as the task is marked done), and that the whole
  task was marked done (`done` on the task). Working, needs you and stuck are worked out from the
  run records and Inbox items, so a device that dies can't leave a step
  "working" for good.
- **A step without `agent` is a person's.** Which person comes with
  people ([roadmap step 7](roadmap.md#7-spaces-people-and-the-inbox)).
- **`by`** is a person, an agent or a schedule.

What points at the task:

| | Where | Gains |
|---|---|---|
| A conversation | `.docsync/chats/<id>.json`, this device | `task`, `step` |
| A run's record | `agents/<agent>/runs/<run>.json`, synced | `task`, `step` |
| An Inbox item | `agents/<agent>/inbox/<item>.json`, synced | `task`, `step` |

- **A task lives in one space,** like any page, and its steps are done
  by that space's agents. Sawyer can work in a task of any space.
- **No new entity for sync.** A task is a page: it merges, restores and
  goes to the Trash as one. An older version of the app shows it as a
  page and leaves `task` as it is.
- **Tasks a schedule made are cleared** when finished, after their
  agent's "Keep" time, with its run records
  ([agents-design.md](agents-design.md#keeping-the-data-small)). Tasks a
  person made, and rows, are kept.

## Workflows

The sketch in [agents-design.md](agents-design.md#workflows) made a
workflow a database whose Status options are the steps. That gives one
current step and no place for who did what. With tasks:

- **A database can say its rows are tasks,** with the steps a new row
  starts with: for Videos, the seven above, each with its agent and
  skill or as a person's.
- **The board groups by the step a row is at,** the first that isn't
  done, so a column per step still shows where every video is.
- **A row's steps are its own from then on.** One video can skip Shorts
  or get a step added, without changing the others.
- **No separate builder:** the steps are set in the database's settings,
  in the same list a task has.

Outside a database, "Duplicate" on a task gives a new one with the same
steps, none done.

## What this changes elsewhere

- **"A task is a thread with an owner and a status"**
  ([product-design.md](product-design.md#the-model)) becomes: a task is
  a page with steps, and its threads belong to it.
- **Run records** ([agents-design.md](agents-design.md#runs-and-the-inbox))
  stay as designed and name their task and step. A run's summary and
  what it changed move to the step's result.
- **"Tasks" in step 7** of the roadmap becomes: a step is given to a
  named person. Whether it then shows in that person's Inbox is open.
- **Drafts:** a draft stays a run's, and its review shows in the task,
  on the step it belongs to.

## Order

Each step is useful without the next.

1. **Tasks around what exists.** The `task` field, a task for every
   skill started and every Inbox item reported, conversations and items
   that name their task, `finish`, and Activity listing tasks with their
   conversations under them. One step per task. This answers "is the
   email round done?".
2. **Steps.** `plan`, steps added and changed by hand, the task's view,
   the line of steps in a conversation, "Start" on a step, and what an
   agent is told about its task.
3. **The Inbox by task.** Items grouped under their task, and the empty
   Inbox's overview.
4. **On every device.** Run records written, with their task, so
   "working" and "stuck" show everywhere. Belongs with "Running an
   agent" in the roadmap.
5. **Workflows.** Rows as tasks, steps for new rows, the board by step.
6. **People.** Steps given to a person, with step 7.

## As built

Steps 1 and 2, as they differ from the design above or add to it:

- **One step at first.** A started skill's step is the skill; a task made
  by a report is named after the item, and so is its step. More come from
  a plan or from the person (below).
- **The conversation says its task** in a line under its title bar: the
  task's name, and "Done" with what came of it, or "Not done yet" with
  "Mark done". That is where "Needs you: is this done?" is answered for
  now; "Carry on" is the message box.
- **The MCP server is told the task** it works on (`--task <id> --step
  <id>`); a report without one makes the task, and the app takes it from
  the report's answer into the conversation. A report that updates an
  item of a task carries on in that task.
- **What an agent is told,** with each question: the task's title, its
  steps in their order (each with its id, who does it, whether it's done
  or skipped, what came of it and the pages it made), the step it's on,
  and the text of the task's page, up to 4,000 characters. How to work in
  a task and when to plan is the built-in skill `tasks`.
- **`plan`** (#448) takes the steps that aren't done yet, in their order:
  one with an `id` is a step the task has, one without is new, and an open
  step left out is removed. What's done or skipped stays, before the
  planned ones. `who` is "me" (the agent, when left out), "person" or
  another agent's name, and `skill` the title of one of that agent's
  skills. The conversation's own step has to stay in while it's open. In
  a conversation without a task it makes one, named `title`, and the
  conversation works on the first step that's the agent's: the app takes
  it from the plan's answer, as from a report's.
- **A person changes the steps in the task's view** (#448): "Add a step"
  under them, a person's at first; who does a step from its name ("You",
  or an agent, with one of its skills listed under it); and from a step's
  "…": rename (a double click on its title too), move up or down, skip,
  "Open again" for one that's done or skipped, and remove. Only a step
  nothing was done for can be removed, and never the last; a step with a
  conversation is skipped. A task marked done is left as it is until it's
  reopened. Reopening a task opens the steps that marking it done
  skipped, not one that was skipped by itself before.
- **"Start"** is on an agent's step without a conversation on this device:
  it asks the agent for the step's skill, or for the step by its title, in
  a new conversation on that step beside the task. From then on the step
  has "New chat on this step" and "Mark done". A person's step has "Mark
  done". Nothing starts by itself, and no step is "you check" yet (#450).
- **Where a task of several steps stands:** when its newest
  conversation's step is done, it waits for the first open step in the
  order: "Your turn: Record" for a person's, "Next: Thumbnail" for an
  agent's. Both count as waiting for the person, who starts the agent's
  too; there is no separate "Ready" state. While that conversation's own
  step is open, it's "Needs you: is this done?" or stuck, as before.
- **Activity lists a task only with a conversation on this device;** tasks
  on every device come with step 4. Conversations under a task say whether
  they work or wait; that it finished is the task's row to say.
- **A task of one step is its conversation** (#386): from Activity,
  "Done tasks", search or a link it opens as its newest conversation on
  this device, with all of the task at its top: where it stands, "Mark as
  done" or "Reopen", what came of it in full, its open Inbox items and all
  its conversations, the open one marked. Without a conversation here it opens as the task's
  view. Its top has "Add steps", which opens that view with the
  conversation beside it. In a conversation on a task of several steps,
  the top is the task's name, which leads to it, and whether this step is
  done, and under it the steps as one line (#448): each with a tick, a
  dash for skipped, or the sign of a conversation at work or waiting on
  it, this conversation's step in bold. A step in the line leads to the
  task, not to that step in it. The message box doesn't name the task.
- **The task's view** (#383) is in Work's main pane, from Activity, "Done
  tasks", search, a link or the task's name at the top of one of its
  conversations. The task is kept as a page, but it isn't shown as one
  (#386): a page's view left a one-step task mostly empty, with a hint to
  write in it, though nothing there is the person's to write. It's built
  to say where the task stands at a glance: its title, with where it stands
  ("1 in the Inbox", "Done, 1 skipped"), how far it is, when it started and
  "Mark as done" or "Reopen"; then its steps, each with who does it, where
  it stands (done with its result, at work, waits for you, stuck) and
  "Mark done" while it's open, its conversations on this device always
  shown under it (not folded), and "New chat on this step", which starts
  one beside the task on that step, with the step's agent or Sawyer for a
  person's. A conversation opens beside the task. In Activity a task's row
  opens the task once it has more than one conversation, and shows its
  conversations under it, as a page's pages; clicking the open task again
  shows or hides them. With one conversation it opens that conversation,
  as designed. Under the steps, its open
  Inbox items, which open in the Inbox, and what its agents wrote in it
  ("Notes"), only when there's something. A step that's done links the
  pages it made, which open beside. A task's title and text are read-only
  in the window: what's in them is its agents' to write. With
  one step, "Mark as done" is the only way to say it's done. Esc puts away the
  conversation beside it. No message box of its own yet, no "New task",
  no dragging of steps and no Inbox items under a step: those are #449.
- **Tasks a schedule made are cleared** once done and past their
  agent's Keep time (#382, #437): the conversations on a device that were
  in one stay, listed as conversations of no task.

## Open questions

- **The list of pages grows** by a page for every task. Clearing the
  finished ones a schedule made should keep that in hand; whether it
  does shows in use.
- **A person's step once people join.** Until then it stays out of the
  Inbox. Whether a step given to a named person then shows in that
  person's Inbox is decided with
  [step 7](roadmap.md#7-spaces-people-and-the-inbox).
- **How a workflow's steps start.** A step starts with "Start" unless
  it's set to start by itself. Which of the two the steps of a new row
  begin with is open.
- **A step that grows.** Editing a video may be a task of its own, with
  steps. Tasks inside tasks are left out until one is needed.
- **Who may change the steps.** An agent can change the plan of the task
  it works in. Whether that should ask first in a shared space is open.
