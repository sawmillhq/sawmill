# Product design: a workspace for a company's people and agents

**Status: being designed.** Pages, sync ([sync-design.md](sync-design.md))
and a first AI chat are built; nothing else here is. This records the
direction, what has been decided, the design proposed to go with it, and the
questions still open, so the discussion can continue later.

## The idea

The app grows from a note-taking app into the place a company's team works,
with agents doing much of the work. It merges three things:

- **Notion:** pages and databases, to organize what the company knows.
- **Slack or Teams:** channels and messages, to talk in text.
- **T3 Code:** agents that work in a Git repository, each in its own copy,
  with the result reviewed before it lands.

T3 Code works well for developers, but most people have no idea how to deal
with pull requests and merges, and it has no place for notes or for a team's
conversation. The app keeps what makes that way of working effective
(isolation, review, history) and hides the machinery.

Everything lives in Git repositories the company owns, except large files
such as video and audio. Agents come from the harnesses people already use
(Claude Code, Codex) and work in those repositories on the company's tasks
and projects. Most of this is invisible to the people using it, who are no
longer only developers.

## Decided so far

Decided on 2026-11-25:

- **Everything in Git, except large files.** Pages, tables, messages, tasks
  and agent definitions are plain files in Git. Video, audio and other large
  files stay out ([What stays out of Git](#what-stays-out-of-git)).
- **The machinery stays invisible.** Nobody using the app deals with
  commits, branches, pull requests or merges, and the interface doesn't use
  those words.
- **A company is several repositories,** called spaces, each with its own
  list of people. What one space needs from another must not turn into
  copies everywhere ([Spaces](#spaces)). Reversed on 2026-12-14: a
  workspace is one repository with folders in it
  ([decisions.md](decisions.md)).
- **Agent and task.** The bundle of instructions, rules, connections and
  files that used to be called a task is an **agent**
  ([agents-design.md](agents-design.md)). A **task** is a piece of work
  owned by a person or an agent.
- **No server for now.** The next steps are built without one, and a server
  is added later ([Servers](#servers)).
- **Internal first, and cheap.** The first version is for our own team. It
  may open to the public later, with a paid subscription.

Decided on 2026-11-30, when the window was worked out for agents:

- **Three columns, each with one job:** where things are, the thing itself,
  and the conversation about it. Changed on 2026-12-10, below.
- **Inbox and Agents above the page tree, and every space listed below
  them,** all open at once. No switching between spaces. The agents moved
  below the spaces on 2026-12-10, and then to Work's sidebar.
- **One conversation with any agent.** The AI chat becomes the agent panel,
  and what it is today becomes a built-in agent, Sawyer.
- **An Inbox early,** for what agents need from you and what they did.
- **An agent lives in one space and can read others**
  ([Access across spaces](#access-across-spaces)).

What was decided about agents themselves that day (skills as buttons, notes
for feedback, schedules on one device, workflows) is in
[agents-design.md](agents-design.md#in-the-window).

Decided on 2026-12-10, when the window was looked at again with agents at
its centre ([The window](#the-window)):

- **One thing or two side by side,** not three columns. Anything can be
  the main thing or stand beside another, a conversation too.
- **One side pane** in place of the side peek, the chat beside the page
  and the floating chat.
- **The sidebar leads with the work:** the Inbox, a new chat with a
  particular agent, and Activity, a list of its own for what is running.
  The page trees come after, and the agents below those. Changed later
  that day, below: the work and the page trees each got a sidebar.
- **The app opens where it was left,** with the Inbox one click or one key
  away from anywhere.
- **A new chat starts by choosing who to talk to:** the agent talked to
  last, or Sawyer when there is none.
- **Two steps for what an agent does alone:** it asks first, or it does it
  alone. The app counts the answers and proposes the step. What it does
  alone leaves no Inbox item: it counts in the day's summary and shows in
  Activity ([agents-design.md](agents-design.md#asks-first)). Since
  2026-12-14 this comes with connections, below.

Decided later on 2026-12-10, when one sidebar for the work and the pages
still mixed two ways of working ([Two modes](#two-modes)):

- **Two modes, with a switch at the top of the sidebar.** Work: the
  Inbox, the conversations and the agents, with a document beside.
  Library: the page trees, with a chat beside.
- **The sidebar always matches the main pane.** Something of the other
  mode's kind opens beside, and each mode remembers where it was.
- **Activity is a list in Work's sidebar,** not a row that opens one, and
  the agents are there too, open.

Decided earlier and still standing: the app always owns syncing
([sync-design.md](sync-design.md)), credentials are never synced, and agents
run on the user's own Claude Code or Codex rather than an agent we ship
([agents-design.md](agents-design.md#decided-so-far)).

Decided on 2026-12-14, when a conversation no longer covered a piece of
work ([tasks-design.md](tasks-design.md)):

- **A task is a page with steps,** which gathers the conversations,
  Inbox items and pages that belong to it and says where it stands.
- **Every skill that is started makes a task,** and Activity lists the
  tasks with the chats that belong to none.
- **"Asks first" comes with connections.** The app enforces it for the
  actions it runs itself, through a connection. Until then an agent asks
  because its skill says so, and where this document says the app
  enforces what an agent asks first, that is what it means
  ([agents-design.md](agents-design.md#asks-first)).

The rest of this document is the design that goes with those decisions.
Apart from the parts named above, it is proposed and hasn't been confirmed
point by point.

## The model

Three nouns:

- **Pages:** what the company knows, as pages and tables. As today.
- **Threads:** where people and agents talk. A channel is a list of
  threads and a comment on a page is a thread. Mention an agent in a
  thread and it does the work, then posts its changes for review in that
  same thread. A task was a thread with an owner and a status until
  2026-12-14: it is now a page with steps, and its threads belong to it
  ([tasks-design.md](tasks-design.md)).
- **Agents:** teammates with a page of their own, defined by files in a
  space. The page's properties say what the app lets them do (what they ask
  first, their connections), its body is their notes, with links to the
  ordinary pages they should follow, and their skills are pages under it
  ([agents-design.md](agents-design.md#the-agent-page)). A **skill** is one
  job an agent can do, such as "Check the hook": a Markdown file to read,
  and the button that starts it. Which harness runs an agent is a setting
  on it; the app enforces what it asks first, not the harness.

The thread is what the three products share. In Slack it's a conversation,
in T3 Code it's a conversation with an agent that ends in a pull request,
and in Notion it's the comments on a page. One kind of thread, which people
and agents both take part in and which can end in changes to review, covers
all three. Chat, comments and agent runs are then views of the same thing
rather than three products side by side.

Threads between people come with step 7. Until then the conversation with an
agent is a conversation in a pane ([The window](#conversations)), which is
what a thread with an agent will look like.

## The words people see

| Git | What people see |
|---|---|
| Repository | A space (Marketing, Finance, Private) |
| Commit, push, pull | Nothing, just "Synced" |
| Branch and worktree | Draft |
| Pull request | Changes to review |
| Merge | Apply |
| Revert | Undo |
| Log | History |

A developer mode can show files, Git and an agent's raw steps, for whoever
builds the agents. It's off by default.

## Spaces

> Changed on 2026-12-14 ([decisions.md](decisions.md)): a workspace is one
> repository, and what this section calls spaces become folders in it,
> with agents that belong to the workspace. What follows, and "Access
> across spaces", is the earlier design, kept until the window and the
> agents no longer work this way. A part only some people may see is then
> another workspace, without links, views or agents across the two.

A **space** is one Git repository: what [sync-design.md](sync-design.md) and
the code call a workspace. A **company** is a set of spaces. Git hosts grant
access per repository, so a space is also a list of who may see it.

- **A space is an access list, not a department.** If the same people may
  see video production and marketing, those are two sections of one space.
  A separate space is only for a different list of people: Finance, or
  Content if freelance editors work in it and shouldn't see the rest.
- **Everyone has a private space,** synced only between their own devices,
  for personal notes and personal agents.
- **On GitHub the company is an organization,** and its spaces are the
  organization's repositories that carry the `sawmill-workspace` topic.
  The app lists the ones a person can open; the rest are invisible to them.
  A free organization allows unlimited private repositories and
  collaborators.

### Access across spaces

Different parts of a company need each other's work: marketing needs the
scripts and thumbnails that video production makes. Nothing is copied for
that. Each thing lives in one space and other spaces refer to it, in three
layers:

1. **Fewer spaces.** Most of the need disappears when sections that the
   same people may see share a space.
2. **People belong to several spaces.** Marketing gets access to Content,
   the space for video work, and each person's app holds every space they
   belong to, so search covers all of them. Marketing's pages then refer to
   things instead of holding them:
   - A **link** stores the space's id and the page's id, so it always opens
     the current version. Someone without access sees where the page lives,
     not its content.
   - A **view** shows a table from another space inside a page, filtered.
     The rows stay where they are.
   - **Files** such as thumbnails are linked the same way, and the bytes
     are stored once.
3. **An agent lives in one space and can read others** (decided on
   2026-11-30). It writes only in the space it lives in, and its reading
   list names the spaces it may read. It runs with the access of whoever
   started it, so it never reads more than that person can.

The example, set up this way:

| | Content | Marketing |
|---|---|---|
| Holds | A Videos table, the scripts, the thumbnails its agents generate | A Social posts table and campaign pages |
| People | The video team and freelance editors; Marketing can open it | The marketing team |
| Agents | Script and thumbnail agents | A Social agent that reads Content |

Marketing's week page shows a view of the videos about to publish. The
Social agent reads a video's script and thumbnails in Content, and writes
posts in Marketing that link to the thumbnail. Nothing in Content changes.

The Social agent's skills also show on the pages it can only read, since the
moment to ask for posts is while looking at the script. On a video's page in
Content, "Write social posts" is there, marked with where the result goes:

```text
| Content / Videos / Ep. 42      | Social                  v |
|                                | About: Ep. 42             |
| # Git worktrees explained      |                           |
|                                | [Write social posts]      |
|                                |   adds to Marketing       |
```

The posts arrive as an Inbox item labelled Marketing. From Marketing the
same skill starts the other way round, by picking the video.

Rules that go with it:

- **One space to write in.** A run then stays one change, with one review
  and one undo, and what an agent can change fits in a sentence ("changes
  Marketing only"). If a video's page should show whether it has posts, it
  gets a view of Marketing's table for that video; the rows stay in
  Marketing.
- **Who sees the agent.** Someone who is only in Content never sees the
  button: the agent's files aren't on their device. Someone who is only in
  Marketing sees the agent, which says it needs access to Content.
- **Changing pages outside its own space: not yet.** A personal agent that
  works on shared pages would need it. The idea for it: an agent acts alone
  only in its own space, and anywhere else it can read it only proposes,
  as suggestions on the page that the person accepts. Set aside on
  2026-11-30 until a real case needs it.
- **Part of a space.** If Marketing may see only part of Content, that part
  moves to a space both can read. It is a move, not a copy.
- **Leaving a restricted space.** An agent that reads a restricted space
  and writes to a wider one always needs review, so a person approves what
  leaves.
- **Records.** A published post pins the version of the thumbnail it went
  out with. That is a reference to a version, still not a copy.

Limits:

- **View-only means no comments.** A comment is a write to the repository.
  For colleagues, edit access with history and undo is the simpler choice;
  view-only is for outsiders.
- **View-only needs a GitHub organization.** On a personal account every
  collaborator can also write.
- **Not Git submodules or mirrored folders.** Submodules don't change who
  can read what, and mirrors are the copies this avoids.

What this adds to the build: the app opens several spaces at once (today
one), every space gets a stable id, and links, views and agent runs carry
that id. The workspace's tools for the AI (the MCP server) serve several
spaces too: reading for the spaces on an agent's list, writing only where
it lives ([roadmap step 5](roadmap.md#5-agents-as-files)).

## Drafts and review

An agent never works in the files people are editing. Each run gets a
**draft**: its own copy of the space, on a hidden branch
([agents-design.md](agents-design.md#drafts)).

- **Nothing changes for anyone else until the draft is applied.** Several
  agents can work at once, and a bad run is discarded without a trace.
- **A run ends with changes to review,** which reach the person through
  the Inbox. Review shows outcomes in the main area, with the run's
  conversation beside it: the agent's own summary first, then each page
  with its changes marked, the rows added to a table, the emails that will
  go out. Never file paths or diffs.
- **Three answers.** Ask for changes is a reply in the conversation, and the
  agent continues on the same draft. Apply makes the changes real, merged
  with the same rules as a sync. Discard drops them. An applied change can
  be undone from History.
- **The agent's properties decide who applies.** A draft from an agent
  whose changes apply themselves does so, and is listed under what agents
  did without you. Anything with an effect outside the space, such as
  sending an email, asks first until a person allows it, and the app
  enforces that ([agents-design.md](agents-design.md#asks-first)).
- **Nobody judges a shell command.** Most people can't answer "allow this
  command?". Agents run sandboxed under rules set up front, and ask only
  about effects outside the space.

## The window

Decided on 2026-12-10, in two rounds.

The first replaced the three columns of 2026-11-30 (where things are, the
thing itself, the conversation about it). Those kept a conversation beside
a page for good, so it could never have the window to itself, and they
left three ways to show a second thing: the side peek, the chat beside the
page and the chat floating over it. The sidebar was mostly page trees, and
work in progress showed nowhere but inside the chat. In their place came
panes, and one sidebar with the work first and the page trees under it.

The second, later that day, gave the window two modes. The app rests on
two ways of working: T3 Code's, with documents added, and Notion's, with
agents added. Both are wanted, at different times of the day, and one
sidebar holding both mixed them: a click in it could turn the main pane
from a conversation into a page. So each way gets a layout of its own
([Two modes](#two-modes)).

The window has three parts:

- **The switch** between the two modes, Work and Library, at the top of
  the sidebar.
- **The sidebar,** which lists what the mode is about: the work, or where
  everything is.
- **One thing, or two side by side.** A page, a database, a row, a
  conversation, the Inbox, an Inbox item, an agent or a skill.

In Work:

```text
+-----------------+---------------------------+---------------------+
| Search          | Script coach              | Ep. 42        [] x  |
| [Work]  Library |                           |                     |
| Inbox         4 | You: check the hook       | # Git worktrees     |
| v Activity   [+]|                           | explained           |
|   Email       3 | Script coach: the first   |                     |
|   Script coach ~| line promises more than   | Hook                |
|   Title ideas   | the video shows...        | Most developers     |
|   All activity  |                           | have never...       |
| v Agents      + | [Check the hook]          |                     |
|   Script coach  | [Tighten the intro]       |                     |
|     Check hook  |                           |                     |
|   Email         | About: Ep. 42             |                     |
|          Synced | Ask Script coach...       |                     |
+-----------------+---------------------------+---------------------+
```

In Library:

```text
+-----------------+---------------------------+---------------------+
| Search          | Content / Videos / Ep. 42 | Script coach  [] x  |
| Work 4 [Library]|                           |                     |
| Favorites       | # Git worktrees explained | [Check the hook]    |
|   Ep. 42        |                           | [Tighten the intro] |
| v Private       | Hook                      | [Title ideas]       |
|     Journal     | Most developers have      |                     |
| v Content       | never...                  |                     |
|     Videos      |                           |                     |
|       Ep. 42    |                           | About: Ep. 42       |
| + Add workspace |                           | Ask Script coach... |
| Trash    Synced |                           |                     |
+-----------------+---------------------------+---------------------+
```

Built so far: the two panes, the two sidebars with their switch (#287),
and each mode with its own panes (#289), without runs in Activity and the
Inbox's key. The sidebar shows the mode of what the main pane holds, and
the switch leads to the place of the other mode that was open last: the
Inbox when Work has none yet, the page last open when Library has none.
A page asked for from Work opens beside what Work holds: from search, a
link, an Inbox item's page, a page an agent shows, or a new page. The
switch puts a mode back as it was left: its place, the page beside it,
and the conversation beside it if there was one, showing the one it
showed. The main pane has tabs (#339), each with its own back and
forward, in a bar across its top as Notion has them, with back and
forward first. There is one row of tabs for both modes: selecting a tab
shows its mode in the sidebar, and the sidebar's switch selects the
mode's tab used last; with none it changes only the sidebar, so the tabs
stay as they are. + or
⌘T opens a new tab: search, as ⌘K has it, with a new page and a new chat
first; what's chosen there takes the tab's place. ⌘-click on a row in the
sidebar, or "Open in new tab" on a right-click, opens it in a new tab,
⌘W closes one, and with the last one closed the pane is empty. A tab
dragged along the bar changes their order. ⌘⇧] and ⌘⇧[ go to the next
and previous tab, ⌘1 to ⌘8 to that tab and ⌘9 to the last. The bar under the tabs starts
with the workspace, then the page's place in its tree. The tabs are kept on the device, and the app opens on
the tab it was left on. Not built: a page of another space beside in Work, which opens
in Library still (#290); each mode's own widths; and a page beside kept
over a restart. The Inbox still shows an item in the list's place. The
steps from there to here are in the
[roadmap](roadmap.md#the-window-in-panes).

### Two modes

- **Work** is for handling what there is to do: answering the Inbox,
  talking to agents and changing their skills, with a document open
  beside. Its main pane always holds the Inbox, a conversation, an agent
  or a skill.
- **Library** is for reading, writing and organizing pages, with a chat
  beside now and then. Its main pane always holds a page or a database.

They look different at a glance. Amber is the colour of agent activity
([brand](../brand/README.md#colour)), so Work's half of the switch is
Amber while Work shows and its sidebar is a shade warmer; Library keeps
Paper and the white switch.

What keeps them apart:

- **The sidebar always matches the main pane.** A conversation never
  fills the main pane in Library, and a page never does in Work.
- **Something of the other kind opens beside.** In Work, a page from
  search or from a link in a conversation opens in the side pane. In
  Library, "Ask" opens the conversation there.
- **The side pane stays while the sidebar is walked.** In Work the
  document stays open from one conversation or Inbox item to the next. In
  Library the conversation stays from one page to the next.
- **Each mode remembers where it was:** what its two panes held and how
  wide they were. Switching back to Work shows the Inbox with the script
  beside it, as it was left.
- **"Fill the window" crosses over.** On a conversation beside a page it
  leads to Work, with the two in each other's place. On a page beside a
  conversation it leads to Library with the page alone: the conversation
  is put away (Back brings it again), as a page made to fill the window
  is what's wanted in sight.
- **Search and the Inbox's count show in both.** In Library the count is
  on the switch, so what waits shows from there too; in Work it is on the
  Inbox's own row.
- **The app opens in the mode it was left in,** where it was left.

The price is a mode to keep track of: a conversation left beside a page
isn't on the screen in Work until it's picked from the list. Every
conversation is listed there, which is what makes that acceptable.

### Panes

The window shows one thing, or two side by side: the main pane and the
side pane. One way of showing a second thing does what took three:

| Mode | Main pane | Side pane | Before |
|---|---|---|---|
| Work | The Inbox | An item | The item took the list's place |
| Work | A conversation | A page | Not possible: a chat was never the main thing |
| Work | A conversation | Nothing | Not possible |
| Library | A page | A conversation about it | The chat beside the page, or floating |
| Library | A database | One of its rows | The side peek |

- **The sidebar opens things in the main pane,** and the side pane stays
  as it is.
- **A list opens what's picked from it in the side pane,** so the list
  keeps its place: an Inbox item, a database's row, a page a conversation
  changed.
- **A link to something of the mode's own kind goes there,** in the pane
  it's in: in Library, a page linked from the side pane opens there, in
  place of the one that was. Something of the other kind opens beside.
  Option-click opens anything in the side pane instead.
- **The side pane has the same two buttons, whatever it shows:** fill the
  window and close. Filling makes it the main pane; when it is of the
  other mode's kind, that means the other mode, with the two in each
  other's place.
- **Never more than two.** Something else opened beside takes the side
  pane's place. What a list opened lies over what was there, which is
  back when it closes: a database's row over a conversation, an Inbox
  item over a document. Where the window is too narrow for two, the side
  pane lies over the main one.
- **No floating chat and no round button.** "Ask" in the main pane's bar
  starts a conversation about what it shows, in the side pane. "New chat"
  in Work's sidebar starts one in the main pane. A chat filling the
  main pane has no "New chat" of its own in its bar (2026-12-11): the
  sidebar's is beside it. In the side pane it keeps one.

### One workspace in a window

A window shows one workspace (2026-12-14, #393): its folders take the
place of the spaces in Library's list, and Work lists its own Inbox,
Activity and agents. Every workspace on the device stays open behind the
window, so one that isn't shown keeps syncing, and the window opened
first starts the scheduled skills of all of them.

- **The switch** is the bottom row of the sidebar, with the workspace's
  sync as a small icon and the app's buttons (Settings, updates) beside
  it (2026-12-15: first at the top, then the row above the sync line).
  It opens the list of every workspace on the device, each with its
  Inbox's count, and "Add workspace…", then what's done to the workspace
  itself (renaming, its icon, importing, its folder, its settings,
  deleting). The name carries the count of the other workspaces' Inbox
  items; the app's icon counts them all.
- **"Open in new window"** beside a workspace in the list gives it a
  window of its own. A workspace shows in one window only: choosing one
  that another window shows brings that window forward.
- **Each workspace keeps its own tabs,** and switching keeps the mode:
  the workspace switched to opens in Work or Library as the window was,
  on its tab of that mode used last (without one, the Inbox in Work, the
  page open last in Library).
- **"New folder"** is the last row of Library's list, below the folders.
- **The windows come back** after a restart (#397): those open when the
  app quit, in the order they opened, each on its workspace, where it
  was on the screen and at its zoom: page zoom (⌘+, ⌘−) is each
  window's own. A workspace opened in a new window again gets its window
  back as it closed, at its place, size and zoom; one that never had a
  window takes the zoom of the one it's opened from. One whose workspace is gone is left out; one whose
  screen is unplugged is placed afresh. With none, the main window opens
  on the workspace last worked in.

### The sidebar

Above both modes:

- **Search,** which finds pages, conversations and agents in either mode.
- **The switch:** Work and Library. While Library shows, Work has the
  Inbox's count.

In Work:

- **The Inbox,** with its count: the first row, outside the part that
  scrolls, since it is what a person checks most. With the sidebar
  hidden, the title bar has a button for it, with the count, and the
  count shows on the app's icon. Its key is chosen when all the keyboard
  shortcuts are looked at again, in one go
  ([roadmap](roadmap.md#developer-essentials)), and so are the keys of
  the switch.
- **Activity:** the conversations and runs of every space, listed right
  in the sidebar: those that wait for a person first, then those at work,
  then those that finished since they were seen (a green tick and a bold
  title, until opened), then the last others, each with its agent's
  picture and a short name the AI gave it (2026-12-11). A click
  opens one in the main pane, and "All activity" under them opens the
  whole list there. This is what T3 Code's list of threads is.
  In the first round it was one row that opened the list in the main
  pane, so going from one conversation to the next took two steps.
- **A new chat** starts from the big "New chat" button at the top of
  Work's sidebar, since a conversation is what Work starts with: a plain
  button the width of the sidebar, so it doesn't compete with the mode
  switch above it (changed on 2026-12-11; before, it was a small button
  on Activity's row). It starts by choosing who to talk to: the agent talked to last is chosen
  already, or Sawyer when there is none
  ([Conversations](#conversations)). An agent's own row, under Agents,
  starts one with that agent. "New chat" was a row of its own first,
  with the pictures of the agents talked to most beside it: a row for
  one action, between two places to go.
- **Agents:** every space's agents in one list, open, each with its
  skills as pages under it and "+" for a new one
  ([agents-design.md](agents-design.md#skills)). This is the mode for
  changing a skill or making an agent, so they no longer sit folded under
  the page trees. Agents' files stay out of the page tree: the `agents/`
  folders never show in it, and neither do an agent's own tables, which
  show as views in the agent's page.

In Library:

- **Favorites:** the pages a person added with a page's `...` menu, from
  every space in one list, and no row at all while there are none. They are the
  person's own, and the same on all their devices: each workspace keeps
  them in a file per person
  ([sync-design.md](sync-design.md#on-disk-format)).
- **Every space, one below the other,** each with its page tree, all open
  and syncing at once. Nobody switches between spaces. The Inbox needs
  this: with one space open at a time it could only show that space's
  items, and a scheduled run in another space would go unseen. Each
  space's row has its menu (rename, importing, settings, deleting), and
  "Add workspace…" ends the list. "+" on a space's or a page's row asks
  what to add there, as Notion does: an empty page, an empty database, or
  a page showing a database the space already has (⌘N makes a page). A page an agent changed
  since the person last saw it has a mark.
- **A space's folders** (2026-12-15): each shows as a row with its icon
  and name, folding like a page, with its page trees under it, even when
  a space has only one: a workspace always has a folder. "New
  folder" is in the space's menu; a folder's own menu renames it, gives
  it an icon and moves it to the Trash with its pages (the last one
  stays). "+" on its row adds at its top. A page dragged onto a folder's
  row, or between the pages of another folder, goes there, and folders
  are dragged into another order by their rows. When the window shows
  one workspace at a time, its folders take the place of the spaces in
  this list.
- **A page's menu:** `...` on a page's or a skill's row, a right-click on
  it, or `...` in the title bar for the open page: rename, duplicate (with
  the pages inside it, and the databases only they show), add to or remove
  from Favorites, move it between Library and an agent, move it to
  another folder, and move it to the Trash. Each menu says at its top what it's for (Page, Skill, Agent,
  Workspace); agents' and spaces' rows open theirs on a right-click too.
- **The Trash** is the last row: one list of what was deleted in every
  space, by a person or an agent, to restore or delete forever, or "Empty
  Trash" for all of it ([sync-design.md](sync-design.md#the-trash)).
  Deleting a page or a skill doesn't ask first, as it can be restored; an
  agent or a folder, with all it holds, does.

Under both:

- **The sync status stays one calm line.** A space with a problem gets a
  mark on its own row.
- **Later:** Activity lists tasks, with their conversations under them
  ([tasks-design.md](tasks-design.md#activity-lists-the-work)), and each
  space's channels and the direct conversations come with chat (step 8).

### Conversations

A conversation with an agent is a thing, as a page is: it has a title and
a row in Activity, and it opens in either pane. In Work it has the main
pane, with what it changed beside it, which is T3 Code's layout. In
Library it is beside a page, which is what the agent panel was.

- **A new chat starts by choosing who to talk to,** with the agents to
  pick from. The one talked to last is chosen already, and Sawyer when
  there is none, so typing can start right away. Picking one shows its
  skills as buttons. In the message box, the name leads to the same
  choice, and `@` switches.
- **Sawyer,** the assistant, is built in and is what the chat was. It
  belongs to no space and works in the space of whatever is open.
- **Skills show as buttons.** On the pages an agent says it works on, its
  skills are buttons in the conversation beside the page, and one click
  starts the job on that page. Elsewhere the agent is picked or named
  with `@` ([agents-design.md](agents-design.md#skills)).
- **One message box,** with `@` for an agent (later a person) and `[[` for
  a page. Work starts by writing to someone.
- **What it is about is said in the message box:** "About: Ep. 42". It is
  set when the conversation starts, from the pane it was asked in, and
  stays when another page opens; `[[` adds a page. Before, it followed
  whatever page was open. Started from an agent's page it says
  "Improving: Script coach". Either way it is the same conversation and
  the same message box: an agent asked to work differently from now on
  changes itself wherever it is (decided on 2026-12-01).
- **Several at once.** A run carries on when another page opens, and
  Activity shows each one that is working.

### The Inbox

One Inbox for every space, with each item labelled with its space. An item
is what an agent has for a person:

- a decision, such as an email to send or a choice between two openings,
  answered right in the Inbox's list, or in the item opened for its full
  context, on any device;
- work that finished, with what it did in plain words;
- a run that failed.

An item belongs to its agent (decided on 2026-12-01,
[agents-design.md](agents-design.md#inbox-items)):

- **The agent writes it as a report,** made of blocks the app draws:
  text, a few numbers, a page with its changes marked. Which blocks
  depends on the work it did. A report is data and never code.
- **One decision per item,** answered in a click or two: options to
  choose from, or something to agree to. The answer goes straight to the agent,
  which carries on from it, so nobody opens a conversation to approve
  something. Two decisions are two items. What the agent recommends is
  chosen already, and one button in the Inbox sends what's chosen in all
  of them.
  A round of decisions is answered from the list, by mouse or keyboard,
  and an answer can be taken back for a few seconds.
- **Every item gives its context:** what started it, what it is about,
  why it needs you and why the agent did what it did. Nobody has to open
  the conversation to understand an item.
- **The agent keeps it up to date.** A later run updates an item, or
  withdraws it when nothing in it needs a person any more. If nobody looks
  between two runs of the email agent, the Inbox shows the replies that
  still wait, and not the one that was answered from a phone meanwhile. An
  updated item says what changed and when.
- **An update never undoes what a person did:** an item that was answered
  or marked done stays so.

In the window (decided on 2026-12-10):

- **An item opens beside the list,** which keeps its place, and the keys
  that walk the list work while it is open.
- **The conversation about an item is part of the item.** Under its
  report and its decision is a message box: when no option will do, what
  is written there goes to its agent, and the conversation carries on
  right there.
- **The Inbox helps it get shorter.** The app counts how a person answers
  each kind of thing an agent asks. After a run of answers that changed
  nothing, it offers to let the agent do that alone from then on, and the
  person decides
  ([agents-design.md](agents-design.md#asks-first)).
- **An empty Inbox is the overview:** what agents did without the person
  today, what is at work now and what is scheduled next.

Items that are done leave the Inbox and stay in the agent's
activity; one that's done is never opened again, and news about it makes a
new item. Items sync, so they show the same on each device, whichever one
the run was on, and an item marked done on one device leaves the Inbox on
the others.

In a shared space everyone sees every item. Later an agent can give an item
to one person, and then only that person has it in their Inbox.

Where agents do the routine work, approving and answering is most of what
people do, so this is the screen to get right. When people join (step 7) it
also takes mentions, replies, changes to pages you follow and what others
ask you to approve.

### An agent's page

"Agents" in the sidebar lists the agents, and each agent opens as a page.
It says in plain words what the agent may do: what it does alone, what it
asks first and how the person answered, its connections, when it starts
and where it runs, with its skills, its recent activity and the feedback
it was given ([agents-design.md](agents-design.md#the-agent-page)).

### Developer mode

Off by default. It adds a Files button to an agent's page, which opens the
agent's folder in the side pane, with a view of the code, and shows the raw
commands and file changes in the conversation. With the conversation in the main pane and the files beside
it, that is the layout T3 Code has, for whoever builds the agents.

### Not settled yet

Worked out with the decisions of 2026-12-10, and not confirmed point by
point:

- **When the side pane closes by itself.** Proposed: what was opened from
  a list goes when the list does (a row beside its database closes when
  another page opens). A conversation in Library and a document in Work
  stay until they're closed.
- **The modes' names.** "Work" and "Library" are the words used so far;
  "Work" says little.
- **Back and forward** with two modes: each mode its own history
  (proposed), or one that crosses from one mode to the other.
- **All of Activity.** The sidebar's list can't hold every conversation
  that finished. Built as proposed: "All activity", under the last
  eight, opens the whole list in the main pane, and that is where a
  conversation is deleted.
- **A link to an agent or a skill from a page in Library:** beside the
  page, by the rule, where an agent's page used to take the main pane.
- **Team chat (step 8):** channels and direct conversations in Work's
  sidebar, or a third mode of their own.
- **What a running conversation asks** (may it run this command?) could
  show in the Inbox too, on this device only, so the Inbox's count is the
  one place to look.
- **Many items of one kind as one card** in the Inbox's list, answered
  together or one by one. Each stays an item of its own
  ([agents-design.md](agents-design.md#open-issues)).
- **The Trash** is a dialog over the window. It could open in a pane like
  everything else.

## Chat

Channels belong to a space, and there are direct conversations between
people and with agents. Chat stays deliberately small: channels, threads,
direct messages and mentions. The value is in threads that do work, not in
matching Slack.

- **Git is the record.** Messages are files in the space, so an agent can
  read the discussion behind a request, and they're owned, searched and
  backed up like everything else. Proposed: an append-only log per device
  per day, so every file has one writer and messages never conflict, the
  rule folder remotes already follow
  ([sync-design.md](sync-design.md#cloud-folder-remotes)).
- **Delivery needs a relay.** GitHub recommends at most
  [6 pushes a minute per repository](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits),
  so a message can't be a push. Messages travel through the relay
  ([Servers](#servers)) and the existing sync writes them to Git in
  batches.
- **Before the relay exists,** threads on pages and tasks work with
  ordinary sync: a reply arrives with the next sync. That is enough for
  work with agents, not for chat.

## Servers

Decided: none for now. There are three separate jobs, and each arrives at
its own time:

| Job | What it does | When |
|---|---|---|
| Git hosting | Stores the repositories and decides who can open each | GitHub, built. Our own hosting with email accounts comes with a public release |
| Relay | Passes messages, presence and "sync now" between running apps | With chat |
| Runner | An always-on machine where agents run on a schedule | With triggers |

**The relay** is one small always-on program. It stays optional: without it
the app falls back to timed sync, and Git remains the only store, so losing
the relay loses nothing. It stores nothing and has no accounts: a key kept
in each space's repository lets anyone who can read that repository join
its channel and decrypt it.

**Hosted Git** is only needed for people without GitHub accounts. When the
app goes public, the relay's program gains email accounts, billing and Git
over HTTPS (a thin server of our own, or Forgejo behind our sign-in). The
app doesn't change, since it already syncs with any Git remote. GitHub's
guidance on pushes also means GitHub only stretches to a small team.

Rough costs, at prices of November 2026:

| Stage | What runs | Per month |
|---|---|---|
| Agent work from pages, spaces, inbox | GitHub, and each person's own Claude Code or Codex | Nothing |
| Internal chat | The relay on one small server | About €5 to €10 |
| Internal schedules | Agents on that server or an always-on computer at the office | No extra hosting, plus model usage |
| Public | Accounts, billing, hosted Git, relay, file storage, backups | Roughly €30 to €80 to start (an estimate) |

For large files, GitHub's large-file storage includes 10 GiB, then costs
$0.07 per GiB a month plus $0.0875 per GiB downloaded. A storage bucket is
about $7 to $15 per TB a month, which is cheaper for video.

The real costs are elsewhere:

- **Model usage** is billed by each person's Claude or Codex plan, not by a
  server of ours, and scheduled agents will cost more than all the hosting.
  A public version starts with customers bringing their own agent login, so
  their usage is never ours to pay.
- **Responsibility.** Holding other companies' data means owing them
  security, backups, uptime and GDPR paperwork. That is the main cost of
  going public.

## Where agents run

- **This device,** with the person's own agent login, for work they
  start and for schedules, each tied to one device that runs it while
  the app is open there ([agents-design.md](agents-design.md#schedules)). This is all there
  is until runners.
- **A team runner:** the app's core without a window, on an always-on
  machine the team owns, for schedules that must run while laptops are
  closed and for triggers. It needs agent
  credentials the company owns rather than someone's personal subscription,
  and a place to keep shared connections.
- **A hosted runner:** the same, run for the team, with a public release.

## What stays out of Git

- **Large files** such as video and audio. Git keeps a small pointer and
  the bytes go in a file store, fetched when someone opens the file. Not
  designed yet. GitHub's large-file storage follows repository access with
  nothing extra to build; a storage bucket is cheaper for video.
  Until then, a folder can sit outside the space, in a place set per
  device, and views show it ([views-design.md](views-design.md#views-over-content)).
- **Credentials.** In the system keychain, per person and device
  ([agents-design.md](agents-design.md#decided-so-far)).
- **Device-only state:** caches, run logs and the search index, in
  `.docsync/`.
- **Data that can be fetched again,** such as an inbox or raw statistics
  ([agents-design.md](agents-design.md#three-kinds-of-content)).

## Order

The build order is in the [roadmap](roadmap.md), steps 4 to 10. It starts
with asking an agent from a page: one person, Claude Code on this device,
no server. That is the smallest thing that tests the core claim,
that someone who has never heard of Git can hand real work to an agent and
approve the result. Our own team is the first customer, replacing its Slack
and Notion use one step at a time.

## Risks and open questions

- **Scope.** These are three mature product categories. Chat has to stay
  small, and every step has to be useful to our own team on its own.
- **Chat in Git** is the riskiest new piece: the volume, a sender going
  offline before their messages are synced, and deletion, since history
  keeps everything (which matters for privacy rules and for how long a
  company wants to keep messages). Prototype it before committing to it.
- **Two people in one page.** In a team tool two people will type in the
  same page at once, and conflict blocks won't be acceptable there. Live
  co-editing over the relay moves up from "Later"
  ([roadmap step 8](roadmap.md#8-channels-and-direct-messages)).
- **Direct messages and private channels** each need a space of their own,
  since access is per repository. That is cheap on our own hosting and
  awkward on GitHub.
- **A review someone else has to approve** must reach their device, so a
  draft's branch has to sync too. The first step, with one person on one
  device, doesn't need it.
- **How threads and tasks are stored:** the files, and how a thread stays
  attached to a selection in a page
  ([roadmap step 7](roadmap.md#7-spaces-people-and-the-inbox)).
- **Sandboxing.** How an agent's commands and file access are confined on a
  person's device (the harness's own sandbox, or one of ours), so that
  nobody has to judge a command.
- **Team credentials.** Where a runner keeps the credentials and
  connections the company owns, since the keychain is per person and
  device.
