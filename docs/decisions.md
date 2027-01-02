# Decisions

Decisions that shaped the [roadmap](roadmap.md) or the product, newest
first, with the reason for each. Decisions about how something works go in
the design notes ([sync-design.md](sync-design.md),
[product-design.md](product-design.md), [agents-design.md](agents-design.md),
[tasks-design.md](tasks-design.md),
[views-design.md](views-design.md), [markdown.md](markdown.md)); this file is for the order of the work and the
choices behind it.

Add an entry when the plan changes: what was decided, why, and what moved.

## 2027-01-02: Skip and Snooze on every Inbox item, and no view of an item opened

An item that asks something could only be put away without an answer by
opening it, and its agent never heard of it, so it could ask the same
again. Some agents offered a "Skip" of their own, which started the AI to
do nothing. And since a card shows all an item says, opening one added
little but the conversation about it, which is rarely used.

Decided ([agents-design.md](agents-design.md#skip-and-snooze),
[tasks-design.md](tasks-design.md#inbox-items-in-the-task)):

- **Two ways out, the same on every item:** "Skip" (#559), which the
  agent hears of at its next run, and "Snooze" (#560), for the times a
  task has. Deleting an item was left out: without the record the agent
  asks again.
- **Skip starts no AI.** Agents no longer offer one themselves.
- **A task shows its open items,** one at a time above its message box
  (#561). Below, the same day, they were to be a link only, because the
  list over the conversation confused; the link stays, and no list
  comes back.
- **The view of an item opened goes** (#562): a card opens its task, and
  the message box there is where to ask something first. This takes back
  "An Inbox item holds its conversation" (2026-12-17), from before a task
  had a place of its own.

The order: Skip and Snooze, which need nothing else, then the card in the
task after the layout of #557, and the opened item last.

## 2027-01-02: Every chat is a task, and a task shows its chats and its page

Tried in the app the same evening (#551, below): a started skill looked
like only a conversation, since its page was behind a small "Page" link,
and a plain chat had no page at all. The two lists at a task's top, its
Inbox items and its conversations, read as part of the conversation
under them.

Decided (#557, [tasks-design.md](tasks-design.md#every-chat-is-a-task)):

- **Every chat is a task.** A task has a page and one or more chats, and
  a plain chat is a task with one chat: one kind of thing in Work, not
  two. The chats with Sawyer and the chat that makes a new project are
  no exception. This takes back "A chat is talk; a task is work that has
  to end" (2026-12-14).
- **Its page is saved on the first write,** by the person or the agent.
  Saving one when a chat starts is simpler to say, but chats stay on one
  device and pages sync: every quick question would be a page in Git,
  and a row on the other devices with no chat behind it.
- **A task shows what it has:** one header, its chats as tabs with
  "+ New chat", and its page beside them, open by itself where there is
  room ([tasks-design.md](tasks-design.md#the-task)).
- **A task's Inbox items are a link to the Inbox,** not a list over the
  conversation.

The order: the layout first, for the tasks there are, then chats as
tasks. "A task a person makes" (#449) gets smaller again: a new chat
whose page is written before its first question.

## 2027-01-02: A task's checklist is in its page

The checklist a task got that morning (#535, below) was a second one
beside the editor's to-do lists, and a weaker one: one level, 30 items,
with its own storage, its own UI and two tools for the agent. A task
with more to it had nowhere to put it, while every task is a page
already, whose text the window kept read-only behind "Notes".

Decided (#551, [tasks-design.md](tasks-design.md#the-page)):

- **A task's page is the task,** written by the person and the agent,
  with anything a page holds. It opens beside the task's conversation.
- **Its checklist is the page's to-do items.** The checklist of its own
  goes, with `plan`, `tick` and its storage; a workspace's checklists
  move into their pages when it's opened.
- **Progress is counted from the to-do items, not set.** The first idea
  was a percentage that the agent or a person sets. It would be stale
  after the next tick, and is often a guess, so it was left out; it can
  still come for work whose parts aren't to-dos.
- **A task is still never done by its ticks.**
- **What a round did is written in its task.** The email agent's log
  moves from a table in Library to each round's task. It is only looked
  at per round, so it may go when the task is cleared. A log that has to
  outlive its tasks belongs in a page or a table of the project.

What it costs: who ticked an item and when is no longer kept with the
task, and ticks on neighbouring lines from two devices can conflict,
where items merged by id.

The order: the page written by both and beside the conversation, then
the count, then the checklists moved and the old one removed, then the
email agent's skill. "A task a person makes" (#449) comes after and is
smaller for it: a page with a title and text to write.

## 2027-01-02: Projects, and a task stays in one

Looking at work by agent and "Done" (#314, PR #533): the top level of
Work is a place for work, not a worker, and a piece of work has one
place.

Decided:

- **The top level is called a project,** not an agent (#534). A project
  is what an agent was: its skills, notes, settings and schedules, with
  its chats and tasks under it. This takes back "An agent is one thing
  with a name and a handle, not a project and an agent" (2027-01-01) as
  far as the name goes.
- **The chats with Sawyer are the chats of no project.** They are at the
  top of the sidebar as rows of their own, and Sawyer has no row or list
  (built in PR #533). This takes back "Sawyer has a list of its own"
  below.
- **A task stays in one project** and never moves to another (#535).
- **No more tasks that several agents work on.** A task that passes
  between agents has no one place to be listed. This takes back "Several agents on one piece
  of work is what a task's steps are for" (2027-01-01).
- **A task is a collection of chats and a checklist of milestones,** its
  steps (#535).
- **Moving a chat to a project** may come later, as a feature of its own.
- **The Keep time clears done chats too** (built in PR #533): a chat that
  long after it was done, and a cleared task's chats with it.

The order: PR #533 gets Sawyer's chats on top and the clearing. Then the
name (#534) and the task (#535), each with its questions settled first;
then snooze.

Settled later that day:

- **"Project" is the word.** Claude and ChatGPT use it for the same
  shape: a place with its own instructions, its chats under it, and
  loose chats outside any project.
- **A project has an agent:** the AI together with the project's skills.
  It has a handle, which comes with mentions, and it is who a chat in
  the project is with and who "did" what the project's work shows. So
  the window says project for the place (its page, "New project", the
  menus) and keeps agent for the doer ("its agent marked it done").
- **A task has a checklist, not steps** (#535). Its items have no order.
  An item is ticked by the AI, by the person, or by both, and a tick can
  be taken back. "Milestones" was the word for a morning; "checklist"
  keeps a task from sounding like a project.
- **A checklist item starts nothing, and a task is never done by its
  ticks** (#535). The checklist only helps to see what parts are
  completed. A task is done when its agent or a person says so. So an
  item has no owner and no skill, and "Start", "Your turn", a step's
  result and "you check" (#450) went with the steps.
- **The stored format follows the names** (#536): `agents/<id>/` and the
  keys that say `agent` for a project. The app has one user, so a
  workspace is converted when it's opened and the old format isn't kept
  alive beside the new. The code's own names follow too, as consistently
  as they can: types, files and the AI's tools. Who did something stays
  `{"agent": "<id>"}` in the files: that is the project's agent, not the
  project. The device's own folder moves too (`.docsync/projects/`), so
  Claude Code, which keeps a conversation by the folder it ran in, starts
  each open conversation with a project's agent afresh once.

The order now: the words (#534), then the task (#535) and the stored
format (#536), each designed in the notes first; then snooze.

Snooze, built that day (#544), is kept on the device and doesn't sync:
putting work away is one person's view of it, as what they have seen is,
and a chat is on one device anyway. It has three times to choose from
and no time of one's own yet
([tasks-design.md](tasks-design.md#snoozed)).

## 2027-01-01: An agent's page has two tabs, and finished work is kept for one time

With its skills on it (#526), an agent's page was long: skills, what it
may use on the device, secrets, then the notes at the very end. "An agent
is a page" (2026-12-01) said it has no tabs; that held while it was short.

Decided:

- **Two tabs** (#528). "Skills and notes" is the first: both say how the
  agent works, so they belong together. "Settings" has the rest: commands,
  web, folders, secrets, and whatever setting an agent gets later.
- **The pages under a skill stay on the skill's page.** The agent's list
  has a row per skill.
- **Finished work is kept for one time, set for the workspace** (#529),
  not per agent. "Done" will hold the finished work of all agents in one
  list, and a time per agent makes it hard to say when something goes.
  Nobody set it per agent. A workspace takes the longest time its agents
  had.
- **An agent's handle comes with mentions.** It is what is typed after
  `@`, in a comment for one; until something reads it, it would be a
  setting without an effect.
- **An agent is one thing with a name and a handle,** not a project and
  an agent. The work is listed under the agent, and a mention addresses
  the agent. Several agents on one piece of work is what a task's steps
  are for. A mention keeps the agent's id and a task keeps the agent it
  is under, so a grouping above agents can still come without changing
  either.

## 2027-01-01: Work is arranged by agent, as T3 Code's projects are

Finished work stayed under "Ongoing" until it was opened, and then it was
gone: opening marked it seen, and only the last few seen rows are listed.
A list should not change because someone looked at it. More broadly, Work
had four lists (Ongoing, Favorites, Agents with their skills, Scheduled)
for what T3 Code shows as one: projects with their threads.

Decided:

- **An agent is what a project is in T3 Code.** The agents are the top
  level of Work's sidebar, without an "Agents" header, each with its
  ongoing work under it.
- **One "Done" at the bottom** holds everything that is finished, of any
  agent. Work gets there because someone said so: a person marks it done,
  or the agent does when it has finished, as a thread is settled. Looking
  at a row never moves it. Continuing a chat or a task that is done puts
  it back under its agent.
- **Snooze** puts work away until a time; it comes back then, or sooner
  when it needs a person.
- **Skills and schedules are on the agent's page,** not in the sidebar.
  People seldom change a skill, and a schedule belongs to its skill, so a
  list of either beside the work is in the way. The sidebar is for chats
  and tasks.

The order: skills and schedules first (#526), since it only moves things;
then work by agent and "Done" (#314); then snooze. Each is useful without
the next.

Settled while building work by agent and "Done" (#314):

- **Done is said, never guessed.** A conversation of no task is done when
  a person marks it or its agent calls `finish`, which until now only
  finished a task's step. An answer that ended is not done, so a chat
  stays under its agent until someone says so.
- **What an agent finished by itself is counted on "Done"** until it is
  looked at. Keeping it under the agent until then would bring back the
  row that leaves when it is opened.
- **Sawyer has a list of its own,** first, though it is not one of the
  workspace's agents: its conversations need a place, and it is who most
  chats start with. Taken back a day later (2027-01-02): its chats are
  rows at the top, with no row of Sawyer's over them.
- **A task is under the agent it started with,** also when other agents
  have steps in it.
- **"Show all" and "All work" are gone.** What isn't done is under its
  agent, with "Show more" for a long list, and "Done" has the rest with
  a search. A task without a conversation on this device, which only
  "All work" listed, is now under its agent.
- **Saying more in a done task opens it again,** as a new conversation
  in it already did, so anything continued is back with its agent.

## 2026-12-27: Ongoing has one row per piece of work, and a task opens on its current step

Activity held tasks and chats in one list (2026-12-14), with a task's
conversations under it. A click led to a conversation or to a task, and a
task of several steps opened as a list, with its newest conversation a
click further, in the side pane. That was hard to predict (#505).

Decided:

- **"Ongoing" replaces "Activity"** and has one row for each task and each
  chat that belongs to none: what is going on and what was done last. A
  task's chats never have a row.
- **A task always opens on its current step,** with the step's conversation
  in the main pane. The steps are a line of dots over it, as in a wizard,
  to go back to an earlier step or look at a later one. A conversation no
  longer opens beside its task.
- **Chats don't get a list of their own.** A separate "Chats" was tried and
  dropped the same day: a chat can become a task, and someone would look
  there for a chat that is in a task.
- **"Show all" replaces "Done tasks":** all tasks and chats, with a search
  that finds a task's chat as the task at its step.

## 2026-12-21: A person's id is random, and a device joins its person

A person's id was made from an email (the GitHub account's, or Git's), so
it changed when someone signed in or changed their email, and their
favorites were left under the old one. Now each device keeps one random
id for its person, and a second device joins them by choosing them among
the people of a workspace, since identity is trusted rather than verified
in this step anyway. Devices from before keep the id they used, so those
linked by an email stay linked. Matching a profile to a GitHub or GitLab
account by its numeric id, to join automatically, stays with "Profiles
from GitHub or GitLab" in [step 7](roadmap.md#7-spaces-people-and-the-inbox).

## 2026-12-18: Local agents and cloud agents

An agent is either local, defined on one machine and run there, or a cloud
agent, which runs in the cloud with its connections and credentials and
comes with the paid subscription. A cloud agent can be shared, and started
from anywhere, a phone included. The cloud runner waits for step 10, but
the design comes now, with connections: an agent's credentials are
per-device today ([agents-design.md](agents-design.md#secrets)), and
nothing should be built that ties them to one machine for good. The item
is "Local and cloud agents" in [step 5](roadmap.md#5-agents-as-files).

## 2026-12-17: An Inbox item holds its conversation, and doesn't open beside the list

The window's design of 2026-12-10 opened an item in the side pane, so the
list kept its place, and the chat about an item opened beside it as any
chat does. Instead an item opened keeps the list's place, as it does now,
and the conversation about it is in the item, under its report and its
decision; "Chat" on a card shows that item one at a time with the keyboard
in its message box (#444). The side pane stays free for a document, such as
the draft an item is about, which a chat beside would cover; the
conversation follows the item when the next one shows; and what changes a
decision sits beside it. Walking the items one at a time keeps the place in
the list well enough. The item's chat stays an ordinary chat, listed under
its task, which the item opens in full. This replaces the Inbox's row of the
panes table and the plan of "The Inbox beside its item" in the roadmap.

## 2026-12-16: Combine a folder remote's packs, keep the history

A folder remote gains a pack file with every sync (#181). Dropping old
history would make it smaller too, but the Trash and a page's history are
read from it, and history can only be cut by starting it again on every
device ("Clearing history" in the roadmap). Combining the packs fixes the
number of files and loses nothing, so that comes first, and clearing history
still waits until a real workspace needs it (2026-12-01). How packs are
combined safely is in
[sync-design.md](sync-design.md#combining-packs); the code in `docsync` and a
long run of publishes in the sync simulation follow.

## 2026-12-15: No step that brings a space into another workspace

The plan of 2026-12-14 had a step that brings an existing space into
another workspace as a folder, so today's spaces could become one
repository. Nobody needs it: the only spaces are a few for testing, with
one person using them, and they can be made again as folders. Dropped;
the step that takes out what only served several repositories follows the
window directly.

## 2026-12-14: One repository per workspace, with folders in place of spaces

Each space being its own Git repository made it unclear where agents
live and who can see what: an agent lived in one space and had a list of
others to read, links and views had to carry a space's id, and the Inbox
labelled its items by space. All of that paid for separate lists of
people, which nobody uses yet. This reverses "a company is several
repositories" (2026-11-25) and "every space listed at once" and "an agent
lives in one space and reads others" (2026-11-30).

Decided:

- **A workspace is one repository, with folders in it.** What were spaces
  become folders. Everyone with the workspace sees every folder.
- **Agents belong to the workspace,** not to a folder, and read and change
  all of it.
- **The app shows one workspace at a time:** a switch between workspaces,
  or several windows with one each.
- **A folder is a thing of its own,** not a top-level page: it has a name
  and an icon, holds page trees, has no text and isn't nested
  ([sync-design.md](sync-design.md#on-disk-format)).
- **A part only some people may see is another workspace,** with no
  links, views or agents across the two. Accepted until a real case asks
  for more.
- **Private notes come later.** The private space of 2026-11-25 would be a
  workspace of its own.

The order: the file format with its migration and the agents' tools
(#390); the window (folders in the sidebar, the switch, a window per
workspace); bringing an existing space into another workspace as a
folder; then taking out what only served several repositories (the
reading list, Inbox items labelled by space, the space's id in links) and
bringing the design notes in line.

## 2026-12-14: A task can be marked done, and done tasks leave Activity

Work often ends before every step does: the rest isn't needed any more,
or it was done another way. Then the task stayed waiting or stuck in
Activity, as nothing said it was finished (#386). The proposal called
this "settling" a task, after T3 Code.

Decided:

- **The word is "Mark as done",** the more common one (GitHub, Linear,
  Asana), not "Settle", and the state is "Done", as for a task whose
  steps are all done.
- **A button by the task's progress line,** "Mark as done", and
  "Reopen" once it's marked. The task has no menu of its own yet.
- **Open steps become skipped,** not done, so what was really done stays
  clear. Its open Inbox items leave the Inbox and its conversations at
  work are stopped, asked about first when there are any.
- **Done tasks are archived:** a done task, marked done or with every
  step done, leaves Activity once it's seen and is listed under "Done
  tasks", below "All activity". Activity shows only what is still going
  on.
- **Scheduled tasks work the same way.** One marked done counts as
  finished for clearing them after the agent's "Keep" time (#382), which
  stays a separate issue.
- **A task is kept as a page but no longer shown as one.** In a page's
  view a one-step task was mostly empty page, with a hint to write in it,
  and no way to its conversation. What matters most shows first: a task
  of one step opens as its conversation, with all of the task at its top
  (where it stands, "Mark as done", what came of it in full, its Inbox
  items and its other conversations). A task of several steps has a view
  of its own: title and state, its steps with their conversations, its
  Inbox items, and its notes only when there are some. Keeping it a page
  keeps sync, the Trash, search and links as they are.

## 2026-12-14: "Asks first" comes with connections

"Asks first" was an item of its own in step 5: every action with an
effect outside the space waits for approval, enforced by the app, whose
tool for the action makes something to approve and never acts
(2026-12-01). Going over the roadmap showed it no longer fits as it
stood:

- **The app can only hold back what it runs itself.** Since 2026-12-10
  agents act through their own scripts, and to the app a script that
  sends an email is a command like any other. What an agent's tools may
  touch on a device is set there already (commands, the web, folders,
  2026-12-04), which is another thing.
- **What it was for works another way.** The email agent, in daily use,
  asks because its skill says so, and the approval is the decision of
  its Inbox item. To let it do something alone, a person tells it, and
  it changes its skill.
- **Tasks add two moments the app does control:** a step starts when a
  person presses "Start", and a step set to "you check" isn't done until
  they say so.

Decided:

- **"Asks first" is no item of its own.** It is part of "Connections":
  an action the app runs through a connection, with a credential the app
  holds, can be set to ask first, and then it is a guarantee. That
  matters most once a team or a runner uses credentials the company
  owns.
- **"Handing work over" waits with it:** counting a person's answers and
  offering to let the agent do something alone needs a switch the app
  can turn.
- **Until then asking is the agent's promise,** written in its skill,
  not the app's guarantee: an agent that may run commands could act
  without asking. That is how it is today.

## 2026-12-14: A task is a page with steps

A conversation stood in for a task, and in daily use that fell short.
The email agent's round is one conversation for the triage and another
for each answer from the Inbox, with nothing tying them together, so
nothing said whether the round was finished. A video goes through
scripting, recording, editing, thumbnails, uploading and shorts, by a
person and several agents, and where it stood showed nowhere.

Decided ([tasks-design.md](tasks-design.md)):

- **A task is a page with steps.** It gathers the conversations, Inbox
  items and pages that belong to it, and says where it stands. Its text
  syncs, so it is what the next conversation reads and what another
  device shows. A file of its own was turned down, as a second form of
  a page was for skills (2026-12-11).
- **Every skill that is started makes a task,** the scheduled ones too.
  A task only for work in several steps would leave the email round as
  unsure as it is.
- **Activity is one list,** of tasks and of the chats that belong to
  none, not a list for each.
- **A person's step stays out of the Inbox.** It can wait for a week,
  and the Inbox is for what's answered in a click.
- **A person starts the next step,** and a step can be set to start by
  itself.

What moved:

- **"Tasks" is a part of step 5** in the [roadmap](roadmap.md#tasks),
  in six steps of its own. The first is next: the email agent is in
  daily use, and it is the one that says whether a round is done. "Steps"
  comes before the video pipeline, which is work in steps.
- **Workflows** are no longer a database whose Status options are the
  steps: a database's rows are tasks, with the steps a new row starts
  with.
- **"Tasks" in step 7** shrinks to giving a step to a named person.
- **"Inbox: runs" left step 5.** An item for every run had already been
  turned down on 2026-12-11. A run that failed shows as a task that is
  stuck, what started a run and its steps are the task's, and cancelling
  from another device comes with "Tasks on every device".
- **"Running an agent" was built as a chat** (#334), so what is left of
  it is a skill's button on the pages its agent works on, and the task
  a started skill makes.

## 2026-12-11: The Inbox holds only what needs you

In daily use, items that were only to read cost a click on "Done" each,
for nothing; a card showed too little to decide from, so nearly every
item was opened; and Activity's conversations were named after a long
first question, with only a spinner to tell working from finished (#312).

Decided:

- **Only what needs the person** goes in the Inbox: a decision, or
  something only they can do (`needs`). `report` refuses anything else,
  and agents are told to say the rest in the conversation or a page.
  Items from before that are only to read are left out of the list.
- **A card shows the whole item:** summary, why it needs you, its text
  and facts. Long text is folded, with "Show more" to unfold it in place.
- **Activity marks a finished conversation** with a green tick and a bold
  title until it's seen, so the work an answer from the Inbox started is
  found there, on this device.
- **A conversation gets a short name** from the AI (a small model,
  beside its first answer), not its first question.

## 2026-12-11: Skills move by dragging in Work, and to and from Library by a menu

"Moving makes and unmakes one" (#292) was planned as a drag: a page from
Library's tree onto an agent, a skill back into the tree. Since the
window got two modes (2026-12-10) the sidebar shows either Library's
trees or Work's agents, never both, so there is nothing to drag between.

Decided:

- **Within Work, dragging as in Library** (#306): skills and the pages
  under them in order, a page to another skill, a skill to another agent
  of the space, a page between skills to become one. Moving a skill to
  another agent was part of #292's step and goes here.
- **Across the modes, a menu command:** "Make a skill of…" on a page,
  "Make it a page in…" on a skill. A drag that switches the mode while
  held over the switch was turned down: hard to find, fiddly, and it
  mixes the two modes the switch keeps apart.

## 2026-12-11: A skill is a page

An agent's skills were files in the open Agent Skills format, shown in
the page editor ([agents-design.md](agents-design.md#skills)). Using
them showed the cost: a skill looked like a page and didn't behave as
one.

- **Everything was built twice, or missing.** The editor's wiring, links,
  backlinks, following a rename, the Trash and the sidebar's rows each
  had a second form for skills. A click below the text made no new block
  there, a skill held no images, and a link to a page under a skill was
  an address, which `[[` didn't offer.
- **The format gave nothing back.** No harness loads a skill from its
  folder: the app hands the skills over in the prompt and by a tool. The
  format's `name` couldn't be the title, and its `description` is for
  picking a skill from a list, which the app doesn't do.

Decided:

- **A skill is an ordinary page that names its agent,** as an agent's
  table is an ordinary database that does. The pages its steps point to
  are its subpages. It stays under its agent in Work's sidebar, with
  "Run" and its schedule at the top.
- **A skill has no description.** Its title says what it is. Built the
  same day: the line is gone from the skill's page, from what the AI
  writes after a change, from the agent's prompt and from its tools.
- **The open format is given up for an agent's own skills,** which
  reverses "Readable by any harness" of 2026-12-01 (#191). A page is
  still a plain Markdown file. The app's built-in skills stay as they
  are.
- **Existing skills are moved by a new workspace format,** with ids
  worked out from what they were, so two devices make the same pages.

Not done instead: teaching the skill files each thing pages do. One step
of that was built first, the shared editor component (#291), and it
stays useful for the notes.

What moved: [three items](roadmap.md#first-the-email-agent-and-the-video-pipeline)
join step 5, before "Running an agent", since "Run" and the schedule go
on a skill's page. #179 (conflict blocks in a skill) is solved by it for
skills and stays open for the notes.

## 2026-12-10: Two modes, Work and Library

Later the same day as
[the window in panes](#2026-12-10-the-window-in-panes-with-the-work-first).
With the panes and the new sidebar built, the window still felt as if it
hinged on two thoughts at once: Notion with agents, and T3 Code with
documents
([product-design.md](product-design.md#two-modes)).

- **Both are wanted, at different times.** Handling tasks: conversations
  with agents, their skills and the Inbox, with a document kept open.
  Organizing: going through pages, moving them and giving them icons,
  with a chat now and then.
- **The panes weren't the cause.** One thing or two side by side serves
  both. The sidebar was: it held T3 Code's list of threads and Notion's
  page tree in one column, and a click in it could turn the main pane
  from a conversation into a page.

Decided:

- **Two modes, with a switch at the top of the sidebar.** Work lists the
  Inbox, the conversations and the agents; Library lists the favorites,
  the page trees and the Trash. Search and the Inbox's count show in
  both.
- **The sidebar always matches the main pane.** In Work that is the
  Inbox, a conversation, an agent or a skill; in Library a page or a
  database. Something of the other kind opens beside, and the side pane
  stays while the sidebar is walked.
- **Each mode remembers where it was,** and "Fill the window" on the side
  pane crosses to the other mode with the two in each other's place.

What it changes in that entry:

- **One sidebar became two,** so "leads with the work" is true of Work
  only.
- **Activity is a list in the sidebar,** as T3 Code's threads are, where
  it was a row that opened a list.
- **The agents left their place under the page trees** for Work's
  sidebar, open: that is the mode skills are changed in.
- **"What the sidebar opens puts away a conversation that filled the main
  pane" went.** The sidebar no longer opens a page where a conversation
  was.

The panes, the Inbox and conversations as things stay as decided. What
moved: [two items](roadmap.md#the-window-in-panes) follow "The sidebar
leads with the work", before "The Inbox beside its item". The names of
the modes, back and forward, and where team chat goes are under
[Not settled yet](product-design.md#not-settled-yet).

## 2026-12-10: Built-in skills for every agent, hidden

Agents were told how to work in Sawmill in a few strings in the code, and
nothing told them where their code goes: they wrote it in a folder on the
device, which never syncs. The agent baseline already says how a coding
agent should work in a repo, as skills; agents in Sawmill need the same
([agents-design.md](agents-design.md#built-in-skills), #284).

Decided:

- **Built-in skills, shipped with the app:** `sawmill`, `working`,
  `scripts`, `skills`, `making-agents`, `inbox` and `tidy`, adapted from
  the baseline's shared skills rather than synced from it.
- **Hidden and always on.** People never see them or turn them off. A few
  settings that change the behaviour on a high level may come later; the
  details stay hidden. People aren't developers, and how an agent works is
  the app's job.
- **Code in the space,** in `agents/<id>/scripts/<name>/`.
- **The order:** move what agents are told now into the skill files; a
  tool to read a skill and the pages beside it, which show under the skill
  in the sidebar; scripts in the space; then the new skills. It goes in
  before "Running an agent", which needs agents that write scripts.

## 2026-12-10: The window in panes, with the work first

The window of 2026-11-30 gave each of three columns one job: where things
are, the thing itself, the conversation about it. With agents doing more
of the work that no longer fits, and it was looked at again
([product-design.md](product-design.md#the-window)):

- **A conversation could never be the main thing.** It was always beside
  a page, so a long one with an agent had a narrow column while the
  middle showed something else. "Full-width agent chat" on the roadmap
  was a patch for that.
- **A second thing showed in three ways:** the side peek, the chat beside
  the page and the chat floating over it, each with rules of its own.
- **The window read as a notes app.** The sidebar was mostly page trees,
  the Inbox and an agent were drawn as pages, and work in progress showed
  only as a dot on the chat's button. T3 Code has the opposite problem:
  the work shows, and what it is about doesn't.
- **Nothing made the Inbox shorter.** Every item was answered and gone,
  so the tenth approval of the same kind cost as much as the first.

Decided:

- **One thing, or two side by side.** A conversation is a thing as a page
  is, in either pane. One side pane replaces the side peek, the chat
  beside the page and the floating chat.
- **The sidebar leads with the work:** the Inbox, a new chat with a
  particular agent, and Activity, a list of its own for what is running
  and what finished. Then the page trees, and the agents below those:
  people go there to change a skill or make an agent, which isn't every
  day.
- **The app opens where it was left,** not on the Inbox. The Inbox is
  what people check most, so it is one click or one key away from
  anywhere. Which key waits until all the keyboard shortcuts are looked
  at again, in one go.
- **A new chat starts by choosing who to talk to:** the agent talked to
  last, or Sawyer when there is none.
- **Two steps for what an agent does alone,** asks first or does it
  alone, as "Always allow" already had it. A step between them, where the
  agent does the thing and leaves something to read, waits. New is that
  the app counts a person's answers and offers the step when they show
  it's safe; the person takes it, and a correction puts it back. What an
  agent does alone leaves no Inbox item, or the Inbox wouldn't get
  shorter: it counts in the day's summary and shows in Activity
  ([agents-design.md](agents-design.md#asks-first)).

What moved: "Full-width agent chat" in step 5 became "Panes", still
before running an agent, and
[three items](roadmap.md#the-window-in-panes) follow it. Pages stay as
they are: a page is a document, and it was everything else that looked
like one. What was worked out with this and isn't confirmed is listed
under [Not settled yet](product-design.md#not-settled-yet).

## 2026-12-04: Tools on the device are per device, and "Asks first" waits

What Sawyer and an agent may use on the device (commands, the web) and the
folders they're given are kept on that device, not in the agent's
manifest: folders are local paths, and allowing the shell is a decision for
each device. Files need no switch: each has a folder of its own to work in,
and the folders it's given are where else it may write. Sawyer has the same
settings as an agent, in Settings › AI.

"Allow" is chosen beforehand, on the agent's page, for commands, the web
and each folder, rather than on a request in the conversation: a run is
one Claude Code process per question, so a rule given for the session
would be gone at the next one. The rest is asked in the conversation, one
request at a time.

"Asks first" stays a separate item. It is about the app's own actions with
side effects (sending an email), which come with connections and their
tools, and needs an approval that lasts (an Inbox item, "Always allow", a
list on the agent's page). None of those actions exists yet, and Claude
Code's permission requests, which this item answers, are a different
thing: its own tools on the device, asked while it runs.

## 2026-12-04: Views over tools, starting with the video draft viewer

Custom views were HTML in an agent's `ui/` folder, closed off and given
data by a report: for the odd thumbnail choice. The examples that came
up (a player for video drafts, a YouTube dashboard to explore, Stripe
invoices, a social media calendar) need much more: files in a local
folder, outside services and code that answers at once. So a view became
a frontend over tools, built on MCP Apps
([views-design.md](views-design.md)): it calls the same tools the agent
does, under the same permissions, with no network of its own and the
app's own confirmation for what asks first. It shows as a block or a
page, and opens on the content it matches.

The video draft viewer moved into step 5's "First", right after the video
pipeline, since it's used every day and proves the most at once. The
rest replaced "Custom views" in "Drafts, review and the rest", in the
order YouTube, Stripe, social media. "AI-built blocks" left "Later".

## 2026-12-03: Tools, files and a full-width chat before running agents

Building the email agent needs two things the chat lacks: Claude Code's
own tools (files, shell, web) and other tools on the device, with access
to folders outside the space, and room to read a long conversation. Both
became the next items in step 5's "First", ahead of "Running an agent".
The full-width chat moved there from "Look and feel".

## 2026-12-03: Backlinks before the link index

The roadmap had backlinks come with a reverse link index in `.docsync/`,
next to a search index that doesn't exist yet: that index is designed
after the company-size measurement. Until then, backlinks scan every page,
agent's notes and skill when one opens, as ⌘K's search does (#236), and the link index moved to
"Local search". "Update N links after a rename" was dropped: links already
follow a rename (#235). Unlinked mentions became an item of their own.

## 2026-12-02: Only database rows have properties

Any page could have typed properties of its own. Few pages need them, and
a page with properties is what a database row is for: its columns are
shared, sorted and filtered, a page's own were not. They're gone (#214):
the window, the agent's tools and docsync only know a row's properties.
Front matter fields still go in a page's `meta.json`, unshown, so nothing
another tool wrote is lost.

## 2026-12-01: An Inbox item belongs to its agent

The Inbox was planned as a list of runs, each shown with one fixed
approval queue. But what a person needs to see depends on the work: a
queue of replies, a question with two options, a few numbers. And a run
is over when it ends, while what it left for a person isn't: if nobody
looks before the email agent runs again, the item has to show both runs'
replies. Now ([agents-design.md](agents-design.md#inbox-items)):

- **An item is a file of its own, owned by the agent.** A later run
  updates it or withdraws it. A run's record stays the log of one run.
- **The agent writes it as a report made of blocks** the app draws, with
  the same context on every item: what started it, what it is about, why
  it needs a person, why the agent did what it did. Blocks before a
  custom HTML view, which comes later and never as new code with each run:
  blocks look at home, work on every device and can't act by themselves.
- **The agent decides whether to update an item or make a new one,**
  steered by its skill. A closed item is never opened again.
- **One decision per item, answered in the item.** Options to choose
  from, or something to agree to; the answer goes straight to the agent,
  which carries on from it. When no option will do, the item opened
  starts a conversation with its agent. Approving is most of what people
  do in the Inbox, so agreeing is one click, and an item with
  several things to answer can't be answered, or left, a part at a time.
  This replaced the approval queue as a block: the Inbox's own list is
  the queue.
- **A decision is answered on any device,** and that device asks the
  agent, with the item as its context. A run doesn't wait for an answer,
  so no answer waits for the device a run was on.

In the roadmap "Inbox, for agents" became four items (reports, one
decision per item, runs, the email agent's part), and "Custom views" was
added. The first, reports,
moved before "Running an agent": an agent in a chat can report already,
so the Inbox can be used and judged before runs and schedules exist.

## 2026-12-01: An agent is a page, rules are what it asks first

An agent had skills, notes, linked instructions and rules, each with a
place of its own, and a page with five tabs. That was more to learn than
the agent needed. Now it is built like a Notion page
([agents-design.md](agents-design.md#the-agent-page)):

- **Skills are pages under the agent** in the sidebar, opened and edited
  like any page, with "+" for a new one, and "Run" and the schedule at the
  top. Several skills share the agent's connections, approvals, notes and
  tables; a skill holds only the steps of its job.
- **Notes are the agent page's body,** edited in place. Links to the pages
  the agent must follow replace the manifest's `instructions`, and views of
  its tables replace the Data tab.
- **Rules became "Asks first",** a property on each action with side
  effects that the app enforces. Everything asks first by default, and
  "Always allow" on an approval changes it, so nobody writes rules up
  front. Rules are a guarantee, so they can't be text the agent reads. The
  `changes` switch moved to drafts, where it means something.
- **Agent data stays small:** store what the agent made and refer to what
  it read, and clear finished rows of queue tables after a set time, along
  with run records. Rewriting history to make a space smaller waits until
  a real space needs it.

In the roadmap, "Rules" became "Asks first", the agent page split into
"Skills as pages" and "The agent page", and "Agent data stays small" and
"A space's size" were added.

## 2026-12-01: What a person edits by hand on an agent

An agent's page is an overview. By hand a person changes its name and
icon, and edits its skills and notes: "Edit" opens one in the page editor,
where a skill's title is changed too. Asking the agent to change itself
stays the other way to do all of it. The lines on what the agent and each
skill do are always written by the AI and never edited by hand, so they
stay true to what the skills say: the agent writes them when it changes
itself, and after a person changes a skill the AI writes that skill's line
and the agent's again. The files beside a skill's `SKILL.md` are only read
for now.

## 2026-12-01: Agent settings before running agents

An agent can be made and changed by talking to it (#167), but what it
became can't be seen or corrected by hand: its name, icon and description,
and the skills it wrote for itself. So a settings page for each agent comes
next, before running agents, and the agent page (with its list, activity
and run records) later grows from it. Skills there are read the way the
open format writes them, which can be several files: a `SKILL.md` and the
files it points to.

## 2026-11-30: The window for agents, and several spaces sooner

How agents show in the window was worked out before building them
([product-design.md](product-design.md#the-window),
[agents-design.md](agents-design.md#in-the-window)): Inbox and Agents above
the page tree with every space listed below, the AI chat as the panel for
talking to any agent, skills as buttons, and feedback kept in an agent's
notes. Three things moved because of it:

- **A first Inbox, from step 7 to step 5.** Twice a day the email agent has
  some twenty emails to approve, which needs a queue rather than cards in a
  conversation. Mentions and replies stay in step 7.
- **Schedules on one device, from step 9 to step 5.** "Do my email twice a
  day" only needs the app to run it on the computer the schedule is tied
  to, while the app is open there, with no runner. Events, and schedules that run while laptops are
  closed, stay in step 9.
- **Several spaces at once, and reading across them, from step 7 to
  step 5.** One Inbox can only cover every space if all of them are open,
  and the first agent that needs two is already there: one that reads
  scripts and thumbnails in Content and writes posts in Marketing. An
  agent lives in one space and can read others; changing pages outside its
  own space was set aside until a case needs it.

Step 5 was split into three parts to show the order: the email agent and
the video pipeline first, then more than one space, then drafts and the
rest. "Agent profile" became the agent page and moved into the first part,
and workflows (a database whose Status options are the steps) were added to
the last.

## 2026-11-29: Permission requests wait for agents

The harness adapter was finished for the chat (#85) without permission
requests, which moved to "Running an agent" in step 5. The chat gives the AI
only the workspace's own tools, which can't delete and never ask, so there
was nothing to answer yet. Requests start when an agent's scripts need the
harness's tools for files and commands.

## 2026-11-29: AI providers, starting with Claude

The AI the app works with is connected in Settings, one provider at a time.
Claude came first, through Claude Code, as planned. Others are to follow:
ChatGPT, open-weight models and image generation models. So what was "one
adapter per harness" became a list of providers, each of which says whether
it can work on this computer and what it can be used for, and the first step
of the harness adapter (step 4) was done as "Connecting an AI" (#80).
"More AI providers" was added under "Later".

## 2026-11-29: What a shared knowledge base needs

Added what a company needs from a shared knowledge base that wasn't on the
roadmap yet: a test at company size and answers with sources (step 6),
protected pages (step 7), and embeds and admin basics under "Later".

The same day the roadmap was split: the plan stays in
[roadmap.md](roadmap.md), these decisions moved here, and the finished items
shrank to one line each, since the details are in their PRs and the design
notes.

## 2026-11-28: Agents before more editor polish

Moved the remaining editor and database polish (side peek, Trash, page
history, filters, more column types, page icons, favorites) out of step 3,
to "Editor and databases" under "Alongside", to pick up after the agents.
Step 3 finished with what was left, and then the agents start.

Step 4 became a simple AI integration: a chat window that reads and changes
the workspace, and writing commands on selected text. Drafts, review and
apply, undoing a draft and the sync changes agents need moved to step 5.

## 2026-11-27: Renamed to Sawmill

The product was renamed from Pagemesh to Sawmill (#41), including the
release identifier, `dev.sawmill.app`.

## 2026-11-26: Daily use as soon as possible

Start using the app for real work right away: an installed version for daily
use, with agents handling email and the video pipeline, while the rest is
built. Step 4 therefore starts with a release for one person, and step 5
starts with the parts of agents that those two jobs need (marked **First**).

The repository became public so the installed app can read GitHub Releases.
Without an Apple Developer account, macOS builds are signed with a self-made
certificate, so every release has the same signature; proper signing and
notarization wait for the internal release in step 7. (Without a Team ID,
the keychain still asks once after each update: see "Signing" in
apps/desktop/README.md.)

## 2026-11-25: From notes to the place a team works

The direction widened, from a note-taking app to the place a company's team
works, with agents doing much of the work
([product-design.md](product-design.md)). Steps 4 to 10 follow from that:

- Steps 4 to 7 need no server. The first server, a small relay, comes with
  chat in step 8.
- The app is for our own team until step 10.
- Bring AI in by being the place the agents people already use (Claude
  Code, Codex) can work in, rather than shipping our own agent.

## Earlier: the unknowns that could have changed the design

- **Sync first.** Sync was the riskiest part, so it came first and has a
  tested foundation ([sync-design.md](sync-design.md)).
- **Windows** behaviour is covered by CI (nightly).
- **Milkdown as the editor.** Tiptap, BlockNote and Milkdown were compared
  on 12 example pages (the comparison itself was removed on 2026-11-30;
  it is in the history as `spikes/editor-roundtrip`).
  Milkdown, with remark set to `-` bullets and unpadded tables, keeps raw
  HTML and footnotes, and after a page's first save a one-word edit changes
  one line. Crepe, Milkdown's ready-made editor, was ruled out because it
  brings in Vue; the menus are our own, in React.
- **A database view's sort is for everyone**, as in Notion: it is kept in
  the view, in the page's `meta.json`, and syncs. Which tab is open is per
  device.
