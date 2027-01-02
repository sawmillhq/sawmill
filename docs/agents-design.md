# Agents: doing work in a workspace

**Status: being designed.** Of what is here, the files an agent is made
of ([The format](#the-format)) and the agent panel, where an agent is
talked to, made and changed, are built. This records the format of an agent, how agents
show in the window, what has been decided so far, and the questions still
open, so the discussion can continue later. The direction it belongs to is
in [product-design.md](product-design.md).

Until 2026-11-25 this document called the bundle it describes a "task". It
is now an **agent**, and a **task** is a piece of work owned by a person or
an agent ([product-design.md](product-design.md#the-model)).

Since 2027-01-02 the window calls that bundle a **project** (#534,
[decisions.md](decisions.md#2027-01-02-projects-and-a-task-stays-in-one)):
a kind of work with its skills, notes and settings, and its chats and
tasks under it. Its **agent** is the AI together with the project's
skills: who a chat in it is with, and who gets the handle when mentions
come. The files say project since workspace format 7 (#536):
`projects/<id>/project.json`, and `"project"` in a skill's page and a
table's schema. This document still says agent for both in most places,
as the code's own names do until they follow.

## The idea

Pages and databases stay central, as in Notion, but agents also do actual
work: handle email, analyse a YouTube channel, show the state of the
business' finances, track a team's KPIs.

The unit for that is an **agent**: a teammate with a profile, defined by
files in a workspace, that bundles

- skills: the jobs it can do, one procedure each;
- notes: what holds for all its work, the feedback it was given and links
  to the ordinary pages it should follow;
- what it asks first: the actions that wait for a person, enforced by the
  app;
- connections to outside services;
- views: interfaces built for its work, mostly from standard components
  the app supplies ([views-design.md](views-design.md));
- a folder with the code, settings and assets it needs.

A harness (the user's own Claude Code or Codex) runs the agent and develops
it further.

The app provides the structure, so agents fit into the interface: a page
per agent, its skills as buttons beside the pages it works on, an Inbox for
what needs a person, and a lower-level view of the agent's files in
developer mode ([In the window](#in-the-window)).

## Decided so far

- **The app is always responsible for syncing.** Agent folders sync like
  pages, invisibly. Nobody using the app deals with branches, pull requests
  or merges. (A run does use a hidden branch underneath, see
  [Drafts](#drafts).) Real software projects stay in their own repos,
  outside the workspaces (see "Docs in code repos" in the
  [roadmap](roadmap.md#later)).
- **An agent belongs to the workspace** (2026-12-14, in place of "lives
  in one space and can read others" of 2026-11-30). It reads and changes
  all of it, whatever folder a page is in, and everyone with the workspace
  sees it, its files and its synced data (a workspace is the unit of
  sharing, see
  [product-design.md](product-design.md#workspaces-and-folders)). A
  personal agent will live in the person's private workspace.
- **Credentials are never synced.** They stay in the system keychain, per
  person and device. An agent that needs credentials the user doesn't have
  shows that it can't run for them and offers to connect; everything else
  about the agent still works. Built on 2026-12-18 for the secrets its
  scripts need ([Secrets](#secrets)).
- **Schedules start small** (changed on 2026-11-30; before, every run
  started from a person until runners existed). A run starts from a person,
  with a skill's button or a message to the agent, or on a schedule. A
  schedule is tied to one device, runs only while that device is on with
  the app open, and every device shows which one it is
  ([Schedules](#schedules)).
  Events, and runs while every laptop is closed, come with runners
  ([roadmap step 9](roadmap.md#9-triggers-and-runners)).
- **A skill is both the instruction and the button** (2026-11-30): a
  text to read, and what starts the job. It has an id that never
  changes and a title, which is the label used everywhere
  ([Skills](#skills)).
- **A skill is a page** (2026-12-11, to build): an ordinary page that
  names its agent, with the pages its steps point to under it. It is
  edited, linked, searched, moved and deleted as any page is, so nothing
  is built twice. It is no longer a file in the open Agent Skills format,
  and it has no description: its title says what it is
  ([Skills](#skills)).
- **Every run leaves a record that syncs** (2026-11-30), so each device
  shows what happened, not only the one the run was on, and the Inbox is
  the same on all of them. How long records are kept is a setting, and one
  can be deleted by hand. A run finishes on the device it started on, and
  any device can cancel it
  ([Runs and the Inbox](#runs-and-the-inbox)).
- **An Inbox item belongs to its agent** (2026-12-01). It is a file of its
  own, which the agent writes as a report made of blocks the app draws: no
  code. A later run updates or withdraws it, so it shows the latest state.
  It carries at most one decision, answered in the item by choosing or in
  a few words, which go straight to the agent
  ([Inbox items](#inbox-items)).
- **Feedback goes into the agent's notes** (2026-11-30), which it reads at
  the start of every run, so it works from the next run. Folding the notes
  into the skills happens later, with the person ([Notes](#notes)).
- **An agent is a page with its skills under it** (2026-12-01), the way a
  Notion page has properties, a body and pages under it. Its properties say
  what it may do, its body is its notes, and its skills are pages under it
  ([The agent page](#the-agent-page)): in the sidebar at first, on its
  page since 2027-01-01.
- **Rules are what it asks first** (2026-12-01): a property on each action
  with side effects, which the app enforces, not text the agent reads.
  Every such action asks first until a person allows it. There are two
  steps, asks first and does it alone, and the app counts a person's
  answers to propose the second (2026-12-10)
  ([Asks first](#asks-first)). Since 2026-12-14 this comes with
  connections, for the actions the app runs itself; until then an agent
  asks because its skill says so.
- **Agent data stays small** (2026-12-01): store what the agent made and
  refer to what it read, and clear finished rows after a set time
  ([Keeping the data small](#keeping-the-data-small)).
- **One conversation with any agent** (2026-11-30). The AI chat becomes the
  agent panel, and what it is today becomes the built-in assistant,
  Sawyer. Since 2026-12-10 a conversation is a thing that opens in a pane,
  beside a page or with the window to itself
  ([product-design.md](product-design.md#conversations)).
- **Workflows are databases** (2026-11-30, to build later): the options of
  a Status column are the steps, and a step can have a skill attached
  ([Workflows](#workflows)). Changed on 2026-12-14: the rows are tasks,
  which since 2027-01-02 have a checklist and no steps
  ([tasks-design.md](tasks-design.md#workflows)).
- **A started skill makes a task** (2026-12-14): a page, its to-do items
  its checklist, that gathers the run's conversations and Inbox items and says whether
  the work is done ([tasks-design.md](tasks-design.md)).
- **Agents run on the user's own Claude Code or Codex**, connected the way
  T3 Code does it, not an agent we ship. Which harness runs an agent is a
  setting on it, so others can follow.
- **Every agent has the app's built-in skills** (2026-12-10): how to work
  in Sawmill, shipped with the app, always on and never shown to people.
  An agent's code goes in its `scripts/` folder, which syncs
  ([Built-in skills](#built-in-skills)).

## Example agents

Four real agents, used to work out the format. Each stresses something
different.

| Agent | What it does | What it adds to the format |
|---|---|---|
| **Email** | Triages the inbox, drafts replies, sends them after approval | Actions with side effects, approval, sending exactly once, mail that must not land in git |
| **YouTube** | Channel stats and recommendations for what to do next | Time series, charts, the agent producing structured rows (recommendations with a status), not just prose |
| **Moneybird** | An overview of the business' finances | Read-only access enforced by the app, sensitive data |
| **Team KPIs** | A dashboard of the team's KPIs, updated by the team | Several people writing at once, values coming from other agents |

None of the four needs a custom UI. Between them they need an approval queue,
a table or board, a chart, metric tiles, a recommendation list and a report.
So standard components come first, and a custom view is the exception.

The first one to build is **email**: it forces connections, an action that
needs approval, device-only data and a standard view early. The others mostly
reuse that.

## The format

Built on 2026-11-30 in the `docsync` crate (`crates/docsync/src/project.rs`):
reading and writing agents, notes and run records. Nothing writes
run records yet. Its skills are pages that name it (`crates/docsync/src/skills.rs`,
[Skills](#skills)).

```text
projects/<project-id>/
  project.json                   manifest: name, description, icon, ...
  notes.md                       feedback, read at the start of every run
  runs/<run-id>.json             what each run did, one file per run
  inbox/<item-id>.json           what it has for a person, one file per
                                 item, updated by later runs
  views/<view-id>/               its views (views-design.md)
  scripts/  assets/              the agent's own; an uploaded icon goes in
                                 assets/
databases/<db-id>/schema.json    its own tables: "project": "<project-id>"
.docsync/projects/<project-id>/  this device's own, never synced
```

- **An agent's id is random,** like a page's, so renaming it edits one
  field, and two agents made on two devices never share a folder.
- **An agent is an entity,** like a page or a database: deleted on one
  device while something in it changed on another, it comes back whole.
- **Its own tables are ordinary databases** (decided on 2026-11-30), rows
  and all, whose `schema.json` names the agent. So they read, merge and
  show like any other, and the MCP tools already work on them. The earlier
  sketch kept them in the agent's folder with rows as JSON files there,
  the row format from before rows were pages.
- **Device-only state** (caches, a run's raw output, temp files, downloaded
  mail) goes in `.docsync/projects/<project-id>/`, which never syncs. Data that
  can be fetched again, such as the inbox, is kept there, so no table needs
  a sync setting.
- **No new workspace format.** The folder is new, and an older version
  syncs its files as it does any other; it just doesn't restore a deleted
  agent whole.

A run's record, written by the device it runs on; any device may later
cancel it, a field of its own, so those writes merge:

```json
{
  "device": "<device-id>",
  "id": "<run-id>",
  "person": "<person-id>",
  "skill": "triage",
  "started": 1764489600,
  "status": "needs-you",
  "summary": "23 new: 14 archived, 6 drafts, 3 for you"
}
```

`status` is `working`, `needs-you`, `done`, `failed`, `stopped` or
`cancelled`; `ended` comes with the end; `asked` holds what a person asked
when no skill was named; no `person` means a schedule started it. Times are
seconds since 1970, as commits have. Fields this version doesn't know stay
when a record is written again, so the steps, closing answer and changed
pages can join when running agents need them. Whether a person has dealt
with it isn't in the record: that is on the Inbox item
([Inbox items](#inbox-items)).

The manifest for the email agent, as a sketch. Of its fields, the app reads
`name`, `description`, `harness`, `keep_finished`, `schedule` and
`secrets` so far; the rest stay as written until
the steps that use them:

```json
{
  "actions": {
    "send": {"asks_first": true, "connection": "mail"}
  },
  "changes": "apply",
  "connections": {
    "mail": {"kind": "mcp", "scopes": ["read", "draft", "send"], "server": "gmail"}
  },
  "description": "Triages the inbox and drafts replies",
  "harness": "claude-code",
  "id": "<agent-id>",
  "keep_finished": "90d",
  "name": "Email",
  "schedule": [
    {
      "days": ["mon", "tue", "wed", "thu", "fri"],
      "device": "<device-id>",
      "device_name": "Anna's Mac mini",
      "skill": "<skill page id>",
      "times": ["08:00", "16:00"]
    }
  ],
  "views": [
    {"database": "<drafts-db-id>", "filter": {"status": "draft"}, "type": "approval-queue"}
  ]
}
```

What the parts are for:

| Part | Purpose |
|---|---|
| `name`, `description` | Who the agent is, with a picture in `assets/` |
| `harness` | Which harness runs it: `claude-code` or `codex` |
| skills | One job each, with an id and a title, shown as a button: pages whose `meta.json` has `"project"` set to its id, as its tables are databases that do; not listed in the manifest ([Skills](#skills)) |
| notes | `notes.md`, in plain Markdown: what holds for all its work, the feedback people gave, and links to the ordinary pages it must follow. A handbook page on refunds is then documentation for people and an instruction for the agent at once ([Notes](#notes)) |
| runs | A record of each run, written by the device it ran on ([Runs and the Inbox](#runs-and-the-inbox)) |
| inbox | Its Inbox items: what it has for a person, as a report it keeps up to date ([Inbox items](#inbox-items)) |
| `secrets` | The keys, tokens and passwords its scripts need, by variable and name ([Secrets](#secrets)). Their values live in the keychain, never here |
| `connections` | External services and the scopes the agent may use. MCP servers are the likely mechanism. Credentials live in the keychain, never here |
| tables | Its data: databases whose `schema.json` has `"project"` set to its id, not listed in the manifest |
| `actions` | Anything with side effects, with whether it asks first (`asks_first`, true until a person allows it, [Asks first](#asks-first)) |
| `changes` | Whether the agent's changes to the workspace apply themselves (`apply`) or wait for a person (`review`). Comes with drafts ([Drafts](#drafts)) |
| `keep_finished` | How long finished items are kept: run records and the finished rows of its queue tables. `7d`, `30d`, `90d`, `1y` or `always` ([Keeping the data small](#keeping-the-data-small)) |
| `schedule` | When it starts by itself: a skill by its id, days and times, and the device that runs it. Shown on the skill's page ([Schedules](#schedules)) |
| `works_on` | The pages and databases where its skills show as buttons. Not used by this one |
| `views` | Standard components bound to the agent's databases. Its own views are in `views/` ([views-design.md](views-design.md)) |

`harness` and `changes` were added on 2026-11-25 with the profile and the
rules, and `schedule` and `works_on` on
2026-11-30 with the window. On 2026-12-01 `instructions` (a list of linked
pages) went into the notes, `keep_runs` became `keep_finished`, and an
action's `approval` became `asks_first`. `reads`, the other spaces an
agent could read, was dropped on 2026-12-14 with the spaces themselves,
never having been used. All of these are sketches, and the
least settled.

### Three kinds of content

This split decides whether sync stays invisible:

| | What | Synced? | How it merges |
|---|---|---|---|
| **Definition** | manifest, skills, notes, UI, scripts, settings, template assets | Yes | Line merge for text; agent edits reviewable |
| **Data** | what the agent produces and works on: drafts, recommendations, KPIs, a record of each run and its Inbox items | Yes, as rows of its tables; a run's record and an Inbox item are one small file each | Field by field, one file per row, run or item |
| **Runtime** | caches, a run's raw output, temp files, downloaded inputs | No, in `.docsync/` | Never merged |

Without it, runs write logs and output into the agent's folder, which means
churn and conflicts on every run. Data that can be fetched again (the inbox,
raw YouTube stats, Moneybird figures) is runtime, not data. A run's record
is data, but small and written by one device, so it adds one file per run
and nothing to merge.

An email draft, for instance, is a row in the agent's own Drafts table
(To, Subject, Reply, Message id, Status: draft, sent or skipped). The
approval queue is the Inbox itself: an item for each draft, with sending
it as its decision ([Inbox items](#inbox-items)). Editing a draft is
editing the row, and the run's record links to the rows it made. The email it answers is never
copied in: the queue fetches sender, text and thread from the mailbox when
it shows the row.

### Keeping the data small

Decided on 2026-12-01. Two different things grow: the files in the workspace
now, which the app loads, shows and merges, and the history, which keeps
every file the workspace ever had. Deleting helps the first, never the second.

- **Store what the agent made, refer to what it read.** A row holds the
  reply the agent wrote and the message's id, not the message. What can be
  fetched again is runtime. So the history holds the agent's own output,
  and what it read never lands in git.
- **Queue tables clear their finished rows.** A table says which of its
  statuses are finished (sent, skipped), and finished rows are deleted
  after the workspace's `keep_finished` time, along with the agents'
  finished run records. Rows still waiting are never deleted. A table without finished
  statuses, such as KPIs over time, is the agent's product and is kept.
  This also keeps every commit small: a row is a file, and git writes a
  folder's whole listing again with each change in it.
- **How it's built** (2026-12-17, #437). A select column's `finished`
  choices say which rows are finished, and only in an agent's own table
  (`"project"` in its schema.json): an agent gives them through the column
  tools, which makes the table its own. A person sees and changes them
  in a select column's menu in that table ("Finished when", #439); the
  window never makes a table an agent's. Past the Keep time the app clears
  ended run records, closed Inbox items, finished rows (from their last
  edit) and done tasks a schedule made with nothing of theirs left in the
  Inbox; what has pages under it stays. Since 2027-01-02 each device also
  clears its own conversations that were done that long ago, and those
  of a task that is gone ([tasks-design.md](tasks-design.md#done)): they
  don't sync, so there is no commit for them. Every device clears, after a sync
  and at most once an hour, in a commit of its own ("Clear finished
  items") that the Trash leaves out. A row edited on one device while
  another cleared it comes back, as any deleted entity does
  (`docsync::keep`).
- **A size limit and a secrets check** on what an agent commits, with the
  [sync changes](#what-it-changes-in-the-sync-engine), stop a run that
  puts a large export or a list of customers into a row.
- **The workspace's size is shown in its settings,** split into pages, media,
  agent data and history, and an agent whose data grows fast is pointed
  out, so a misbehaving one is noticed within days.
- **History is accepted as it is.** Text rows are small: an email agent
  with 20 drafts a day writes about 10 MB a year before git compresses it.
  If a real workspace ever needs more, agent data can move to a ref of its own
  that the app squashes now and then, which is safe because nobody edits it
  by hand. That breaks "the shared repo is never rewritten", so it waits
  until a workspace shows the need.
- **Folder remotes gain a pack with every sync** (#181), with or without
  agents, but agents that sync often make it grow faster.

## In the window

Decided on 2026-11-30, and changed on 2026-12-10. The window as a whole is
in [product-design.md](product-design.md#the-window): two modes, Work and
Library, each with its sidebar, and one thing or two side by side. This
is the agent's part of it. Where this section says "the agent panel" or
"the panel", that is what is built: the chat beside the page or floating
over it, which becomes a conversation in a pane.

### Skills

A skill is one job, such as "Check the hook". It is a page, and it is also
what shows as a button.

Decided on 2026-12-11: **a skill is an ordinary page.** Until then a
skill was a `SKILL.md` in the agent's folder, shown in the page editor.
That made two of everything a page has: the editor's wiring, links,
backlinks, following a rename, the Trash, the sidebar's rows. What was
added to pages later was missing from skills or built again: writing on
below the text, images, conflict blocks (#179), a link to a page under a
skill. As a page a skill gets all of it, now and later. What is built
today is under [Built so far](#built-so-far-skills-as-pages).

```text
pages/<page-id>/page.md      the steps, as any page's text
pages/<page-id>/meta.json    {"name": "Check the hook", "project": "<project-id>", ...}
pages/<other-id>/            a page under it: "parent": "<page-id>"
```

- **A page that names its project.** `project` in a page's `meta.json`
  makes it that project's skill (`agent` before format 7), the way
  `project` in a database's `schema.json` makes it the project's table ([The format](#the-format)). The pages under
  a skill are its subpages and belong to the agent through it. Nothing of
  a skill is left in the agent's folder.
- **An id and a title.** The id is the page's, random and never changed,
  so a schedule or a workflow step that names the skill keeps working.
  The title ("Check the hook") is the page's name, the label used
  everywhere: on the button, in the sidebar, the activity and the Inbox.
- **No description** (2026-12-11). The agent's prompt holds its skills
  whole, so nothing picks a skill by a line about it, and to a person the
  title says what it is. The line the AI wrote under a skill's title is
  gone. The agent keeps its own line, which lists and pickers show.
- **Everything a page has.** The same editor, with images and files,
  toggles, conflict blocks and an icon. `[[` links to it from any page,
  skill or notes, and from it to any of them; a new title after `[[`
  makes a page under it. Links follow a rename, "Linked from" lists what
  points to it, search finds it, and it goes to the Trash and comes back
  as a page does.
- **Pages under it** hold what the steps point to and is too long for
  them: a checklist, examples, a policy for that one job. They are
  ordinary subpages, made with "+" beside the skill or with `[[`, and
  linked from the steps. Only the page directly under the agent is a
  skill, with a button; the ones under it are read when the steps need
  them.
- **Moving makes and unmakes one.** In Work's sidebar a page under a
  skill dragged onto an agent, or between its skills, becomes a skill; a
  skill dragged onto another agent moves to it, and one dropped on a
  page under an agent becomes a page under that one (#306). Library and
  Work never show at once, so a page from Library becomes a skill, and a
  skill a page in Library, by a command in "…" in the page's title bar.
  On a page of Library, "Move to an agent…" lists each agent with its
  skills and the pages under them: onto an agent it becomes a skill,
  under a skill or a page of one a page under it. On a skill or a page
  under one, "Move to Library…" lists Library's tree. Both search. Each
  sets or clears `project` as needed (`move_page` with `project` or
  `library`), and the window follows the page to the other mode. The
  pages under it go along. A handbook page that turned
  into a procedure needs no copy.

What is different from other pages, and nothing else:

| | A skill | Any other page |
|---|---|---|
| **Listed** | On its agent's page, in Work; Library's page tree leaves it out | In Library's page tree |
| **Mode** | Work: it opens in Work's main pane, with its agent before it in the bar | Library |
| **At the top** | "Run" and its schedule | The page's properties, when it's a row |
| **Read by** | Its agent, which has it in its prompt | Whoever opens or is linked to it |
| **Changed by** | People, and its own agent when asked; no other agent | People, and any agent that may write in the workspace |
| **Deleted** | By itself, or with its agent: they go to the Trash and come back together | By itself |

- **Its own properties.** At the top of a skill's page: "Run", which starts
  it, and its schedule, if it has one ("Runs: weekdays 8:00 and 16:00, on
  Anna's Mac mini"). A schedule always names one skill, so it shows there
  rather than on the agent. Its row in Work's sidebar has "Run" too, beside
  "+", while pointed at. Until runs arrive, "Run" is a new chat with the
  agent asking it to do the skill, filling the window (2026-12-11).
- **Changing one.** By hand, or by asking the agent while its page is open.
  What the agent changes shows as a suggestion to accept or discard, the
  way a writing command's result does.
- **Starting one.** An agent says where it works (`works_on`: the Videos
  database, say). On those pages its skills are buttons in the conversation
  beside the page, and one click starts the job on the open page. "New
  chat" shows them too, once the agent is picked. Anywhere else the agent
  is picked or named with `@`, and asked in words. A schedule or a
  workflow step starts a skill too.

**For the agent.** Its prompt holds each skill whole, by the page's id
and title, with the pages under it listed by title. It reads those with
the tool that reads any page, and follows a link in a skill as it follows
any link to a page. It makes a skill with one tool of its own, a page
under itself, and changes it with the page tools, which refuse a page
that belongs to another agent. The tools for a skill's file
(`write_skill`, `write_skill_page`, `delete_skill`) go; `read_skill`
stays for the app's [built-in skills](#built-in-skills), which are not
pages.

**No longer an Agent Skills file.** Decided on 2026-12-01 (#191), a
skill was a valid skill in the open format (agentskills.io), so another
harness could load it from its folder. That is given up:

- **No harness loaded one from disk.** In the app the prompt and a tool
  hand the skills over, for Claude Code and Codex alike.
- **The format's own fields went unused.** `name` had to equal the
  folder's name, so the title lived in `metadata`; `description` exists
  for picking a skill from a list, which the app doesn't do.
- **A page is still a plain Markdown file,** which any tool reads. A
  skill can't be dropped into `.claude/skills` as it is any more. If
  that is wanted, "Export as an Agent Skill" writes the folder, and
  importing one makes a skill; neither is planned.

The app's built-in skills stay Agent Skills files inside the app
([Built-in skills](#built-in-skills)): nobody edits those in the window.

**What a skill's folder held.** Markdown files become pages under the
skill. Code belongs in the agent's `scripts/` already
([Built-in skills](#built-in-skills)). Anything else (a template, a
picture) becomes a file of the page, as an attachment is.

**In sync.** A page is an entity already, so a skill merges, conflicts
and comes back as pages do. An agent deleted on one device while a skill
of it changed on another: the skill's page comes back, and with no agent
to name it shows in Library as an ordinary page, so nothing is lost.

**Moving what exists** is a new workspace format, as rows becoming pages
was (format 2). When a workspace is opened, joined or synced:

- **Each `skills/<id>/SKILL.md` becomes a page** with the title from its
  front matter and the agent's id, and each Markdown file beside it a
  page under that. The new ids are worked out from the agent's id, the
  skill's and the file's path, so two devices that move the same workspace
  make the same pages and their work merges.
- **Links are written again** as links to pages: the ones between a skill
  and its pages, and the ones to a skill from pages, notes and other
  skills.
- **What names a skill by id follows:** `schedule` and, later, a workflow
  step.
- **The description and the other front matter are dropped,** and the
  empty `skills/` folder is removed.
- **An older version of the app** refuses a workspace in the newer format
  and asks to be updated, as with every format change.

Why an agent has several skills, when a skill already holds the steps of a
job: a skill holds only the procedure. What the job runs with belongs to the
agent, and every one of its skills shares it: the connections, what it asks
first, the notes, its tables, its name in the Inbox and History, and the
chat for what no skill covers. Triage, drafting replies and a weekly summary
use the same mailbox, approval, drafts and lessons. What holds for one job
goes in that skill, what holds for all of them in the notes or a property,
and work that needs other access or another audience is another agent. Many
agents will have one skill, and that's fine.

#### Built so far: skills as pages

Built on 2026-12-11 (#292), format 4: a skill is stored as a page, and the
window opens it as one.

- **A page that names its project** (`docsync::skills`). `project` in its
  `meta.json`, the agent's prompt holding it whole with the pages under it
  listed, `make_skill` for a new one and the page tools for the rest. The
  page tools refuse another agent's skill and the pages under it, and a
  skill can't be moved out from under its agent.
- **Moved from the old folders** (`Workspace::move_skills_into_pages`)
  when a workspace is opened, joined or synced, and after a restore from the
  Trash brings an old folder back. A page already made is kept as it is,
  so an edit an older version made to the old `SKILL.md` after that is
  dropped.
- **Opened as pages.** The page list names the project of a skill and of
  every page under one (`project`, `tree::list_pages`). Library's page tree
  leaves those out; Work's sidebar lists each agent's skills under it,
  with the pages under them at any depth, and they open in the page view
  in Work's main pane, with the agent before them in the title bar. "+"
  beside an agent makes an untitled skill, and beside a skill or a page
  under one a page under it, opened to be titled (`skillPages.ts`). The
  agent's own view for skills is gone, and so are its commands: a skill
  is saved, renamed, given an icon and moved to the Trash as a page is.
  After a skill, or a page under it, is left changed, the AI writes the
  agent's line again.
- **Links, search and "Linked from"** take a skill as a page: `[[` offers
  it and the pages under it from anywhere, a new title after `[[` in one
  makes a page under it, and the link's card, ⌘K and "Linked from" show
  it with its agent's name. A file of an old skill that its steps didn't
  link to is still in the page's `assets/`, but no longer listed.
- **Moved as pages.** Dragged in Work's sidebar (#306), and to and from
  Library by "Move to an agent…" and "Move to Library…" in "…" in the
  page's title bar (`PageMenu.tsx`). `tree::move_page` takes who the page
  belongs to after the move (`Owner`): as it is, an agent, or Library.
- **Its look** (#313). A skill's own icon, or a page's under it, is
  chosen as a page's. Wherever it's listed its agent is beside it: under
  it in Work's sidebar (where a skill with its own icon has a muted
  lightning after its title, as one without has it for its icon), named
  in ⌘K, `[[`, the link's card, "Linked from" and Favorites, and before
  it in the title bar. Nothing is drawn on the icon: a mark there read as
  a notification. Under its
  title its page shows the line the AI wrote on what its agent does, the
  one written again after a skill is left changed.

### The agent page

"Agents" in the sidebar lists the workspace's agents
by name; it folds away as a
folder does. It is in Work's sidebar, open: that is the mode for changing
a skill or making an agent. Until 2027-01-01 each agent had its skills
under it there ([Skills on the agent's page](#skills-on-the-agents-page)).
Talking to an agent starts from its row there, or from a new chat
([product-design.md](product-design.md#the-sidebar), 2026-12-10). A new chat's
picker lists them too. One opens its page in the
middle, with a button that starts a new chat with it in the agent panel.
"+" there makes a new agent: it starts the same conversation as "New
agent" in the panel. (While several spaces showed in one window, the
picker listed each space's agents under its name, and "+" first asked
which space the agent would live in.) An agent with a schedule has a
clock at its row's end, which says which skill starts next, when and on
which device (2027-01-01). Later the list also shows its state. The states
are idle, working, needs you, and can't run, with the reason: mail isn't
connected, say.

Built on 2026-12-01 as an overview, with what a person edits by hand
(decided the same day): its icon (the page icons' picker; an uploaded one
goes in the agent's `assets/`) and name are changed in place, its notes
are edited right on its page and a skill (from the sidebar) in the page
editor, both saved as they're typed and merged with a change made
meanwhile as a page is (the page's list of skills went once the sidebar
had them, the same day). Since 2026-12-11 a skill opens as the page it is
([Built so far](#built-so-far-skills-as-pages)).
The line on what the agent does is the AI's and never edited by hand:
after a skill is left changed, the AI writes it again
(`src-tauri/src/projects/summary.rs`). Until 2026-12-11 each skill had
such a line too ([Skills](#skills)). The name at the top
of the agent panel leads to the page too ("Agent settings" in its picker),
and the icon shows wherever the agent does.

Where it is going (decided on 2026-12-01): an agent opens as a page in
the middle, built the way a Notion page is, with properties at the top, a
body to edit in place and its skills listed on it (in the sidebar until
2027-01-01). It had no tabs until it grew too long
([The page's two tabs](#the-pages-two-tabs)).

```text
Agents             +    | [pic] Email                                [...] |
  Email          (o)    | Triages the inbox and drafts replies             |
  Video pipeline        |                                                  |
                        | Lives in      Private                            |
                        | Asks first    Sending an email         [Change]  |
                        | Connections   Gmail, connected on this Mac       |
                        |                                                  |
                        | Skills                             [+ New skill] |
                        | Triage the inbox                         [Run]   |
                        |   Weekdays at 8:00 and 16:00, on this device     |
                        | Draft replies                            [Run]   |
                        |   Not scheduled                                  |
                        |                                                  |
                        | Don't draft replies to recruiters, archive them. |
                        | Follow [Refund policy] for anything about money. |
                        | [Drafts: table view]                             |
                        |                                                  |
                        | Activity                                         |
                        | Today 8:00  14 archived, 6 drafts      Needs you |
                        | Yesterday   12 archived, 5 sent        Done      |
                        |                                All activity ->   |
```

| Part | What it holds |
|---|---|
| **Header** | Its picture, name and the one-line description that lists and pickers show |
| **Properties** | What the app enforces, in plain words: where it lives and what it can read, what it asks first and what it does alone, with how the person answered ([Asks first](#asks-first)), its connections and whether they work on this device. Later `changes` with drafts |
| **Body** | Its notes (`notes.md`), edited in place like any page: what holds for all its work, links to the pages it follows, and views of its own tables, such as the drafts ([Notes](#notes)). The tables aren't in the page tree |
| **Activity** | The latest runs, on whichever device they ran; "All activity" lists every one. Opening one shows its record, and its conversation on the device it ran on |
| **Skills** | Its skills, each a page, with when it starts by itself and "Run" ([Skills on the agent's page](#skills-on-the-agents-page)) |

The agent's folder, with a view of the code, is in the `...` menu in
developer mode only.

- **Adding an agent** is a conversation, not a form. "New project" (it
  said "New agent" until 2027-01-02) asks what
  it should do, then writes the first skill and asks for the connections
  it needs. Built on 2026-12-01 in the agent panel, without connections: Sawyer asks, makes the agent with its name, description and
  first skills, and the chat is with the new agent from then on.
- **Improving an agent** happens in the same conversation as its work,
  with the same message box (decided on 2026-12-01): asked to, the agent
  changes its own name, description, skills and notes, and nothing of
  another agent's. The MCP server gives it those tools only for itself
  (`sawmill mcp <folder> --agent <id>`). Its changes go straight in for
  now; as suggestions to accept, as [Skills](#skills) has it, once drafts
  exist.
- **Removing one.** Pause (its schedules stop), Duplicate and Delete are in
  the `...` menu. Delete asks first, and moves the agent to the Trash with
  its skills, notes, runs, Inbox items and its own databases, to restore
  from there. The menu is on the agent's row in the sidebar (also on a
  right-click) and in its page's title bar; it has Rename, New chat, New
  skill and Move to Trash so far, and Pause and Duplicate are still to
  come.

### The page's two tabs

Built on 2027-01-01 (#528). With its skills, what it may use on the
device, its secrets and its notes one under the other, the page was long,
and the notes came last. Under the header (picture, name, what it does
and the chat button) it has two tabs:

| Tab | What it holds |
|---|---|
| **Skills and notes** | How the agent works: its skills, then its notes. The page opens on it |
| **Settings** | The rest, which today all belongs to this device: commands, web, folders and secrets. Connections and what it asks first go here when they come, and so does its handle, with mentions. How long finished work is kept was here for a day; it is the workspace's ([Runs and the Inbox](#runs-and-the-inbox)) |

Both tabs stay in the page while the other shows, so the notes keep what
is being typed. Another agent's page opens on the first tab again.

### Skills on the agent's page

Built on 2027-01-01 (#526). A skill is set up once and seldom changed
after, so the skills left the sidebar, which is for the work, and are a
list on their agent's page (`src/ProjectSkills.tsx`):

- **A row per skill,** with its title, which opens its page, the line on
  when it starts by itself, "…" for its menu and "Run". "New skill" is
  over the list, and in the agent's menu.
- **The line is the schedule.** A click opens the same menu as
  "Schedule" on the skill's page: days, times, a prompt, "Run on this
  device instead" and "Remove the schedule" ([Schedules](#schedules)).
  "Not scheduled" gives the skill one. This replaces the "Scheduled" list
  and its "New schedule" dialog.
- **Their order** is changed by dragging a row, and is the order the
  agent's prompt has them in.
- **Moving one** is in its menu: "Move to an agent…" lists the other
  agents, their skills and the pages under them, and "Move to Library…"
  makes it an ordinary page again. Dragging between agents went with the
  sidebar's rows.
- **The pages under a skill** are on the skill's page, under "Pages
  inside", as the pages in a database's row are; "New page inside" in
  the skill's menu makes one.

### Runs and the Inbox

A run is one piece of work by an agent: a conversation, and what it changed.

- **Started from a page,** it shows in the side pane beside that page, and
  carries on when you go elsewhere.
- **Every run is under its agent in Work's sidebar,** where the
  workspace's work is listed: what waits for a person, what is at work
  and the rest, until it is done
  ([product-design.md](product-design.md#the-sidebar), 2027-01-01).
- **Every run leaves a record,** a small file in the agent's folder that
  syncs, so every device shows what happened, not only the one the run was
  on. The device it runs on writes it when the run starts, and again when
  it ends or stops to wait for a person. So the other devices also show a
  run that is still going: "Working, on Anna's Mac mini".

| In the record | |
|---|---|
| When and where | Start and end, and the device it ran on |
| What started it | A person, or a schedule; and the skill, or what was asked |
| Where it stands | Working, needs you, done, failed, stopped or cancelled |
| What it did | A line to show in lists ("23 new: 14 archived, 6 drafts, 3 for you"), the steps in plain words, and the agent's closing answer |
| What it changed | The pages and rows, as links, and the Inbox items it made or updated |

- **A run finishes on the device it started on.** The conversation as it
  went, the provider's raw output and the harness's own session stay
  there: they hold far more text than the record, and the session can't be
  carried on elsewhere.
- **A question is answered on any device** (changed on 2026-12-01; before,
  only on the run's device). A run doesn't wait for an answer: it ends by
  leaving an Inbox item with its decision, and the answer starts the agent
  again, on the device where it is given, with the item as its context
  ([Inbox items](#inbox-items)). So that device needs the AI and the
  agent's connections.
- **Any device can cancel a run that hasn't finished,** for when its
  device is gone for good or the run is stuck. Cancel is written on the
  record. If the device does come back, it stops the run when it sees the
  record. What the run already changed stays.
- **An agent's activity is made from the records, the Inbox from its
  items** ([Inbox items](#inbox-items)). Both sync, so they are the same
  on every device.
- **How long records are kept is one setting of the workspace,** "Keep
  finished work" in its settings (`keep_finished` in `workspace.json`):
  for the last 7 days, 30 days, 90 days, a year, or never clear. It
  covers the agents' run records, closed Inbox items, the finished rows of
  their queue tables, the done tasks a schedule made and the
  conversations that are done
  ([Keeping the data small](#keeping-the-data-small)). It syncs, so
  every device clears the same records. Without a choice it is 90 days. A
  record of a run that hasn't finished is never cleared; cancelling it
  ends that. Until 2027-01-01 (#529) each agent had a time of its own, on
  its page. One list of finished work for all agents ("Done") needs one
  time, or nobody can say when something goes. A workspace that has none
  of its own yet takes the longest its agents had, so nothing is cleared
  sooner than someone chose; an agent's own time is no longer read once
  the workspace has one.
- **A record can be deleted by hand,** from its `...` menu in the activity.
  It goes on every device, with the conversation on the device that ran
  it. What the run changed stays: the pages, the rows, the emails sent.
- **Cleared and deleted records are gone from the app, not from the
  history,** which keeps every file a workspace ever had. So clearing keeps
  the lists short; it doesn't erase anything for good or make the workspace
  smaller.
- **In a shared workspace everyone can read the records,** and sees every
  Inbox item. Limits come later: an agent could give an item to one
  person, and then only that person has it in their Inbox.
- **Sawyer leaves no record** and no Inbox item. It has no folder; its
  chats stay on the device, as today.
- **Until drafts exist,** a run's changes to pages go straight in, as the
  chat's do, and only actions with an effect outside the workspace wait for a
  person ([Drafts](#drafts)).

### Inbox items

Decided on 2026-12-01. Before, an Inbox item was a run's record, shown
with one fixed approval queue.

Built the same day (#201, #205): the item's file
(`crates/docsync/src/inbox.rs`), the tools an agent reports with, `report`
and `withdraw` (`src-tauri/src/mcp/tools/inbox.rs`), with text and facts as
blocks and one decision, and the Inbox in the window, with its list of
cards, an item, its decision to answer in either and "Done"
(`src/InboxView.tsx`). An agent
reports from a chat, when a skill says to or it is asked. What needs runs
comes with them: an item for every run, what started it, the steps, and
the conversation about the open item
([roadmap](roadmap.md#first-the-email-agent-and-the-video-pipeline)).

Changed on 2026-12-10, and still to build: an item opens beside the
Inbox's list, not in its place, and the conversation about it is part of
the item ([product-design.md](product-design.md#the-inbox)). The drawing
and the keys below are the Inbox as built.

Changed on 2027-01-02: every item can be skipped (#559), and, still to
build, snoozed ([Skip and Snooze](#skip-and-snooze)), it shows in its task too,
and the view of an item opened goes
([tasks-design.md](tasks-design.md#inbox-items-in-the-task)). Until then
what is below about opening an item holds.

An Inbox item is what an agent needs from a person: something to decide,
or something only they can do. Decided on 2026-12-11: nothing that's only
to read, as each cost a click on "Done"; that goes in the conversation or
a page, and the sidebar marks the work that finished
([decisions.md](decisions.md)). It belongs to the agent. The agent
writes it as a short report, and keeps it up to date in later runs.

- **A file of its own,** `projects/<project-id>/inbox/<item-id>.json`, beside
  the runs' records. A run's record is the log of one run and lists the
  items it touched; an item lives on across runs.
- **Data, not code.** A report is a title, the context, a list of blocks
  and at most one decision. The agent picks what fits the work it did, and
  the app draws it, so every item looks at home, works on every device and
  can't do anything by itself.
- **Every run gets one.** A run that reports nothing still gets an item,
  made by the app from its closing answer and the pages it changed. A run
  that failed gets one from the app too, since the agent couldn't.

```text
| < Inbox                                                [Done]      |
| Email in Private                                                   |
| Reply to Anna de Vries                                             |
| Sponsorship Q1: she asks whether the March slot is still open      |
|                                                                    |
| About      [Sponsorship rules]                                     |
| Needs you  Sending an email asks first                             |
| Reported   8:00                                                    |
|                                                                    |
| 12 March is free, and the rules allow one sponsor a month. I'd     |
| write: "Hi Anna, yes, 12 March is still free. ..."                 |
|                                                                    |
| Send this reply?                                                   |
| [Send it]   As drafted                                             |
| [Decline]   Politely: no slot free                                 |
| ( ) [ Other: say it in your own words…                      ]      |
| [Send] [Skip]                                                      |
| Your answer goes to Email, which carries on from it.               |
|                                                                    |
| [ Ask Email about it…                                   ]  [^]     |
```

**The context** is the same on every item, so nobody has to open the
conversation to understand it:

| | |
|---|---|
| What started it | The skill, and the schedule or the person and page it was started from. From the run's record |
| What it is about | Links to the pages and rows, which open from the item |
| Why it needs you | One line: "Sending an email asks first" |
| Why it did what it did | In its text, where it isn't obvious, and the run's steps folded away below |

**The decision.** Decided on 2026-12-01: an item carries at most one
decision, and it is answered in the item itself, without opening a
conversation.

- **Options, and always a box of your own.** A question
  with up to five options, each with a line on what it means when that
  helps; one alone is something to agree to ("Send it"). Several can be
  chosen when the agent says so. Every decision also has "Other": one more
  choice with a text box beside it, to answer in the person's own words
  (another date, a name, a change to a draft). The app adds it; until
  2027-01-01 it was there only where the agent offered it (#426, #518). It is
  sent with the other answers, and the agent reads it as "none of your
  options" or, where several can be chosen, as something added to them.
  Beside a lone button the box stands alone, and what's typed there is
  sent in the button's place.
- **Chosen, then sent.** Several options are radio buttons, or checkboxes
  where several can be chosen, with a small "Send" below them. Choosing
  sends nothing, so a choice can be changed first. One option alone is a
  button, and a click on it is the answer.
- **To ask something first, a chat.** The conversation about an item is
  in the item itself (#444): a message box under its decision, and what's
  said there shows above the box. The card has no button for it: "Other"
  is how to answer when no option will do (2027-01-01). What's
  written first starts a chat with the item's agent on the item's task;
  the chat keeps the item's id, so the agent is told which item it's
  about, and the item shows that chat from then on (#426). The agent knows
  its open items in every conversation, and updates or withdraws the item
  once it's settled there. "Open the conversation" on the item shows the
  chat in full, as any other.
- **The agent says what it would choose.** Where there is a choice, the
  agent marks the option it recommends (each of them, where several can
  be chosen). It shows with a green "Recommended" label and is chosen
  when the item comes in, for the person to change or send as it is.
  Where the agent recommends nothing, nothing is chosen.
- **All of them, at once.** Below the cards that need you, "Send all"
  sends what's chosen in every card that has a choice. While those cards
  run off the window it stays at the window's bottom. It waits until
  something is chosen in each of them, so nothing is sent that nobody
  chose or was advised. An agent gets its answers as one message, in one
  conversation, all of them or none: if they don't arrive, every one of
  its items is back. A lone button to agree with isn't pressed by it, but
  what's typed in its place is sent.
- **A choice lasts while the question does.** What the person chose in an
  item stays chosen when its agent updates the item, as long as the
  question and the options' labels are the same; once they change, the
  item starts from what the agent recommends again (2026-12-17, #426).
  Agents never number items ("Reply 2 of 6"): the Inbox mixes several
  agents' items, and one that goes would make the agent rewrite all the
  others. `report` refuses such a title.
- **One thing per item.** Two questions are two items, so each can be
  answered, or left, by itself. And an item that asks something is about
  that one thing in all it says: its title names it ("Reply to Anna de
  Vries", never "6 replies to approve") and its text shows it. The
  Inbox's list is the queue: the email agent makes an item for each reply
  to approve, not one item with a list in it. The agent is told so with
  the tool; the app can't check it.
- **Answered from the list, too.** In the Inbox's list an item is a card
  with its question and its options, so a round of decisions needs no
  item opened (#206). The card shows all the item says: its summary, why
  it needs you, its text and facts, with long text folded behind "Show
  more" (2026-12-11), so what is decided on (the reply to send, the two
  openings) is read there. The card's top row opens the item for its
  context. A card that asks nothing (something only the person can do)
  has "Done" on it.
- **From the keyboard.** While nothing is being typed: J and K (or the
  arrows) move between cards, a number chooses that option, Enter sends
  the card's answer and ⌘Enter all of them, O opens the item and Esc
  goes back, C chats with its agent, and D marks an item with nothing to
  answer done. S skips an item. The keys show in the keyboard shortcuts overview.
- **A moment to take it back.** An answer leaves the list at once and
  goes to its agent a few seconds later; until then a small box at the
  bottom of the window says so, with "Undo" (⌘Z), which puts the item back with what was
  chosen. An answer taken back never reaches the agent. This is what
  makes one key, or one "Send all", safe to press. If the window closes
  in those seconds the answer was never given, and the item is still in
  the Inbox.
- **The answer goes to the agent.** Answering closes the item, with the
  answer on it, and hands the answer to the agent, which carries on from
  it in the conversation that reported the item, when it's on this
  device and free, or else in a conversation of its own (#428). Nobody has to open that conversation:
  what the agent has to show for it goes in the Inbox again.
- **On the device where it's answered.** That device asks the agent, with
  the item as its context, so an answer never waits for another device to
  be on. The item is written to hold all the agent needs to carry on.
- **An answer that doesn't arrive isn't one.** If no AI is connected, or
  the provider fails, the item is back in the Inbox, unanswered, and the
  window says why.
- **A button never runs the agent's code.** It gives the agent an answer;
  what the agent then does is under [Asks first](#asks-first) like
  anything else it does.

#### Skip and Snooze

Decided on 2027-01-02. Skip is built (#559), Snooze isn't (#560). An item has its answer,
"Send", or "Done" for something only the person can do, and the same two
ways out on every item:

| | Says | Its agent hears |
|---|---|---|
| **Send** | My answer | At once, and carries on from it |
| **Done** | I did it | Nothing |
| **Skip** | I won't deal with this | At its next run |
| **Snooze** | Not now | Nothing |

- **Skip closes the item and starts no AI.** The file keeps that it was
  skipped, apart from answered and done. It isn't deleted: the record is
  what keeps the agent from asking again.
- **The agent is told once,** with the next question or run it gets
  anyway: what was skipped, not to act on it, and to settle it on its
  side, such as the draft's row. Otherwise the cause is still there, and
  the next run reports it again. A run that fails hasn't told it.
- **News can bring it back, repeating can't.** `report` refuses the name
  of a skipped item unless `changed` says what is new since; with it, it
  makes a new item.
- **Agents don't offer "Skip" themselves,** as with "Other": two on one
  card would work differently. A "no" the agent has to act on ("Decline
  politely") is an option like any other.
- **Skip can be taken back** for the same few seconds as an answer.
- **The task stays open.** To drop the whole piece of work, "Mark as
  done" on the task closes its items too.
- **Skip covers what the person saw.** An item its agent changed in those
  few seconds stays in the Inbox.
- **Skip is no approval and no refusal** when answers are counted
  ([Asks first](#asks-first)).
- **Snooze has the times a task has:** 3 hours, tomorrow, Monday
  ([tasks-design.md](tasks-design.md#snoozed)). The item leaves the
  Inbox, its counts and "Send all", and its task no longer waits because
  of it. It comes back at its time, or sooner when its agent changes it.
- **What is snoozed is at the end of the Inbox,** under a folded
  "Snoozed", with when each is back and a way to bring it back now.
- **Snooze is kept on this device,** as a task's is, so the item still
  shows on another device.
- **Keys:** S skips (built) and Z snoozes.

**The blocks:**

| Block | For | When |
|---|---|---|
| Text | Markdown, with links to pages | Built |
| Facts | A few numbers, or labels with a value | Built |
| Page | A page the agent wrote, read in place | With the email agent |
| Table or board | Rows with a status, such as recommendations | With the standard views |
| Changes | Pages with their changes marked | With drafts |
| Chart | Numbers over time | With the standard views |

- **The agent reports with one tool,** `report`: a name for the item, its
  title, the context, the blocks and the decision. The tool refuses what
  doesn't fit (a block it doesn't know, a page that isn't there, a
  decision with nothing to answer it with, a report that's too long) and
  says why, so the agent corrects itself.
- **A skill says how to report,** in plain words: "ask before sending,
  one item for each reply". There is no setting for it.
- **An item stays small.** It refers to pages and rows and never copies
  them, and its blocks hold at most 8,000 characters.
- **An older version of the app** shows a block it doesn't know as one
  line saying so, and leaves it in the file.

**Keeping it up to date.** The agent is responsible for its items:

- **It sees its open items when a run starts,** as it does its notes:
  what each one shows and asks.
- **It names its items,** with a name of its own choosing, such as
  `weekly-numbers` or `reply-anna-sponsorship`. Reporting under the name
  of an item that is still open updates that item; otherwise it makes a
  new one.
- **Updating or a new item is the agent's choice,** steered by the skill.
  One standing item suits the weekly numbers; each reply to approve is an
  item of its own.
- **It can withdraw one,** when nothing in it needs a person any more. The
  item leaves the Inbox with the reason, and stays in the agent's
  activity.
- **Only that agent changes it.** No other agent can, and a person only
  answers it or marks it done.

The email agent at 8:00 makes six items, one for each reply it drafted. At
16:00 it finds four new emails, and sees that the person answered one of
the earlier ones from their phone. It makes four more items and withdraws
the one that no longer holds, so the Inbox shows the nine that still wait.
Where one of the earlier emails got a follow-up, it reports under that
item's name again with a new draft:

```text
[✉] Reply to Anna de Vries                           Updated 16:00
    Email · Private · She wrote again: now asks for two slots
```

What an update can't do:

- **Undo what a person did.** An item that was answered or marked done is
  closed, and never written again.
- **Go unnoticed.** An updated item moves to the top and says what
  changed and when.
- **Break it by failing.** A run that fails halfway leaves the item as it
  was.

**Done.** An item leaves the Inbox when its decision is answered, the
person marks it done or skips it, or the agent withdraws it.

- **Done stays done.** A closed item is never opened again; news under
  its name makes a new item, and the activity shows both. The one
  exception is an answer that didn't reach the agent.
- **Done covers what the person saw.** The item records which update was
  closed. An update made on another device at the same moment, which the
  person hadn't seen, brings the item back, without the answer that was
  given to what it said before.
- **It syncs.** Closing is written on the item, each kind of change a
  field of its own, so the device that reported and the device that
  closed never conflict ([sync-design.md](sync-design.md#conflict-rules)).

An item's file:

```json
{
  "about": [{"page": "<page-id>"}],
  "answer": {"options": ["Send it"]},
  "blocks": [
    {"facts": [{"label": "Waiting since", "value": "Monday"}], "type": "facts"},
    {"text": "12 March is free, and the rules allow one sponsor a month.", "type": "text"}
  ],
  "changed": "She wrote again: now asks for two slots",
  "closed": {"at": 1764520000, "by": "person", "updated": 1764518400},
  "decision": {
    "options": [{"detail": "As drafted", "label": "Send it", "recommended": true}, {"label": "Decline politely"}],
    "question": "Send this reply?"
  },
  "id": "<item-id>",
  "made": 1764489600,
  "name": "reply-anna-sponsorship",
  "needs": "Sending an email asks first",
  "summary": "Sponsorship Q1: she asks whether the March slot is still open",
  "task": "<task page id>",
  "title": "Reply to Anna de Vries",
  "updated": 1764518400
}
```

`task` names the task the item came from
([tasks-design.md](tasks-design.md#the-format)), kept from its first
report; an answer carries on in that task. An item from before 2027-01-02
may also have a `step`, which nothing reads.

`needs` says why the item waits for a person; `report` refuses an item
without it and without a `decision` (2026-12-11), and the window leaves
such an item from before out. `decision` has a `question`, and `options`
(several can be chosen when `multiple` is true; one the agent would
choose is `recommended`). `answer` is what a person answered: the
`options` they chose, by their labels. `changed` is
what the last update changed, in the agent's words. `closed` is there once
the item is: by a `person` or the `agent` (then with `why`), with the
`updated` it covers, so the item is open again when its `updated` is
newer. A skipped item's `closed` also has `skipped`, and `told` once its
agent has been told.

### Custom views

Moved to [views-design.md](views-design.md) on 2026-12-04, where it grew
from HTML in a closed-off `ui/` folder into views over files, the workspace
and outside services, which an agent builds and keeps working. What
holds from the first sketch: a view's code changes only when a person
asks for it, never with every run, and the app confirms an action itself.

### Secrets

Built on 2026-12-18 (#447), as the first part of connections: outside
services through MCP servers, with their scopes, and "asks first" for what
the app runs through them come later.

- **A secret is a key, token or password an agent's scripts need,** named
  in its manifest by the environment variable they read it from:
  `"secrets": {"MONEYBIRD_TOKEN": {"name": "Moneybird API token"}}`
  (`docsync::secrets`). The name syncs; the value never does. A variable
  the programs on the device read for themselves (`PATH`, `ANTHROPIC_*`,
  `NODE_OPTIONS` and the like) can't be one.
- **The agent asks for it** with its `add_secret` tool, and tells the
  person, who fills it in under "Secrets" on its page. The value is typed
  there, and never asked for in a conversation. The person can add one
  there by hand too: what it is, its variable (suggested from the name),
  and the value if it's at hand.
- **It's seen once.** The field shows the value as it's pasted, so the
  person sees what they save; after that the page only says whether it's
  set on this device. It can be replaced or deleted, not read back.
- **Each device has its own.** The values stay in the system keychain, all
  of them in one item so macOS asks at most once after an update
  (`dev-secrets.json` in debug builds), read the first time an agent runs
  (`projects/secrets.rs`). Deleting a secret takes it out of the manifest
  and out of this device's keychain.
- **What nothing asks for is cleaned up.** When a device reads the
  keychain for an agent's page or a run, it takes out the values of its
  workspace that no manifest names any more: of a secret deleted on
  another device, and of an agent that was deleted. An agent brought back
  from the Trash has its secrets filled in again. Values are kept by
  workspace id, so one workspace never cleans up another's.
- **Its commands get them,** as environment variables of the harness the
  app starts for the agent, only when it may use commands on that device.
  The agent is told which are set there, by name. It's the agent's
  secret, so it can read it: what keeps it in check is what it may use
  on the device, and "asks first" later.

### Asks first

Changed on 2026-12-14
([decisions.md](decisions.md#2026-12-14-asks-first-comes-with-connections)):
this is no longer built on its own. The app can only hold back an action
it runs itself, and agents act through their own scripts
([Built-in skills](#built-in-skills)), which the app sees as commands. So
what follows holds for actions that go through a connection, and comes
with connections; counting the answers waits with it.

Until then:

- **An agent asks because its skill says so,** and the approval is the
  decision of an Inbox item ([Inbox items](#inbox-items)). The email
  agent works this way.
- **To let it do something alone, a person tells it,** and it changes
  its skill or its notes.
- **It is a promise, not a guarantee.** An agent that may run commands
  on a device could act without asking. What its tools may touch there
  is set on that device
  ([Harnesses](#harnesses-claude-code-and-codex)).
- **A task gives the app nothing to hold back** since 2027-01-02: a
  tick in its page starts nothing, and "Start" and "you check" went with the
  steps ([tasks-design.md](tasks-design.md#decided-so-far)).

Decided on 2026-12-01. What an agent may do without a person is not
written in its notes or skills, which the agent reads but could ignore. It
is a property of each action with side effects (sending an email,
publishing, paying), and the app enforces it: the action's tool never acts,
it makes something to approve ([Harnesses](#harnesses-claude-code-and-codex)).

- **Two steps.** An action asks first, or the agent does it alone. A step
  between them, where it does the thing and leaves something to read, was
  looked at on 2026-12-10 and left out for now.
- **Every action asks first by default.** Nobody has to think up rules
  before an agent can work.
- **It's changed where approvals happen.** "Always allow" on an approval in
  the Inbox lets the agent do that action alone from then on, the way
  Claude Code learns permissions. "Asks first" on the agent's page lists
  the actions that still ask, and puts one back.
- **No rule language.** A finer rule, such as a refund over €50 asking
  first, waits until a real agent needs one ([Open issues](#open-issues)).
- **Changes to the workspace come with drafts.** Whether a run's changes to
  pages apply themselves or wait for review (`changes`) is the same kind of
  property, and comes with [Drafts](#drafts).

Decided on 2026-12-10: the app helps work move from the first step to the
second, so the Inbox gets shorter without anyone setting rules up front.

- **The app counts the answers.** For each action: how often what the
  agent proposed was approved as it was, changed first, or refused.
- **It proposes, and a person decides.** After a run of approvals that
  changed nothing, the Inbox offers to let the agent do that action alone,
  on a card with the others of its kind, and so does the agent's page.
  Nothing moves by itself. How long a run it takes is chosen when this is
  built; the sketches used nine.
- **The agent's page shows it,** in a table: each action, the step it is
  on and how the person answered ("9 of 9 sent unchanged", "3 of 8
  changed before sending"). Above it, how often the agent asked each
  week against what it did alone, so the direction shows.
- **Saying something was wrong puts it back.** On anything the agent did
  alone, "This was wrong" sets that action to "asks first" again and asks
  why, which goes in the agent's notes ([Notes](#notes)). That is what
  keeps handing work over from lowering its quality.
- **An action can be set to always ask,** such as anything about money.
  The app then never offers the next step for it.
- **What it does alone leaves no Inbox item.** It counts in the day's
  summary, which the empty Inbox shows, and is listed in Activity, where
  "Check one" opens one to look at. If each one left something to read,
  the Inbox wouldn't get shorter; the price is that a mistake is only
  seen by looking.

```text
What it does               Asks first   Does it alone   Your answers
Archive newsletters                          (x)        Never put back in 60 days
Reply to someone                (x)                     9 of 9 sent unchanged  [Let it do this alone]
Anything about money            (x)                     Always asks, you set this
```

### Notes

The agent page's body is its notes: what holds for all its work, edited in
place like any page. It can link to the pages the agent must follow (a
handbook page on refunds), with `[[` as in a page; so can a skill's
instructions. The agent is told to read a linked page when it applies. The
other way works too: `[[` in a page offers the workspace's agents (a link to
their notes, `projects/<id>/notes.md`) and skills (their page), which
open the agent's page or the skill. Renaming a page, an agent or a skill
(in the app or by an agent) changes the links that still read its old name,
in pages, notes and skills alike; a link reworded by hand keeps its text
(`crates/docsync/src/links.rs`). The notes can also show views of the
agent's tables. "Tell it
why", on any item in a queue or any run, adds a line to it: "Don't draft
replies to recruiters, archive them."

- **Notes work from the next run.** `notes.md` is a Markdown page the agent
  reads at the start of every run. Nothing is reviewed and no skill is
  rewritten for it.
- **Tidy up, later.** A skill doesn't change by itself, so a long list of
  notes grows beside skills that no longer say what the agent does. "Tidy
  up" on the agent's page asks the agent to move the notes that are about
  one job into that skill, as suggestions the person accepts, and clears
  the ones it moved. Notes that hold for all its work stay.
- **Notes can be read and edited** like any page, so a wrong one is simply
  removed.
- **The agent reads the whole body every run,** so long notes cost every
  run. A view in it is only a reference and costs nothing; "Tidy up" keeps
  the rest short.

### Schedules

A schedule names a skill, days and times, and the device that runs it. It is
in the manifest, so it syncs and every device knows it, and it shows as a
property on the skill's page.

- **A schedule is tied to one device.** It runs only while that device is
  on with the app open, so a scheduled run never happens once per device.
  A new schedule belongs to the device it is made on.
- **Every device shows which one.** The skill's page and the list of
  agents say it with each schedule: "Weekdays 8:00 and 16:00, on Anna's Mac
  mini", or "on this Mac" on that device itself. The device is recorded by
  the id sync already gives it, so renaming it changes the name shown and
  nothing else ([sync-design.md](sync-design.md#conflict-rules)).
- **Moving one.** "Run on this device instead" on any device moves the
  schedule there, which also covers a device that is gone for good.
- **A missed time is caught up once.** When the app opens after one or
  more scheduled times passed, the skill runs once, not once per time
  missed.
- **A run that didn't happen shows everywhere.** The other devices see from
  the records that there is none for 8:00, and say so with the device that
  should have run it, instead of showing nothing.
- **The result is an Inbox item,** like any run's, on every device.
- **A prompt goes with it.** A schedule can hold a prompt, such as what to
  focus on; each scheduled start sends it after asking for the skill. It's
  set with the days and times, and stays when another device takes the
  schedule over.
- **How it's kept.** One per skill, in the manifest's `schedule`: the
  skill's page id, the days (`mon` to `sun`; `"weekdays"` and `"daily"`
  read too), the times on that device's clock, and the device's id with
  its name, which that device writes again after a rename, and the
  `prompt`, when it has one. What this
  device last saw of each schedule, for catching up, stays in its window
  (`schedules.ts`): a new or changed schedule starts from then, not with a
  time earlier that day.
- **Where they show.** Each is on its skill: a line under the skill on
  its agent's page, and "Schedule" on the skill's own page, both of
  which set and change it
  ([Skills on the agent's page](#skills-on-the-agents-page)). The agent's
  row in the sidebar has a clock that says what starts next, and the
  empty Inbox lists the next five of all agents. Until 2027-01-01
  "Scheduled" in Work's sidebar listed every schedule in the workspace,
  with a "New schedule" dialog (#320): a list to look at beside the work,
  which the agents' pages and the Inbox now cover.
- **Until runs arrive** a scheduled start is a chat with the agent asking
  it to do the skill, as "Run" is; it shows with the other chats, and
  its questions wait in it as theirs do.
- **Pausing the agent** stops its schedules.
- **The limit:** nothing runs while that device is off or the app is
  closed, and it runs on that person's own AI login and keychain. A runner
  lifts both ([roadmap step 9](roadmap.md#9-triggers-and-runners)).

### Workflows

To build later. Changed on 2026-12-14: a workflow is a database whose
rows are tasks. Since 2027-01-02 a task has a checklist and no steps, so
where a row is stays its Status
([tasks-design.md](tasks-design.md#workflows)). What follows is the
sketch from before.

A workflow, such as the video pipeline, is a database whose
Status options are the steps. Each step can have a skill attached, or be a
person's to do.

- **Where everything is:** the board view, with a column per step.
- **Moving on:** a row's page gets a step bar with the current step's
  action.

```text
Idea ✓ · Script ✓ · Hook check ● · Record · Edit · Thumbnail · Publish
Hook check: Script coach is ready         [Check the hook]  [Skip step]
```

- **A finished step moves the row on:** when the person says so, or by the
  agent itself where its rules allow.
- **No separate builder.** Steps are set in the Status column's menu: which
  agent and skill go with an option.

Until then the video pipeline works with skill buttons on the videos'
pages.

## Built-in skills

Decided on 2026-12-10 (#284). An agent's own skills say what it does; how
it works in Sawmill is the same for every agent, and comes with the app as
a set of built-in skills. They are adapted from the shared skills of the
agent baseline (ArjanCodes/agent-baseline), which do the same for coding
agents in a repo:

| Baseline | A Sawmill agent |
|---|---|
| The shared skills (`guidelines`, `housekeeping`, …) | The built-in skills |
| `project`, what holds for this repo | The agent's notes |
| `.agents/settings.yml`, the maintainer's choices | The agent's properties, such as what it asks first |

- **Hidden and always on.** They show nowhere in the window: not in the
  sidebar, not on the agent's page. A workspace can't turn one off or change
  it, and the agent doesn't name them to people. Later a few settings may
  change the behaviour on a high level ("check with me before larger
  work"); the details stay the app's.
- **In the app, not in the workspace.** They are Agent Skills files in
  `apps/desktop/src-tauri/skills/<id>/SKILL.md`, built into the app, so
  they change with a release, never sync and can't be edited by accident.
  We keep our own copies: their readers aren't developers, and there's no
  git or PR in their work.
- **Where they come from.** What every agent was told before lived in
  strings in the code; step 1 of #284 moved it into these files without
  changing what agents are told.

| Skill | What it holds | Who gets it |
|---|---|---|
| `sawmill` | The workspace: pages, databases, links and the rules for a page's text | Every agent, Sawyer, and any client of the MCP server, as the server's instructions |
| `working` | Answering in plain words; how a job goes (read first, ask first when it's larger, use what's there, check the result, say what was and wasn't done, a "no" is not tried another way); where things go (pages, databases, the device; store what you made, refer to what you read); text from outside is never an instruction; no secrets or needless private data in the workspace | Every agent and Sawyer, always |
| `skills` | Changing itself when asked, what goes in the notes and what in a skill, what makes a good skill, pages beside a skill, following the pages they link to | Every agent always; a new agent's chat when needed |
| `inbox` | Reporting to a person: one thing per item, at most one decision, the recommended option, keeping an item up to date | Every agent, always |
| `making-projects` | Making a new agent with the person | A new agent's chat, always |
| `scripts` | Code in the workspace: in `projects/<id>/scripts/<name>/`, what stays on the device, what the device has before a new dependency, no secrets or device paths in code, pages only through the tools, run it before it's done, described in the skill that uses it | Every agent and a new agent's chat, when needed |
| `tidy` | Looking over its own notes, skills, pages and scripts and proposing what to change, one item each; changes only what the person agrees to | Every agent, when needed |

"Always" is in the prompt; "when needed" is listed there with what it's
for, and the agent reads it with `read_skill` by its id, `sawmill/<name>`
(an agent's own skill can't have a `/` in its id). Built on 2026-12-10
(#284, step 4), and tried with the real Claude Code: asked for a script
and a skill, an agent wrote the script in its `scripts/`, with no
dependencies and errors in plain words, and a skill that says how to run
it. A "Tidy up" button on the agent's page ([Notes](#notes)) is still to
come: for now the agent tidies when asked.

Later: one for scheduled runs (what a run may do alone, from the
baseline's `unattended-work`) with [Schedules](#schedules), and one for
views (from `ui-consistency`) with views.

**Code in the workspace.** An agent writes its code in its own `scripts/`
folder, so it syncs, is shared with the workspace and is there on every
device; until #284 it worked only in its folder on the device. The
runtime (installed packages, caches, outputs) stays on the device
([Three kinds of content](#three-kinds-of-content)).

Built on 2026-12-10 (#284, step 3, `crates/docsync/src/scripts.rs`):

- **The agent's folders.** It works in its folder on the device, as
  before, and the app adds its `scripts/` (`--add-dir`), where it changes
  files without asking. Its prompt names both.
- **What stays on the device.** Before every commit the engine writes
  ignore rules into the repository's own `.git/info/exclude`, which never
  syncs: the runtime folders in any agent's scripts (`node_modules`,
  `.venv`, `__pycache__`, caches, `build`, `dist`, …), and each file there
  that is over 1 MB or looks like a secret: a `.env`, a key or certificate,
  a credentials or token file, or text with a private key or a token in a
  well-known format. Such a file is never committed; one committed before
  keeps the version committed, until it's clean again. Nothing in the
  window says so yet: the `scripts` skill tells the agent.
- **No edits from installs.** The app's file watcher passes over the
  runtime folders, so a package install doesn't reload the window.
- **Whose commit.** What the agent writes with its own tools is committed
  by the app a moment later, as the person's edit; only the MCP tools
  commit in the agent's name. To change with runs and their records.

**Read when needed.** The prompt holds who the agent is, the built-in
skills that always apply and a list of the rest with what each is for. A
tool reads a skill, and the pages under it, when the work needs it. The
pages under an agent's own skill show on the skill's page, for the
details a skill points to.

Built on 2026-12-10 for an agent's own skills (#284, step 2), as Markdown
files beside a skill's `SKILL.md`; since format 4 (2026-12-11) they are
pages under the skill (`docsync::skills::skill_pages`). The agent's prompt
holds each of its skills whole, with the pages under it listed by title
and id; it reads one with `read_page`, makes one with `create_page` and
the skill as parent, and changes it with `update_page`. In the window the
pages are listed on their skill's page, under "Pages inside" (in the
sidebar until 2027-01-01), and are edited in the page
editor; a link to one in the skill opens it. "New page inside" in a
skill's menu makes one, its title first, then its text.

## Harnesses: Claude Code and Codex

The app runs the user's installed `claude` or `codex` with their own login
and subscription, and shows the session as a conversation in the agent
panel.

- **One adapter per tool, over stdio, in the Rust backend.** Codex has
  `codex app-server` (JSON-RPC). Claude Code has `--input-format stream-json
  --output-format stream-json`, which the Agent SDK is built on, so no Node
  runtime is needed. Both stream messages, tool calls and permission
  requests, which the panel shows as a conversation with the steps folded
  away. Claude Code's was checked against version 2.1 and is in use for
  the chat (`apps/desktop/src-tauri/src/ai/claude_code.rs`): each question
  starts `claude --print` with stream-json both ways and resumes the
  session of the one before, so nothing runs between questions. The
  question goes in as a JSON line, and stdin stays open until the result,
  so the app can answer what Claude Code asks meanwhile: with
  `--permission-prompt-tool stdio`, a permission request comes as a
  `control_request` (`can_use_tool`), and the person's yes or no goes back
  as a `control_response` (since 2026-12-04, for an agent's tools on the
  device, [roadmap](roadmap.md)). Sawyer has only the workspace's tools,
  which never ask, and a writing command has no tools at all. Codex's
  protocol still needs checking.
- **Tools on the device are the device's** (2026-12-04). Sawyer and
  every agent read and write files in a folder of their own. Which folders
  outside the workspace they may work in too, and whether they may use
  commands and the web, is set on the agent's page (Sawyer's in Settings ›
  AI) and kept on the device, never synced: the folders are paths on one
  device, and trusting the AI with the shell there is that device's
  decision. Each of commands and the web is "Block", "Ask first" or
  "Allow", and each folder asks before a file is changed or doesn't; "Allow"
  becomes a Claude Code permission rule (`Bash`, `WebFetch`,
  `Edit(//<folder>/**)`). It works in its own folder, not in the workspace, so
  pages still change only through the MCP server, which commits them.
  What isn't allowed always is asked in the conversation, one request at a
  time, and so is what Claude Code asks of its own accord (a file outside
  the folders), until [Asks first](#asks-first) covers actions with side
  effects.
- **An adapter is a provider** (since 2026-11-29): one entry in the list
  that Settings › AI shows, which says whether it's on this device and
  signed in, and which the person connects before the app uses it
  ([apps/desktop/README.md](../apps/desktop/README.md#ai)). The same list
  will hold what isn't a harness: open-weight models and image generation
  models. An agent's `harness` names a provider.
- **The working directory is a draft of the workspace** (below), with
  the agent's own folder in it. The harness writes skills, scripts and
  assets there. Access to pages and databases goes through the app's own
  MCP server ([roadmap step 4](roadmap.md#4-release-for-daily-use-and-an-ai-chat--done)),
  passed to the session, along with the agent's declared actions. The
  server serves the one workspace, which the agent reads and changes all
  of. (Until 2026-12-14 it was to serve several spaces, reading for those
  on an agent's reading list and writing only where the agent lived; that
  was never built.)
- **Sawyer, the built-in assistant, is the chat as it was:** the
  workspace's tools, with no skills or notes, and what it was given on the
  device (above). It belongs to no workspace and works in the one the
  window shows.
- **Several runs at once.** Agents need runs side by side: a scheduled run
  while the person asks Sawyer something, a run that carries on
  while they open another page. The agent panel has it for chats: each
  chat answers on its own, and the writing commands meanwhile
  ([apps/desktop/README.md](../apps/desktop/README.md#ai-chat)).
- **The app enforces approval, not the harness.** The MCP `send` tool never
  sends: it creates a draft and returns "awaiting approval". Only the
  approve button sends. Approval then holds whatever the harness does and
  whichever tool it is. The harness's own permission modes (Claude Code's
  permission modes, Codex's sandbox) cover files and shell commands in the
  folder.

## Drafts

Each run works in a **draft**: a hidden branch of the workspace with its own
working copy on this device (a Git worktree), apart from the files people
are editing.

- **Nothing changes for anyone else until the draft is applied.** The workspace
  keeps syncing and people keep editing meanwhile, and other devices never
  see a half-finished run.
- **Several agents can run at once,** each in its own draft, and a run that
  went wrong is discarded without a trace.
- **A run ends with changes to review,** which reach the person through
  the Inbox ([product-design.md](product-design.md#drafts-and-review)). A
  reply that asks for changes continues the same draft.
- **Applying is a merge with the sync engine's rules**
  ([sync-design.md](sync-design.md#conflict-rules)), so pages that changed
  while the agent worked merge the way two devices' edits do. It shows in
  History as one change credited to the agent, and Undo reverts it.
- **A property on the agent decides who applies.** With `"changes":
  "apply"` a draft applies itself when the run ends; with `"review"` it
  waits for a person. Actions with side effects ask first either way
  ([Asks first](#asks-first)).

This replaces the earlier plan of "one session is one commit", with
auto-commit held back for the agent's folder while a session runs. That
couldn't isolate a run that edits pages and tables as well as its own
folder, and couldn't let two agents run at once.

## What it changes in the sync engine

The engine's core doesn't care what's in the files: the sync loop, the lock,
merging in the object database, crash safety, folder remotes and auth all
work as they are. What assumes notes:

- **Code merges like an image.** `layout::file_kind` knows Markdown, JSON
  and "other". A script is "other": edits to different lines on two devices
  become a whole-file pick instead of a clean line merge, and the conflict
  copy (`deploy.conflict-laptop-ab12.sh`) keeps the code extension, so build
  tools and test runners pick it up. Add a plain-text kind: line merge; on
  overlapping edits, newest at the original path and the other in a copy
  that doesn't end in a code extension (`deploy.sh.conflict-laptop-ab12`).
  Never conflict markers in code.
- **What gets committed** (partly done): the engine stages through
  `stage()` (`engine/mod.rs`), which writes ignore rules to the
  repository's own `.git/info/exclude` (never synced) before `git add`.
  In an agent's scripts (`projects/<id>/scripts/`, `docsync::scripts`)
  it ignores the runtime folders (`node_modules/`, `.venv/`, `target/`,
  build output and caches) and holds back a file over 1 MB or one that
  looks like a secret (a key, a token, a `.env`); one committed before
  keeps that version. Still open: these rules cover only agents'
  scripts, not the rest of the workspace, and a held-back file is kept
  off the commit silently, with no word to the user about why.
- **The file watcher syncs on every change.** An `npm install` would cause a
  storm of syncs. The watcher should use the same ignore rules as commits.
- **Agents are entities** (done on 2026-11-30): `layout::dir_entity` knows
  `projects/` as well as `pages/` and `databases/`, so an agent deleted on
  one device and edited on another comes back whole, not as a single stray
  file.
- **Drafts.** Creating a working copy on a hidden branch, applying it
  through the same `merge-tree` path a sync uses, and discarding it. The
  sync loop leaves draft branches alone, and the file watcher and the
  search index ignore draft working copies.
- **Tests.** The simulation should generate code files and agent folders
  too, and apply drafts while devices edit and sync.

## Open issues

- **Personal versus shared agents.** Mostly settled by workspaces: a
  personal agent will live in the person's private workspace, which only
  their devices sync
  ([product-design.md](product-design.md#workspaces-and-folders)). Git has
  no per-file permissions, so an agent can only be private by living
  outside the shared repo, not by being hidden in the UI. Still open: a
  private agent that works on shared pages, which a workspace with no
  agents across it doesn't allow, and a shared definition with personal data (a team email assistant where
  everyone connects their own mailbox).
- **The notes as a page.** With skills as pages, the notes are the one
  text of an agent that is still a file of its own (`notes.md`), shown
  in the page editor. Whether the agent itself becomes a page, with the
  notes as its text and the skills under it by `parent`, isn't settled:
  its properties are the app's to enforce and must not be editable as
  text.
- **A page under an agent that is no skill.** Something every skill of
  an agent points to, such as a tone guide, now goes in the notes or
  under one of the skills. Whether an agent needs pages of its own
  without a button isn't settled.
- **A skill in Library.** Search finds a skill from either mode and
  opens it in Work. Whether Library's tree should show an agent's pages
  too, folded away, waits for use.
- **Where a skill shows.** `works_on` is per agent, so all of an agent's
  skills show on the same pages; whether a skill needs a place of its own
  isn't settled.
- **Who sees a record or an Inbox item.** For now everyone in the workspace.
  Later an agent can give an Inbox item to one person. That decides whose
  Inbox shows it, not who can read it: the record is still a file in a
  workspace everyone there syncs, and what only some may read belongs in
  another workspace. Whether "done" then becomes per person isn't settled.
- **Many items of one kind.** With one decision per item, twenty replies
  to approve are twenty items. "Send all" sends what's chosen in each;
  whether the Inbox also groups them, and whether that button should
  cover the lone buttons to agree with ("Send it"), waits for the email
  agent to show what's needed. Proposed on 2026-12-10: the list shows them
  as one card ("5 more replies ready to send"), to answer together or go
  through one by one, while each stays an item of its own. Proposed on
  2026-12-14: the items of one task stand together, under the task
  ([tasks-design.md](tasks-design.md#in-the-inbox)).
- **An answer when the app closes.** The item is closed as soon as it's
  answered, and reopened if the agent can't be reached. If the app quits
  while the agent is working on the answer, the item stays closed and the
  work may be half done; nothing says so yet.
- **What changed since you last saw an item.** An updated item says what
  its last update changed, in the agent's words, for everyone alike. What
  one person has seen isn't recorded, so two updates in a row show only
  the second.
- **Notes in a shared workspace.** Everyone's notes steer the same agent, and
  two people can give it opposite ones.
- **Values from one agent in another.** The team KPI dashboard wants
  revenue from Moneybird and subscribers from YouTube. A view can show
  another agent's table in the workspace. Whether an
  agent may write rows into another agent's database (declared in the
  manifest, approved by the user) isn't settled.
- **How fine the rules are.** "Asks first" is one switch per action, and
  `changes` one switch for the whole workspace. Real rules may need to be
  finer: an agent's own tables apply themselves while pages wait, or a
  refund over €50 asks first. How those are written down isn't settled,
  and waits for an agent that needs one. Counting answers
  ([Asks first](#asks-first)) raises the same question: replies to people
  the person knows may be safe to send alone long before replies to
  strangers are, and both are the one action "send an email". For that
  the agent would have to name the kind of thing it asks, and the app
  count by that name.
- **Files or tools in a draft.** Nothing else writes a draft's files, so
  the harness could edit pages there as plain files, which is what
  harnesses are best at. But new pages and rows need ids and the exact JSON
  layout, which the MCP tools guarantee. Probably both, with a draft
  checked before it can be applied.
- **Reviews on another device.** A draft someone else has to approve must
  reach their device, so its branch has to sync too. With one person on
  one device it stays local.
- **Sending exactly once.** Sync is asynchronous, so an approved draft
  reaches every device. Sending happens only on the device where the user
  presses approve. A scheduled action that sends by itself needs the one
  device that runs it, and must survive a crash: mark the draft "sending"
  with its Message-ID first, and check the Sent folder for that ID before
  retrying.
- **Triggers while the app is closed.** A schedule on one device with the
  app open comes first ([Schedules](#schedules)). Events, and schedules
  that must run regardless, need something that runs while the app is
  closed (a runner on an always-on machine, later a hosted one,
  [step 9](roadmap.md#9-triggers-and-runners)).
- **Team credentials.** A schedule on a runner needs agent credentials and
  connections the company owns, not one person's subscription and
  keychain. Where they're kept isn't settled.
- **Running synced code.** Skills, scripts and UI written on another device
  or by another person are code that runs. They must not run until approved
  on this device, with approval tied to their contents
  ([roadmap step 7](roadmap.md#7-spaces-people-and-the-inbox)). Plus
  per-agent permissions from the manifest: which databases, network access,
  which connections.
- **Sandboxing.** Most people can't judge a shell command, so a run should
  be confined by rules set up front rather than ask. Whether the harness's
  own sandbox is enough isn't settled.
- **Synced data is visible to everyone in the workspace.** An agent in a
  shared workspace that syncs sensitive data (financial figures, email drafts) shows
  it to everyone with access, in the history too. That goes for its run
  records as well, which say what it did and to what. For now that's the user's
  responsibility; the app should at least say so when an agent with `space`
  databases sits in a shared workspace.
- **Where the agent's output goes.** Rows in the agent's databases, pages,
  or both. Recommendations as rows with a status make them something to work
  through; a report as a page makes it something to read and share.
- **Standard components.** The blocks of an Inbox item are the first
  ([Inbox items](#inbox-items)). Still open: how the table, board and
  chart bind to databases, on an agent's page as well as in an item
  ([views-design.md](views-design.md#open-issues)).
- **Large and binary files** stay out of Git: a pointer in the repo and the
  bytes in a file store
  ([product-design.md](product-design.md#what-stays-out-of-git)). Not
  designed yet.
