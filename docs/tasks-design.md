# Tasks: work with an end, in one project

**Status: built** (#380, #448, #387, #386, #314, #535, #551): the `task`
field, a task for every skill started and every Inbox item reported from
a conversation without one, a page the agent and the person write and
tick, `finish` and "Mark as done", the sidebar listing tasks under their
project, "Done", and the Inbox by task. The main choices were decided on
2026-12-14 and changed on 2027-01-02
([Decided so far](#decided-so-far)): a task had steps, each for a person
or an agent, and is now a set of chats with a page, in one project.
**The checklist is in the page** (#551), decided later on 2027-01-02:
its page is written by both and shows beside the conversation, its to-do
items are its checklist and are counted, and the checklist a task had of
its own is gone ([The checklist before](#the-checklist-before)). What is
left of #551 is the email agent's log, a change in the workspace
([Order](#order)). **Every chat is a task** (#557), decided after that,
on the same day, and not built: a task shows its chats as tabs with its
page beside them, and a plain chat is a task whose page isn't saved yet
([Every chat is a task](#every-chat-is-a-task),
[The task](#the-task)). What isn't built says so. It builds on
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

Decided later on 2027-01-02 (#551,
[decisions.md](decisions.md#2027-01-02-a-tasks-checklist-is-in-its-page)),
in place of the checklist a task had of its own:

- **A task's page is the task.** The person and the agent both write in
  it, with everything a page holds: to-do lists, nested or not, notes,
  links, a table, a log of what was done.
- **Its checklist is the to-do items in its page.** A checklist of its
  own was a second, weaker one beside the editor's, and goes.
- **Progress is counted, not set:** how many of the page's to-do items
  are ticked. A percentage that someone sets was considered and left
  out: it is stale after the next tick.
- **What a round did is written in its task,** not in a table in
  Library. What must outlive the task goes in a page or a table of the
  project, since a task a schedule made is cleared
  ([The format](#the-format)).

What stays from #535: anyone ticks, a tick starts nothing, and a task is
never done by its ticks.

Decided after trying that, still on 2027-01-02 (#557,
[decisions.md](decisions.md#2027-01-02-every-chat-is-a-task-and-a-task-shows-its-chats-and-its-page)).
Not built:

- **Every chat is a task.** A task has a page and one or more chats, and
  a plain chat is a task with one chat. This takes back "a chat that
  belongs to none" above and "Anything else stays a chat"
  ([Every chat is a task](#every-chat-is-a-task)).
- **Its page is saved on the first write,** not when the chat starts.
- **The window shows what a task has:** one header, its chats as tabs,
  and its page beside them, open by itself ([The task](#the-task)).
- **Nothing is listed over the conversation.** A task's Inbox items are
  one link to the Inbox, and the open ones show one at a time above the
  message box (#561,
  [Inbox items in the task](#inbox-items-in-the-task)).

## The idea

A **task** is a piece of work with an end. It has a title, a page and
its chats. It gathers everything done for it, and it says where it
stands.

Its **checklist** is the to-do items in its page: the parts of the work,
each ticked when it's completed. They help to see how far the work is. A
task doesn't need any: most tasks that a skill starts have none.

| | Before tasks | With tasks |
|---|---|---|
| Conversation | Stands alone, on one device | Can belong to a task |
| Inbox item | Belongs to its agent | Also belongs to the task it came from |
| Run record | Designed, not built | Says which task it worked on |

A chat is talk; a task is work that has to end. Asking Sawyer a question
stays a chat. Handling this morning's email and producing episode 42 are
tasks. That was the line until #557, which is not built: every chat is a
task, and a question to Sawyer is a task with one chat whose page nobody
wrote in ([Every chat is a task](#every-chat-is-a-task)).

**A task is a page.** Its title is the page's title and its text is the
page's text: what there is to do, notes along the way, and the result.
So a task is linked with `[[`, found by search and moved to the Trash as
any page is.

The page also solves something conversations can't: it syncs. What an
agent writes there (what it did this round, where the rough cut is) shows
on every device, and it's what the next conversation reads, on another
day or another device. The task is the memory its conversations share.

## When there is a task

- **A skill is started:** by its button, by "Run", or by a schedule. The
  task is named after the skill and when it started ("Triage the inbox,
  Mon 8:00"), and it is in the skill's project. Its page is empty until
  its agent or the person writes in it.
- **A person adds a conversation to one:** "Add to a task" on a
  conversation with an agent that works on none (#428). It joins an open
  task of its project, or "New task" makes a task of it.
- **An agent makes one** in a conversation, with `make_task`, when what
  was asked has several parts or won't end in this conversation. The
  task is in the agent's project, with the text the agent gave it,
  usually a to-do list of the parts.
- **The app makes one** when a conversation without a task reports an
  Inbox item: from then on the work outlives the conversation. So every
  Inbox item has a task, and its answer carries on in that task.

Not built: "New task" in Work (#449), and a database whose rows are
tasks ([Workflows](#workflows)).

Anything else stays a chat. A conversation with Sawyer is of no project,
so it joins no task. Both change with #557, below.

### Every chat is a task

Decided on 2027-01-02 (#557). Not built. Tried in the app, a chat and a
task looked like two kinds of thing, and only one of them had a page. So
there is one kind: a task, with a page and one or more chats. A plain
chat is a task with one chat.

- **Every chat shows a page,** empty until someone writes in it, under
  the same header and tabs as any task ([The task](#the-task)).
- **The page is saved on the first write.** It is made in the workspace
  when the person writes in it, when the agent does (`make_task`), when
  a second chat starts in the task, and when the chat reports an Inbox
  item, as before. A page for every chat from its start was considered
  and left out: chats stay on one device and pages sync, so every quick
  question would be a page in Git, and a row on the other devices with
  no chat behind it.
- **Until then the task is its one conversation,** on this device: its
  name is the conversation's, and whether it's done is kept with the
  conversation ([Done](#done)). Saved, the task takes the name, and
  done is the task's and syncs.
- **No exceptions.** A chat with Sawyer and the chat that makes a new
  project are tasks too, of no project once saved. Sawyer gets
  `make_task` and `finish` for its own conversations.
- **"Add to a task" leaves the title bar.** "Move to another task…" is
  under "…", while the task's page isn't saved: the chat joins an open
  task of its project, and nothing is left behind.
- **The sidebar looks the same:** one row for each task, which is what
  a row for "a conversation of no task" was.

## Where a task stands

Nobody sets whether a task is at work or waits. It follows from its
conversations and its Inbox items, as a conversation's own state does,
and never from what is ticked in its page:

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
  that ended leaves the task open, and so does a page with every to-do
  ticked.
- **Done can be undone.** "Reopen" opens it again, and so does saying
  more in one of its conversations, or a new conversation in it
  (2027-01-01, #314). The task is then back under its project.
- **Where a task stands is known only with a conversation on this
  device.** A task without one is listed under its project without a
  sign. "Working" and "stuck" on every device come with run records
  ([Order](#order)).

### The page

Decided on 2027-01-02 (#551). A task is a page, and the window shows it
as one.

- **Both write in it:** the person with the editor every page has, the
  agent with `update_page`, which merges with what the person is typing.
  Its title is the task's name, and either changes it.
- **Its checklist is its to-do items,** anywhere in its text and nested
  as deep as the work is. They can be done in any order, anyone ticks
  one, and a tick can be taken back.
- **A tick starts nothing and ends nothing.** It doesn't start a
  conversation, and the last tick doesn't make the task done.
- **Progress is counted from the text:** "3 of 7 ticked", every to-do
  item counted, a nested one too. A page without to-do items says
  nothing. The count is never stored, so it is right on every device
  once the page has synced. Every to-do item counts, also one in a
  quote, a callout or a toggle, and not what a code block shows.
- **The rest of the page is free.** What the next conversation needs,
  where the rough cut is, what this round did: it goes under the to-do
  list, which stays at the top, so it is always in what the agent is
  told ([What an agent gets](#what-an-agent-gets)).
- **It can change when the task is done too.** A part ticked afterwards
  doesn't open the task.
- **Who ticked an item, and when, is not kept** with the task, as it was
  with a checklist of its own. The workspace's history has it.

### The checklist before

From #535 until #551, both of 2027-01-02, a task had a checklist of its
own beside its page:

- **Kept in the task's `meta.json`** as `checklist`: items keyed by id,
  each with a title, a position, and who ticked it when. At most 30
  items, in one level.
- **It showed at the task's top,** ticked and changed in place.
- **The agent set it with `plan`,** which took the whole list and made a
  task in a conversation without one, and ticked with `tick`.

Workspace format 8 moved each checklist into its page
([The format](#the-format)), and the count stayed what it was.

### Marking a task done

Decided on 2026-12-14 (#386). Work often ends before every part does: the
rest isn't needed any more, or it was done another way. **"Mark as
done"**, a button at the task's top and in its row's menu, says so,
whatever is ticked in its page. Scheduled tasks work the same way.

- **The page stays as it is.** Done ticks nothing, so it stays clear
  what was really completed.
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
  task's. With #557 it is a task whose page isn't saved yet
  ([Every chat is a task](#every-chat-is-a-task)), and opens as any
  task.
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
  With #557 such a conversation is a task whose page isn't saved yet,
  and this stays how its done is kept.
- **Saying more brings it back.** A question in a done conversation
  opens it again, and so does one in a done task ("Done can be undone").
  "Reopen" does the same without a question: in the conversation's title
  bar, on the task, and on a row of "Done".
- **"Done" is one row at the bottom of Work's sidebar,** with the count
  of what was done since it was last looked at: what an agent finished
  by itself shouldn't be missed. It opens a list of everything done, the
  one done last first, with a search in the titles, which finds a task's
  conversation under its task's name ("Ep. 42 › Write the script") and
  opens it there. A task's text isn't searched there: the workspace's
  search finds it, as any page's. A conversation of no task can be
  deleted from there, and from its row's menu.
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
- **An Inbox item gets the same snooze** (#560, not built): while its
  items are snoozed, a task doesn't need the person because of them
  ([agents-design.md](agents-design.md#skip-and-snooze)).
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
under the task's header, with its page beside it. Decided on 2026-12-27
(#505), without steps since 2027-01-02 (#535), with its page since #551,
and laid out as here since #557, which is not built:
[Until #557 is built](#until-557-is-built) says what the window does
now.

```text
| Ep. 42: Git worktrees              [===----] 3 of 7  [Mark as done] [...] |
| Video editor · At work · started 30 Dec · 2 waiting in the Inbox →        |
|---------------------------------------------------------------------------|
| (o Make the rough cut) (✓ Write the script) + New chat | Page     [<>] [x] |
|--------------------------------------------------------|------------------|
|                       Make the rough cut from yesterday | [x] Script       |
| The rough cut is ready: 11:42...                        | [x] Record       |
|                                                         | [ ] Rough cut    |
|                                                         |     [x] Cut t... |
|                                                         |     [ ] Colour   |
| Ask Video editor...                                     | [ ] Thumbnail    |
```

- **The conversation it opens on:** one that waits for the person, then
  one at work, then its newest.
- **One header, over its chats and its page:** the task's name, which a
  click renames; a bar with "3 of 7" when its page has to-do items;
  "Mark as done" or "Reopen"; and "…". Under it one line: its project,
  where it stands and when it started.
- **Its Inbox items are a link** in that line, "2 waiting in the
  Inbox →", while it has open ones. It opens the Inbox at the first of
  them. They are not listed over the conversation: they were read as
  part of it, most of all once it had ended.
- **Its chats are tabs,** each with its sign, the oldest first, and
  "+ New chat" after them, with its project's agent. A click shows that
  chat in the same place; each is a place for back and forward. When
  they don't fit, the oldest go under "3 more"; the one showing always
  has a tab. A task with one chat has one tab.
- **Its page is the column beside them,** written and ticked as any
  page is, open by itself when the window has room for both. What its
  agent changes in it shows there while it works.
- **Put away, the page stays away,** on this device, for every task,
  until it's opened again: "Page" is then a button where the column
  was. In a window too narrow for both, one shows at a time and "Page"
  is a tab beside the chats.
- **"Fill the window" on the page** puts the conversation away, still
  in Work and under the header; a chat's tab brings it back, with the
  page beside it. A task is not in Library's tree, so its page doesn't
  cross over as another page would.
- **A page opened from the conversation** (a link) takes the page's
  column, as it takes the side pane
  ([product-design.md](product-design.md#panes)); "Page" brings the
  task's own back.
- **"…" on the task** moves the chat showing to the Trash, and to
  another task while the page isn't saved
  ([Every chat is a task](#every-chat-is-a-task)).
- **A task without a conversation on this device** shows its page over
  the whole width, with "+ New chat" to start one.
- **Beside a page in Library,** a chat has the task's tabs and no room
  for its page: "Page" there opens the task in Work.

#### Inbox items in the task

Decided on 2027-01-02 (#561, #562). Not built; comes after the layout of
#557. What a task needs from the person is answered in the task as well
as in the Inbox:

```text
| ...the conversation...                          | [x] Script      |
|                                                 | [x] Record      |
| +---------------------------------- < 1 of 2 >+ | [ ] Rough cut   |
| | Which opening do you want?                  | |                 |
| | (o) A  Recommended   ( ) B   ( ) Other      | |                 |
| | [Send]                     [Skip] [Snooze v]| |                 |
| +---------------------------------------------+ |                 |
| Ask Video editor...                             |                 |
```

- **It is the Inbox's own card,** between the conversation and the
  message box, and it is answered, skipped and snoozed as there
  ([agents-design.md](agents-design.md#skip-and-snooze)).
- **Only open items, one at a time,** with a way to the one before and
  after. The list over the conversation confused because it stayed once
  the conversation had ended; this is gone once it's dealt with.
- **It shows on each of the task's chats,** as an item belongs to the
  task. A task without a chat on this device shows it over its page.
- **A long item scrolls in its card,** so the conversation stays in view.
- **To ask something first,** the person types in the message box under
  it. The agent gets its open items with each question already.
- **Then an item has no view of its own** (#562). A card shows all it
  says and links to the pages it's about, and its top row opens its task,
  on the chat that reported it when that is on this device. One at a time
  in the Inbox shows the card alone, unfolded.

#### Until #557 is built

The window has the task's top over each of its conversations, and the
page behind a link:

```text
| Ep. 42: Git worktrees      [Mark as done] [...] | Ep. 42: Git worktrees   [<>] [x] |
| Open · 3 of 7 ticked · started 30 Dec   Page    |                                  |
|                                                 | [x] Script                       |
| 2 conversations in this task                    | [x] Record                       |
|   Make the rough cut                   Showing  | [ ] Rough cut                    |
|   Write the script                      31 Dec  |     [x] Cut the pauses           |
| ----------------------------------------------- |     [ ] Colour                   |
|                         Make the rough cut      | [ ] Thumbnail                    |
| The rough cut is ready: 11:42...                | [ ] Upload and schedule          |
|                                                 |                                  |
| Ask Video editor...                             | The rough cut is in renders/42.  |
```

- **The top is the same over each of its conversations:** its name, where
  it stands, how many of its to-dos are ticked, "Mark as done" or
  "Reopen", "Page", its open Inbox items, and its conversations when
  there are more than the one showing. A long list shows its first
  three and "Show 9 more" (2026-12-22).
- **"Page" opens the task's page in the side pane,** beside the
  conversation, and it is closed until it's clicked. Where the window
  is too narrow for two, it lies over the conversation.
- **The page beside follows the task.** While one task's page is open
  there, another task opened from the sidebar shows its own. A
  conversation of no task leaves the side pane as it is.
- **"Fill the window"** puts the page in the conversation's place,
  under the task's top, which then leads back to the conversation.
- **"…" on the task** starts a new chat in it, with its project's agent,
  and moves the conversation showing to the Trash.
- **A conversation of no task** has no top and no page, and "Add to a
  task" in its title bar.

### In the Inbox

- **A card names its task,** and how many of its to-dos are ticked.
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
   writes the round's log in the task's page and says it's done: "14
   archived, 5 sent, 1 skipped". The task moves to "Done", which counts
   it until it's looked at. The log is there for as long as the task is
   kept; no table in Library holds it.
4. Had one failed to send, the agent doesn't say it's done: the task
   stays under "Email", with the conversation to open.

At 16:00 the next start makes its own task. An item of the morning that
still waits keeps the morning's task out of "Done" until it's answered or
withdrawn.

**A video.** In a chat with the Video editor: "Let's make episode 42".

- The agent makes the task with `make_task`, its page a to-do list:
  Script, Record, Rough cut, Thumbnail, Upload.
- Scripting takes three conversations over a week, all in the task. The
  agent ticks "Script" in the page when the person says it's right.
- Recording is the person's to do. They tick "Record" themselves, in
  the page beside the conversation.
- The rough cut has parts of its own, which the person adds under it.
  It runs for an hour; afterwards the agent ticks what it did and writes
  where the file is under the list.
- The thumbnail leaves an Inbox item with three to choose from.
- Any day, the task's row is under "Video editor", and its page says
  how far the video is. When it's online, the person marks the task
  as done.

Work by more than one project's agent on one video is several tasks, one
in each project, or one agent with the skills for all of it.

## What an agent gets

With each question in a task, as it gets its notes and its open Inbox
items:

- the task's title;
- the text of the task's page, up to 4,000 characters, with its to-do
  items and what's ticked. When the page is longer it is told so, and
  reads the rest with `read_page`.

It doesn't get the other conversations. What the next conversation needs
has to be in the task's page, which is also what makes it show on other
devices.

Two tools, beside `report` and `withdraw`:

- **`make_task`** makes a task of a conversation that works on none:
  its `title`, and the `text` its page starts with, usually a to-do list
  of the parts. The task is in the agent's project and the conversation
  works on it from then on: the app takes the task from the tool's
  answer, as from a report's. The title is one line of at most 80
  characters. In a conversation that works on a task it changes nothing
  and says so.
- **`finish`** says the task is done, with one line on what came of it,
  which shows in the conversation. In a conversation that works on no
  task it marks the conversation itself done (2027-01-01, #314): the tool
  answers so, and the app, which runs the conversation, keeps it with the
  conversation when the answer ends well. The built-in skill says when:
  once what was asked is carried out, and not while it waits for an
  answer or after a question it only answered.

The page itself it changes with `update_page`, as any page: it ticks a
to-do by replacing its line, adds and removes items, and writes under
them. `plan` and `tick` went with the checklist of its own (#551).

`report` stays as it is: the app adds the task. How to work in a task,
when to give it a to-do list and when to tick is the built-in skill
`tasks`, never shown ([agents-design.md](agents-design.md#built-in-skills)). The MCP server is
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
    "done": {"at": 1765800000, "by": {"person": "<person-id>"}}
  }
}
```

- **The checklist is not here.** It is the to-do items in the page's
  text ([markdown.md](markdown.md#bulleted-numbered-and-to-do-lists)),
  and merges as text does: ticks on different lines merge, and the same
  tick on two devices is the same change. Ticks on neighbouring lines
  are an [open question](#open-questions).
- **Only what someone said is stored:** a tick in the page, and that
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
- **Workspace format 8** (#551) moved a task's checklist into its page
  when a workspace from before was opened: a to-do list at the top of
  the text, over what was there, in the checklist's order and ticked as
  it was, and `checklist` left `meta.json`. Who ticked an item and when
  was dropped. An item's title is written as text, with what Markdown
  would read otherwise escaped. Two devices that do this write the same
  lines, so they merge without a conflict.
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

- **A database can say its rows are tasks,** with the text a new row's
  page starts with, such as a to-do list, and the project they are in.
- **Where a row is stays its Status,** which a person or the agent sets:
  a board by Status still shows where every video is. A checklist can't
  say it, since its items have no order.
- **A row's page is its own from then on.** One video can drop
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
2. **The checklist** (built, #535, in place of steps: #448; in the
   page since #551). The task's top in its conversations, and what an
   agent is told about its task.
3. **The Inbox by task** (built). Items grouped under their task, and the
   empty Inbox's overview.
4. **The checklist in the page** (#551), each part useful without the
   next:
   1. The page written by both, beside the conversation (built).
   2. Progress counted from the page's to-do items (built).
   3. Format 8, `make_task`, and the checklist of its own gone with
      `plan` and `tick` (built).
   4. The email agent's log in each round's task, in place of its table
      in Library: a change to its skill, in the workspace.
5. **Every chat is a task** (#557), each part useful without the next:
   1. The layout, for the tasks there are: the header, the chats as
      tabs, the page beside them and open by itself, and the link to
      the Inbox. Window code only.
   2. A chat without a task shows the same, and its page is saved on
      the first write.

   After the layout: the task's open Inbox items above its message box
   (#561), and then no view of an item opened (#562).
6. **On every device.** Run records written, with their task, so
   "working" and "stuck" show everywhere. Belongs with "Running an
   agent" in the roadmap.
7. **Workflows.** Rows as tasks.

## Open questions

- **The list of pages grows** by a page for every task. Clearing the
  finished ones a schedule made should keep that in hand; whether it
  does shows in use.
- **"New task" in Work** (#449): a task made by hand, with a title and
  text to write, in a project the person picks. With #557 a new chat
  could show its page before the first question, and writing there
  first would be most of it.
- **A page for every task,** once chats are tasks (#557): the page is
  only saved when it's written in, so a quick question adds none.
  Whether agents then write in too many shows in use.
- **Work across projects.** A task stays in one, so a video that needs
  the script coach and the editor is two tasks, or one agent with both
  skills. Moving a chat to another project is on the roadmap, if it's
  missed.
- **Who may change a task's page.** An agent changes the page of the
  task it works in. Whether that should ask first in a shared workspace
  is open.
- **Ticks on neighbouring lines.** Two devices that each tick an item
  next to the other's, between two syncs, get a conflict block with both
  versions ([sync-design.md](sync-design.md#conflict-rules)), where a
  checklist's items merged by id. Until someone picks a version, the
  count has the items of both, as the page shows both. If that happens
  in use, to-do lines get a merge rule of their own: a tick on either
  side is kept.
- **A long page.** An agent is told the first 4,000 characters. That
  holds a round's log; a task of weeks may need its agent to tidy the
  page, or to be told more.
- **A percentage set by hand.** Left out for the count. It can still
  come, for work whose parts aren't to-dos.
