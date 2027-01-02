# Tasks: work with an end, in one project

**Status: built** (#380, #448, #387, #386, #314, #535): the `task` field,
a task for every skill started and every Inbox item reported from a
conversation without one, a checklist the agent and the person tick,
`finish` and "Mark as done", the sidebar listing tasks under their
project, "Done", and the Inbox by task. The main choices were decided on
2026-12-14 and changed on 2027-01-02
([Decided so far](#decided-so-far)): a task had steps, each for a person
or an agent, and is now a set of chats with a checklist, in one project.
What isn't built says so. It builds on
[product-design.md](product-design.md) and
[agents-design.md](agents-design.md), and says at the end what it changes
in them.

A note on words: the place work is in (its skills, notes, chats and
tasks) is a **project**, and the AI that does its work is the project's
**agent** (#534). The files and the code say `project` for the place
since #536 and #546, and `agent` for who acts or answers.

## The problem

Today a conversation stands in for a task, and a task is more than one
conversation:

- **Work is spread over several conversations.** The email agent's 8:00
  start is one conversation. Each answer given in the Inbox starts
  another, which nobody has to open. Nothing ties them together.
- **Inbox items belong to an agent,** not to the work they came from. Six
  replies to approve don't say they are this morning's round, or how many
  of the round are left.
- **Nothing says "this is finished".** The sidebar shows which conversations
  ended, not whether the work did: whether every approved reply was sent,
  or one failed after its conversation was already out of sight.
- **Work in parts has no place.** A video goes through scripting,
  recording, editing, thumbnails, uploading and shorts, over weeks. Where
  it stands is in someone's head.
- **Conversations stay on one device,** so on another device even less of
  the work shows.

## Decided so far

Decided on 2026-12-14:

- **A task is a page,** with what the app keeps of it in the page's
  `meta.json` ([The format](#the-format)). Not a file of its own.
- **Every skill that is started makes a task,** the scheduled ones too,
  so every piece of work can say it's done
  ([When there is a task](#when-there-is-a-task)).
- **One list for the work** (2026-12-27, #505). The sidebar has a row
  for each task and each chat that belongs to none, and never one for a
  task's chat. Since 2027-01-01 (#314) the rows are under their project,
  and what is done is under "Done"
  ([Work is listed by project](#work-is-listed-by-project)).

Decided on 2027-01-02 (#535,
[decisions.md](decisions.md#2027-01-02-projects-and-a-task-stays-in-one)),
in place of the steps a task had until then:

- **A task stays in one project.** It is that project's chats on one
  piece of work, and it never moves to another. No part of it is another
  project's agent's.
- **A task has a checklist, not steps.** Its items say what parts are
  completed, and nothing else: they have no order that matters, nobody
  owns one, and ticking one starts nothing.
- **Anyone ticks.** The agent, the person or both tick an item, and
  either takes a tick back.
- **A task is never done by its ticks.** It is done when someone says so:
  its agent, with `finish`, or the person, with "Mark as done".

What went with the steps: a step given to a person or to another agent,
a skill on a step, "Start", "Your turn", "Next", a step's result and the
pages it made, skipping a step, and "you check" (#450). A workspace kept
in the old format is converted when it's opened
([The format](#the-format)).

## The idea

A **task** is a piece of work with an end. It has a title, a text, its
chats, and a checklist. It gathers everything done for it, and it says
where it stands.

A **checklist** is the parts of the work, each ticked when it's
completed. It helps to see how far the work is. A task doesn't need one:
most tasks that a skill starts have none.

| | Before tasks | With tasks |
|---|---|---|
| Conversation | Stands alone, on one device | Can belong to a task |
| Inbox item | Belongs to its agent | Also belongs to the task it came from |
| Run record | Designed, not built | Says which task it worked on |

A chat is talk; a task is work that has to end. Asking Sawyer a question
stays a chat. Handling this morning's email and producing episode 42 are
tasks.

**A task is a page.** Its title is the page's title and its text is the
page's text: notes along the way, and the result. Its checklist is kept
with the page, as a row's properties are ([The format](#the-format)). So
a task is linked with `[[`, found by search and moved to the Trash as any
page is.

The page also solves something conversations can't: it syncs. What an
agent writes there (what it did this round, where the rough cut is) shows
on every device, and it's what the next conversation reads, on another
day or another device. The task is the memory its conversations share.

## When there is a task

- **A skill is started:** by its button, by "Run", or by a schedule. The
  task is named after the skill and when it started ("Triage the inbox,
  Mon 8:00"), and it is in the skill's project. It has no checklist
  until its agent or the person gives it one.
- **A person adds a conversation to one:** "Add to a task" on a
  conversation with an agent that works on none (#428). It joins an open
  task of its project, or "New task" makes a task of it.
- **An agent makes one** in a conversation, with `plan`, when what was
  asked has several parts or won't end in this conversation. The task is
  in the agent's project, with the checklist it planned.
- **The app makes one** when a conversation without a task reports an
  Inbox item: from then on the work outlives the conversation. So every
  Inbox item has a task, and its answer carries on in that task.

Not built: "New task" in Work (#449), and a database whose rows are
tasks ([Workflows](#workflows)).

Anything else stays a chat. A conversation with Sawyer is of no project,
so it joins no task.

## Where a task stands

Nobody sets whether a task is at work or waits. It follows from its
conversations and its Inbox items, as a conversation's own state does,
and never from its checklist:

| State | When |
|---|---|
| **Needs you** | One of its Inbox items is open, or one of its conversations asks something |
| **Working** | One of its conversations is at work, on this device |
| **Stuck** | Its newest conversation failed or was stopped, and the task is open |
| **Finished** | Its newest answer ended and wasn't seen yet |
| **Open** | Nothing moves, and nobody said it's done |
| **Done** | Someone said so, and nothing of it is at work or waits |

- **Done is what someone said.** The agent says it with `finish`, with
  one line on what came of it, once what was asked is carried out. The
  person says it with "Mark as done". The app never guesses: an answer
  that ended leaves the task open, and so does a checklist with every
  item ticked.
- **Done can be undone.** "Reopen" opens it again, and so does saying
  more in one of its conversations, or a new conversation in it
  (2027-01-01, #314). The task is then back under its project.
- **Where a task stands is known only with a conversation on this
  device.** A task without one is listed under its project without a
  sign. "Working" and "stuck" on every device come with run records
  ([Order](#order)).

### The checklist

- **An item is a title and a tick.** Who ticked it and when is kept with
  the tick. It has no owner, no skill and no result.
- **A tick starts nothing and ends nothing.** It doesn't start a
  conversation, and the last tick doesn't make the task done.
- **Anyone ticks, and a tick can be taken back:** the person with the
  item's box in the task, the agent with `tick`. When two devices tick
  the same item, the first tick is kept.
- **The order is only how it shows.** Items can be done in any order. The
  person moves one up or down, and the agent gives them in the order it
  likes.
- **The person changes it in the task:** add, rename, move, remove. The
  agent changes it with `plan`, which takes the whole list: an item it
  names by id keeps its tick, one it leaves out is removed.
- **It can change when the task is done too.** A part ticked afterwards
  doesn't open the task.

### Marking a task done

Decided on 2026-12-14 (#386). Work often ends before every part does: the
rest isn't needed any more, or it was done another way. **"Mark as
done"**, a button at the task's top and in its row's menu, says so,
whatever its checklist says. Scheduled tasks work the same way.

- **The checklist stays as it is.** Done ticks nothing, so it stays
  clear what was really completed.
- **What's still open of it is asked about first:** its open Inbox items
  leave the Inbox, and its conversations at work are stopped. When the
  agent says it's done, with `finish`, its Inbox items stay: the task is
  under "Done" once they're answered.
- **It moves from its project's list to "Done"**
  ([Work is listed by project](#work-is-listed-by-project)).
- **"Reopen" undoes it,** and so does a new conversation in it or saying
  more in one of its conversations.
- **It's kept as what someone said:** a `done` field in the task (when,
  and by whom), so it syncs.

## In the window

### Work is listed by project

Work's sidebar lists the work under the project it is in, one row for
each task and each conversation that belongs to no task, and what is done
under one "Done" at the bottom. Decided on 2027-01-01 (#314,
[decisions.md](decisions.md#2027-01-01-work-is-arranged-by-agent-as-t3-codes-projects-are)).
The conversations with Sawyer are of no project and come first, without a
row over them, as the threads of no project do in T3 Code (2027-01-02).
Before, "Ongoing" (2026-12-27, #505) was one list for all projects, which
kept what had finished until it was looked at and then only the last few:
a row went away because someone opened it.

```text
| [ New chat           ] |
| Inbox                4 |
| * Title ideas          |
| o Email             () |
|     Triage, Mon 8:00 ! |
|     Reply to Anna    ✓ |
|     Show 3 more        |
| o Video editor         |
|     Ep. 42           ~ |
| + New project          |
| Snoozed              2 |
|                        |
| Done                 1 |
| Trash                  |
```

- **A conversation of no task has a row like a task's** and opens in the
  same place, without the task's top. Made a task, its row becomes the
  task's.
- **A task's conversations never have a row of their own.** They are in
  the task.
- **A row is under the project the work is in.** A conversation's agent's
  project, and a task's own project, which it never leaves (2027-01-02,
  #535). A task of no project, from before tasks stayed in one, is with
  the conversations with Sawyer.
- **A conversation with Sawyer is of no project.** It is at the top level,
  over the projects, with Sawyer's sign where a project has its icon, and
  so are one that is making a new project and what was with the agent of
  one that is gone. Sawyer has no row: "New chat" starts a conversation,
  and the projects' rows each start one with that project's agent. For a
  day (2027-01-01) Sawyer had a row with a list under it, like a project.
- **Looking never moves a row.** What waits for a person or is stuck
  comes first, then what is at work, then the rest, the newest first,
  whether it was seen or not. A green tick and a bold title say an
  answer wasn't seen yet, and only they go away when it is.
- **A list shows all that moves and the newest six of the rest,** then
  "Show 3 more", and so do the conversations with Sawyer. A project's
  work folds away under its row, which then has the signs of it.
- **A task without a conversation on this device is listed too,**
  without a sign, since this device can't tell whether it is at work on
  another. Its open Inbox items are in the Inbox.

### Done

Decided on 2027-01-01 (#314). Work is done when someone says so, and then
it leaves its project's list for "Done", whoever it was with.

- **A task is done** when its agent or a person said so
  ([Where a task stands](#where-a-task-stands)), and nothing of it is at
  work or waits in the Inbox.
- **A conversation of no task is done when a person marks it,** with
  "Mark as done" in its title bar or in its row's menu, **or when its
  agent does,** with `finish`, as it says a task is done
  ([What an agent gets](#what-an-agent-gets)). An answer that only ended
  isn't done: the app never guesses here either.
- **It's kept with the conversation,** on this device, as the
  conversation is (`done`, when). A task's is the task's, and syncs.
- **Saying more brings it back.** A question in a done conversation
  opens it again, and so does one in a done task ("Done can be undone").
  "Reopen" does the same without a question: in the conversation's title
  bar, on the task, and on a row of "Done".
- **"Done" is one row at the bottom of Work's sidebar,** with the count
  of what was done since it was last looked at: what an agent finished
  by itself shouldn't be missed. It opens a list of everything done, the
  one done last first, with a search in the titles, which finds a task's
  conversation under its task's name ("Ep. 42 › Write the script") and
  opens it there. What's on a checklist isn't searched. A conversation of no task can be deleted from there, and from
  its row's menu.
- **There is no list of everything any more.** "Show all" and "All
  work" are gone: what isn't done is under its project, all of it behind
  "Show more".
- **What is done is cleared after the workspace's Keep time**
  (2027-01-02), as the rest of what agents finished is
  ([agents-design.md](agents-design.md#keeping-the-data-small)): a
  conversation that long after it was done, and one whose task is gone
  that long after its last answer, since the task was cleared or
  deleted and its conversations would otherwise be back as chats of no
  task. Each device clears its own conversations, which don't sync.
  Cleared is gone, not in the Trash. A done task is cleared as before:
  only one a schedule started.

### Snoozed

Decided on 2027-01-01 with the rest
([decisions.md](decisions.md#2027-01-01-work-is-arranged-by-agent-as-t3-codes-projects-are)),
built on 2027-01-02 (#544). Work that can wait is put away until a time,
so the lists show what there is to do now.

- **A row's menu puts it away:** "Snooze for 3 hours", "Snooze until
  tomorrow" and "Snooze until Monday", the last two at 9:00. A task and a
  conversation of no task can be put away, unless it is done or needs a
  person now.
- **It leaves its project's list for "Snoozed",** a row after the
  projects that is only there while something is put away, with the
  count. Opened, it lists what is away, whoever it's with, the first
  back first, each with when that is ("15:30", "tomorrow, 9:00"). It is
  folded when the window opens.
- **It comes back at its time, or sooner:** when it waits for a person
  or is stuck, and when a person asks something in it. "Unsnooze" in its
  row's menu brings it back at once. Back, it stays: answering what it
  waited for doesn't put it away again.
- **An answer doesn't bring it back.** Work that is put away while its
  agent is still at it stays away when the answer ends; the green tick
  is on its row when it's back.
- **Only the sidebar's lists change.** It can still be opened from
  "Snoozed", its Inbox items are in the Inbox, and a schedule still
  starts its skill.
- **It's kept on this device,** as what was seen is, and doesn't sync:
  putting work away is one person's view of it, and a conversation is
  on one device. A task put away on one device is still listed on
  another.
- **Not yet:** a time of one's own choosing, and putting away from the
  title bar.

### The task

A task opens the same way from everywhere (the sidebar, the Inbox,
"Done", search, a link): in the main pane, on one of its conversations,
with the task at the top. Decided on 2026-12-27 (#505), and without steps
since 2027-01-02 (#535).

```text
| Ep. 42: Git worktrees explained            [Mark as done]  [...] |
| Open · 2 of 5 ticked · started 30 Dec   Notes                    |
|                                                                  |
| [x] Script                                                       |
| [x] Record                                                       |
| [ ] Rough cut                                                    |
| [ ] Thumbnail                                                    |
| [ ] Upload and schedule                                          |
|  +  Add an item                                                  |
|                                                                  |
| 2 conversations in this task                                     |
|   Make the rough cut                                    Showing  |
|   Write the script                                       31 Dec  |
| ---------------------------------------------------------------- |
|                                          Make the rough cut      |
| The rough cut is ready: 11:42...                                 |
| Ask Video editor...                                              |
```

- **The conversation it opens on:** one that waits for the person, then
  one at work, then its newest.
- **The top is the same over each of its conversations:** its name, where
  it stands, how much of its checklist is ticked, "Mark as done" or
  "Reopen", the checklist, its open Inbox items, and its conversations
  when there are more than the one showing. A click on another
  conversation shows it in the same place; each is a place for back and
  forward. Nothing of a task opens beside it, except a page.
- **The checklist is ticked and changed in place:** a box for each item,
  a double click or "…" to rename it, and "…" to move it up or down or
  remove it. "Add an item" is at its end, and a task without a checklist
  has "Add a checklist". A long one scrolls.
- **"…" on the task** starts a new chat in it, with its project's agent,
  and moves the conversation showing to the Trash.
- **A long list shows its first three** and "Show 9 more" (2026-12-22),
  for the Inbox items and the conversations.
- **"Notes"** shows what its agent wrote in the task, when there is
  something. A task's title and text are read-only in the window: what's
  in them is its agent's to write.
- **A task without a conversation on this device** shows its notes, or
  "New chat" to start one.

### In the Inbox

- **A card names its task,** and how much of its checklist is ticked.
- **Items of one task stand together,** under one line for the task.
  This is the grouping left open for the email agent
  ([agents-design.md](agents-design.md#open-issues)): the task is the
  group, and "Send all" can be per task.
- **An answer carries on in the task:** from 2026-12-17 (#428) in the
  conversation the items were reported in, when it's on this device and
  not answering, so the agent has its context and the task one
  conversation more at most. A chat about an item is on its task too.
- **The empty Inbox's overview** lists tasks, not conversations: at
  work, open, and done today.
- **Grouping can be turned off** from the Inbox's header ("By task" or
  "One list", per device, by task at first): as one list, a card names
  its task on its line.

### In Library

A task made in Work stays out of Library's page tree, as skills do;
search finds it, and it opens in Work.

## Two examples

**The morning's email.** At 8:00 the schedule starts "Triage the inbox".

1. The app makes the task "Triage the inbox, Mon 8:00" in the Email
   project and starts the conversation on it. Under "Email": one row,
   working.
2. The agent archives 14 emails and reports six replies to approve. The
   row says "6 in the Inbox", and the Inbox shows the six under the task.
3. "Send all" answers them. The conversation sends five and skips one,
   writes what it did in the task's text and says it's done: "14
   archived, 5 sent, 1 skipped". The task moves to "Done", which counts
   it until it's looked at.
4. Had one failed to send, the agent doesn't say it's done: the task
   stays under "Email", with the conversation to open.

At 16:00 the next start makes its own task. An item of the morning that
still waits keeps the morning's task out of "Done" until it's answered or
withdrawn.

**A video.** In a chat with the Video editor: "Let's make episode 42".

- The agent makes the task with `plan`: Script, Record, Rough cut,
  Thumbnail, Upload.
- Scripting takes three conversations over a week, all in the task. The
  agent ticks "Script" when the person says it's right.
- Recording is the person's to do. They tick "Record" themselves.
- The rough cut runs for an hour; afterwards the agent ticks it and
  writes where the file is in the task's notes.
- The thumbnail leaves an Inbox item with three to choose from.
- Any day, the task's row is under "Video editor", and its checklist
  says how far the video is. When it's online, the person marks the task
  as done.

Work by more than one project's agent on one video is several tasks, one
in each project, or one agent with the skills for all of it.

## What an agent gets

With each question in a task, as it gets its notes and its open Inbox
items:

- the task's title;
- its checklist: each item with its id and whether it's ticked;
- the text of the task's page, up to 4,000 characters.

It doesn't get the other conversations. What the next conversation needs
has to be in the task's text or a page, which is also what makes it show
on other devices.

Three tools, beside `report` and `withdraw`:

- **`plan`** sets the task's checklist: the whole list, at most 30
  items. An item with an `id` is one the task has, and keeps its tick;
  one without is new; one left out is removed. In a conversation without
  a task it makes one, named `title`, in the agent's project, and the
  conversation works on it: the app takes the task from the plan's
  answer, as from a report's.
- **`tick`** ticks items by id, or with `done: false` takes their ticks
  back.
- **`finish`** says the task is done, with one line on what came of it,
  which shows in the conversation. In a conversation that works on no
  task it marks the conversation itself done (2027-01-01, #314): the tool
  answers so, and the app, which runs the conversation, keeps it with the
  conversation when the answer ends well. The built-in skill says when:
  once what was asked is carried out, and not while it waits for an
  answer or after a question it only answered.

`report` stays as it is: the app adds the task. How to work in a task,
when to plan and when to tick is the built-in skill `tasks`, never shown
([agents-design.md](agents-design.md#built-in-skills)). The MCP server is
told the task it works on (`--task <id>`).

## The format

A task is a page whose `meta.json` has a `task` field, as a skill's has
`project` and a row's has `row`:

```json
{
  "id": "<page-id>",
  "name": "Ep. 42: Git worktrees explained",
  "task": {
    "made": 1765700000,
    "by": {"person": "<person-id>"},
    "project": "<agent-id>",
    "done": {"at": 1765800000, "by": {"person": "<person-id>"}},
    "checklist": {
      "<item-id>": {
        "title": "Rough cut",
        "position": 3,
        "done": {"at": 1765790000, "by": {"agent": "<agent-id>"}}
      }
    }
  }
}
```

- **Items are keyed by id,** as columns and views are, so two devices
  that change different items, or different fields of one, merge without
  a conflict.
- **Only what someone said is stored:** that an item is ticked, and that
  the task is done. Working, needs you and stuck are worked out from the
  conversations and Inbox items, so a device that dies can't leave a task
  "working" for good.
- **`project`** is the id of the project the task is in. It is set when
  the task is made and never changes. Without it, the task is of no
  project.
- **`by`** is a person, an agent or a schedule.

What points at the task:

| | Where | Gains |
|---|---|---|
| A conversation | `.docsync/chats/<id>.json`, this device | `task` |
| A run's record | `projects/<id>/runs/<run>.json`, synced | `task` |
| An Inbox item | `projects/<id>/inbox/<item>.json`, synced | `task` |

- **No new entity for sync.** A task is a page: it merges, restores and
  goes to the Trash as one.
- **Workspace format 6** turned steps into checklists when a workspace
  from before was opened ([sync-design.md](sync-design.md)): each step
  became an item with the step's id, ticked if the step was done; who did
  a step, its skill, its result, its pages and whether it was skipped
  were dropped; a task of one step got no checklist; a task whose steps
  were all done or skipped was marked done; and the task's project is
  that of its first step's agent, or of who made it. A conversation kept
  on a device that names a step still names its task.
- **Tasks a schedule made are cleared** once done and past the
  workspace's Keep time (#382, #437,
  [agents-design.md](agents-design.md#keeping-the-data-small)). Tasks a
  person or an agent made are kept.

## Workflows

Not built. The sketch in
[agents-design.md](agents-design.md#workflows) made a workflow a database
whose Status options are the steps, and this note once made its rows
tasks with steps of their own. With a checklist, which has no current
item, that needs thinking again:

- **A database can say its rows are tasks,** with the checklist a new
  row starts with, and the project they are in.
- **Where a row is stays its Status,** which a person or the agent sets:
  a board by Status still shows where every video is. A checklist can't
  say it, since its items have no order.
- **A row's checklist is its own from then on.** One video can drop
  Shorts or get an item added, without changing the others.

## What this changes elsewhere

- **"A task is a thread with an owner and a status"**
  ([product-design.md](product-design.md#the-model)) becomes: a task is
  a page with a checklist, in one project, and its threads belong to it.
- **Run records** ([agents-design.md](agents-design.md#runs-and-the-inbox))
  stay as designed and name their task.
- **"Tasks" in step 7** of the roadmap, a step given to a named person,
  is open again: a checklist item has no owner.
- **Drafts:** a draft stays a run's, and its review shows in the task.

## Order

Each part is useful without the next.

1. **Tasks around what exists** (built). The `task` field, a task for
   every skill started and every Inbox item reported, conversations and
   items that name their task, `finish`, and the sidebar listing tasks.
2. **The checklist** (built, #535, in place of steps: #448). `plan`,
   `tick`, the checklist ticked and changed by hand, the task's top in
   its conversations, and what an agent is told about its task.
3. **The Inbox by task** (built). Items grouped under their task, and the
   empty Inbox's overview.
4. **On every device.** Run records written, with their task, so
   "working" and "stuck" show everywhere. Belongs with "Running an
   agent" in the roadmap.
5. **Workflows.** Rows as tasks.

## Open questions

- **The list of pages grows** by a page for every task. Clearing the
  finished ones a schedule made should keep that in hand; whether it
  does shows in use.
- **"New task" in Work** (#449): a task made by hand, with a title and
  text to write, in a project the person picks.
- **Work across projects.** A task stays in one, so a video that needs
  the script coach and the editor is two tasks, or one agent with both
  skills. Moving a chat to another project is on the roadmap, if it's
  missed.
- **Who may change the checklist.** An agent changes the checklist of
  the task it works in. Whether that should ask first in a shared
  workspace is open.
