# Architecture

How Sawmill is designed and built, as the code stands at commit `2004b25e`
(2026-12-21). The architecture skill (`.agents/skills/architecture/`) keeps
it up to date. Details live in the design docs this page links to; this one
is the map.

## In one paragraph

Sawmill is a desktop app (Tauri 2: a Rust process and a web view with
React) for a team's pages, databases and AI agents. Everything a team makes
is plain files (Markdown and canonical JSON) in a git repository, one
repository per **workspace**, with folders in it. The app owns sync: it commits a couple of seconds
after an edit, syncs every 45 s with GitHub, any git URL or a folder in a
cloud drive, and resolves every conflict itself, so people never see git.
The app ships no AI of its own: it runs the person's own Claude Code, which
reaches the workspace only through the app's own program started as an MCP
server, and that server commits each change in the agent's name.

## Concepts

A **workspace** is one git repository, divided into **folders**; until
2026-12-14 the product called it a **space** (old chats may still show an
`update_space` step). A **person** is who edits, a **device** is
an install of the app, and **Sawyer** is the built-in assistant (a chat
with no agent).

```mermaid
classDiagram
    class Workspace {
        workspace.json
        id, name, format, kept_in
    }
    class Page {
        pages/id/meta.json
        pages/id/page.md
        assets/
    }
    class Folder {
        folders/id/folder.json
        name, icon, position
    }
    class Database {
        databases/id/schema.json
        columns
    }
    class Row {
        a Page with meta.row
        properties = cells
        pages under it
    }
    class DatabasePage {
        a Page with meta.database
        views: table, board
    }
    class Project {
        projects/id/project.json
        secrets named, keep_finished
        notes.md
    }
    class Skill {
        a Page with meta.project
        pages under it
    }
    class InboxItem {
        projects/id/inbox/item.json
        blocks, decision, answer
    }
    class Task {
        a Page with meta.task
        project, done
        its to-do items are its checklist
    }
    class RunRecord {
        projects/id/runs/run.json
        not written yet
    }
    class Person {
        people/id/profile.json
        people/id/picture.jpg
        people/id/favorites.json
        Person-Id commit trailer
    }
    class Chat {
        .docsync/chats/ (device only)
    }
    Workspace "1" *-- "*" Page
    Workspace "1" *-- "1..*" Folder
    Folder "1" o-- "*" Page : top-level pages (meta.folder)
    Workspace "1" *-- "*" Database
    Workspace "1" *-- "*" Project
    Workspace "1" *-- "*" Person
    Page "0..1" --> "*" Page : parent
    Row --|> Page
    DatabasePage --|> Page
    Database "1" *-- "*" Row : row.database
    DatabasePage "*" --> "1" Database : shows
    Skill --|> Page
    Project "1" *-- "*" Skill : owns (meta.project)
    Project "1" *-- "*" InboxItem
    Project "1" *-- "*" RunRecord
    Project "0..1" --> "*" Database : owns (schema.project)
    Chat "*" --> "0..1" Project : with its agent
    Task --|> Page
    Chat "*" --> "0..1" Task : works on
    InboxItem "*" --> "0..1" Task : came from
```

| Concept | Where | Code |
|---|---|---|
| Workspace | a git repository, `workspace.json` | `docsync::Workspace`, `SyncEngine`; `session::Session` in the app |
| Page | `pages/<id>/meta.json` + `page.md` + `assets/` | `docsync::workspace`, `tree.rs` |
| Folder | `folders/<id>/folder.json`; a top-level page's `meta.json` names it in `folder` | `docsync::folders`, `tree.rs`, `folders.rs` |
| Database | `databases/<id>/schema.json` (columns by id) | `docsync::database`, `databases.rs` |
| Row | a page whose `meta.json` has `row`; like any page, it can hold pages | `page_properties.rs`, `tree.rs`, `RowPages.tsx` |
| Database page and its views | a page whose `meta.json` has `database` | `docsync::database_page`, `database_pages.rs` |
| Project, notes | `projects/<id>/` | `docsync::project`, `projects.rs` |
| An agent's secrets | their names in `project.json` (`secrets`), their values in the keychain of each device | `docsync::secrets`, `projects/secrets.rs`, `SecretSettings.tsx` |
| Keep time | `keep_finished` in `workspace.json`: what the agents finished (runs, closed Inbox items, finished rows, done tasks) is cleared after it, and so are this device's done chats | `docsync::keep`, `chat/done.rs`, `worker.rs` |
| Skill | a page whose `meta.json` has `project`, with the pages under it | `docsync::skills`, `projects.rs` |
| Task | a page whose `meta.json` has `task`: the project it stays in and whether someone said it's done; chats and Inbox items name it, and a chat can join one of its project later. Its checklist is the to-do items in its page's text: how far it is is counted from them, and not stored | `docsync::tasks`, `docsync::todos`, `tasks.rs`, `chat/join.rs`, `taskActions.ts`, `activity.ts` |
| Inbox item, with its conversation | `projects/<id>/inbox/<item>.json` | `docsync::inbox`, `inbox.rs` |
| Run record | `projects/<id>/runs/<run>.json` (format only) | `docsync::project` |
| Person | `people/<id>/` (profile, picture, favorites), and the author and `Person-Id` of each commit; the device's person in `settings.json` | `docsync::people`, `docsync::Person`, `person.rs`, `people.rs`, `People.tsx` |
| Device | the committer of each commit, `.docsync/app.json` | `SyncConfig::device_id`, `session/device.rs` |
| Trash | read from the history (leaving out what a Keep time cleared), `trash.json` for "forgotten"; deleted chats in `.docsync/chats-trash/` | `docsync::trash`, `trash.rs`, `chat/trash.rs` |
| Chat | `.docsync/chats/`, device only; one of no task says when it was marked done | `chat.rs`, `chat/done.rs`, `chat.ts` |
| Work, as the sidebar lists it | worked out from the tasks, the chats and the answers being written: a row for each task and each chat of none, under its agent, under "Snoozed" while it's put away (kept in the window's own storage, device only), or under "Done" | `activity.ts`, `allWork.ts`, `projectWork.ts`, `snooze.ts` |
| AI provider | Claude Code on the device | `ai::Provider`, `ai/claude_code.rs` |

The file format, its version and the merge rules are in
[sync-design.md](sync-design.md#on-disk-format); agents in
[agents-design.md](agents-design.md#the-format); the product's words in
[product-design.md](product-design.md#the-model).

## Parts

```mermaid
flowchart LR
    subgraph Window["Window (web view, React)"]
        UI["App.tsx and views"]
        Editor["@sawmill/editor (Milkdown)"]
        Api["api.ts"]
    end
    subgraph Backend["Tauri backend (src-tauri)"]
        Cmd["commands and modules"]
        Sess["Session per workspace"]
        Worker["SyncWorker thread"]
        Watch["folder watchers (notify)"]
        AI["ai, chat, inbox"]
    end
    Docsync["docsync crate (SyncEngine)"]
    Git["libgit2 (in process)"]
    Remote[("GitHub, git URL or .docsync folder")]
    Claude["claude (Claude Code)"]
    MCP["sawmill mcp (same program)"]
    Files[("workspace folder: files + .git")]

    UI --> Editor
    UI --> Api
    Api -- "invoke (Tauri command)" --> Cmd
    Cmd -- "emit (event), Channel" --> Api
    Cmd --> Sess
    Sess --> Worker
    Sess --> Watch
    Worker -- "commit_local, sync" --> Docsync
    Cmd -- "write_page_body, edit" --> Docsync
    Docsync -- "GitBackend" --> Git
    Git --> Files
    Git -- "fetch, push, publish_to_folder" --> Remote
    Watch -- "file changed" --> Worker
    AI -- "process, stream-json" --> Claude
    Claude -- "MCP over stdio" --> MCP
    MCP -- "SyncEngine::edit" --> Docsync
    MCP -- ".docsync/show.json" --> Watch
```

- **The window** (`apps/desktop/src`): React, no router or state library.
  Each window shows one workspace; `windows.rs` keeps which, and makes the
  windows after the main one ("Open in new window"). `App.tsx` picks the
  workspace the window shows; `WorkspaceView.tsx` holds that workspace's open
  page and the panes, with
  hooks beside it for what stands on its own (`workspaceLists.ts`,
  `workspaceActions.ts`, `inboxAnswers.ts`, …). What the main pane shows is
  one `Place` (`history.ts`: a page, an agent, the Inbox, what's done, a
  conversation), in tabs (`tabs.ts`), each with its own back and forward;
  `mainPlace.ts` holds it and the moves that change it, and
  `WindowDialogs.tsx` the dialogs over the workspace (search, Settings,
  the Trash, …);
  `api.ts` wraps every command and event (the databases', agents' and
  AI's in `databaseApi.ts`, `projectApi.ts` and `aiApi.ts` beside it), and
  `workspaceApi(path)` / `useWorkspace()` scope them to one workspace. Logic sits in plain `.ts` files
  beside the components and is unit-tested with Vitest.
- **The editor** (`packages/editor`): Milkdown/ProseMirror, set up so a
  saved page changes only the lines someone edited
  ([markdown.md](markdown.md)). It knows nothing of Tauri: the app passes
  it what it needs (saving, images, the AI for the writing commands).
- **The backend** (`apps/desktop/src-tauri`): `AppState` holds one
  `Session` per workspace on the device's list. A session is a `SyncEngine`, a
  `SyncWorker` thread that decides when to commit and sync, a folder
  watcher, and for a folder remote a second watcher on it. Commands run on
  blocking threads, so the window never waits on git; one that changes a
  workspace goes through `AppState::change` (`commands/mod.rs`), which
  then tells its worker. `windows.rs` also
  keeps where each window was (`windows.json`), so they open again as they
  were after a restart.
- **docsync** (`crates/docsync`): the format and the sync engine, with no
  Tauri in it. It talks to git only through the `GitBackend` trait
  (`LibGit`, libgit2 in the same process), and merges inside git's object
  database before touching the working tree. In a folder remote it
  combines the packs every publish adds (`engine/packs.rs`,
  `git/libgit/packs.rs`).
- **The MCP server**: the same program started as `sawmill mcp <folder>
  [--agent <id>|new]` (`mcp.rs`, `mcp/tools*.rs`). A separate process with
  no window: it opens its own `SyncEngine` and never syncs.
- **AI providers** (`ai.rs`): a `Provider` trait with one implementation,
  Claude Code, started per question (`ai/claude_code.rs`). The chat, the
  Inbox answers and the writing commands all go through it, each with the
  model and effort chosen for that kind of work in Settings › AI
  (`ai/models.rs`).
- **GitHub** (`github/`): sign-in (browser with PKCE, or device flow), the
  token in the keychain, and the REST calls for repositories, over
  reqwest with rustls. Every HTTPS request, the updater's too, uses
  aws-lc-rs, installed at startup (`util::install_tls_provider`). Git gets the
  token when GitHub asks for it, never in `.git/config`.
- **Updater** (`updater.rs`): Tauri's updater plugin, release builds only.

## Where things live

| To change… | Look in |
|---|---|
| The file format, merging, sync, the Trash | `crates/docsync/src` (`engine/`, `merge.rs`, `json_merge.rs`, `text_merge.rs`, `workspace/`, `trash.rs`) |
| Clearing what agents finished | `crates/docsync/src/keep.rs`, `src-tauri/src/worker.rs` |
| How git is run | `crates/docsync/src/git/libgit.rs` (and `libgit/`), `apps/desktop/src-tauri/src/git.rs` (the app's, with the sign-in) |
| When the app commits and syncs | `src-tauri/src/worker.rs` |
| Opening, creating, joining, moving a workspace | `src-tauri/src/session/`, `workspaces.rs`, `locations.rs`, `cloud.rs`, `commands/workspace.rs` |
| A command the window calls | `src-tauri/src/commands/*.rs`, or the feature's module (`pages.rs`, `folders.rs`, `databases.rs`, `projects.rs`, `inbox.rs`, `tasks.rs`, `trash.rs` …); registered in `lib.rs`; `AppState` in `commands/mod.rs` |
| Tasks and their checklists | `crates/docsync/src/tasks.rs`, `crates/docsync/src/todos.rs` (a page's to-do items, counted), `src-tauri/src/tasks.rs`, `mcp/tools/tasks.rs` (`make_task`, `finish`), `src/TaskTop.tsx`, `src/TaskStart.tsx`, `src/taskActions.ts` |
| An agent's secrets | `crates/docsync/src/secrets.rs`, `src-tauri/src/projects/secrets.rs`, `src/SecretSettings.tsx` |
| What an agent can do in a workspace | `src-tauri/src/mcp/tools.rs`, `mcp/tools/*.rs` |
| How Claude Code is started | `src-tauri/src/ai/claude_code.rs`, `ai/device.rs` (tools on the device), `ai/models.rs` (model and effort) |
| The windows, and where they open | `src-tauri/src/windows.rs`, `new_windows.rs` |
| Opening a workspace in the terminal or the file manager | `src-tauri/src/terminal.rs`, `commands/workspace.rs` |
| An agent's files in developer mode | `src-tauri/src/projects/files.rs` |
| Tabs, back and forward, which mode shows | `src/tabs.ts`, `src/history.ts`, `src/mainPlace.ts`, `src/modes.ts` |
| The chat, agents' instructions, the Inbox | `chat.rs`, `projects.rs`, `inbox.rs` and the matching `.ts`/`.tsx` |
| The page editor | `packages/editor/src` |
| The window's layout and look | `apps/desktop/src/*.tsx`, `src/styles/`, `brand/` |
| Who a commit is by | `src-tauri/src/person.rs`, `docsync::Person` |
| Builds, CI and releases | `.github/workflows/`, `src-tauri/tauri*.conf.json` |

## Flows

### Starting the app

```mermaid
sequenceDiagram
    participant W as Window
    participant B as Backend
    participant S as Session
    participant K as SyncWorker
    participant D as docsync
    B->>B: run(): not "mcp", so build Tauri, load identity, GitHub sign-in
    W->>B: open_workspaces
    loop each workspace on the device's list
        B->>S: Session::open_or_create
        S->>D: SyncEngine::open (migrate the format if needed)
        S->>K: SyncWorker::start, watch the folder
    end
    B-->>W: WorkspaceInfo for each
    W->>B: list_pages, read_page (first page)
    W->>B: workspace_shown
    B->>K: Shown: the first sync starts now (or after 5 s at most)
```

Nothing on the way to the first page waits for the keychain or the
network (`github::known_user()`).

### An edit, saved and synced

```mermaid
sequenceDiagram
    participant E as Editor (pageSaver.ts)
    participant B as write_page
    participant D as SyncEngine
    participant K as SyncWorker
    participant R as Remote
    E->>B: 0.6 s after typing: body + base version
    B->>D: write_page_body (lock, merge if the file changed since base)
    B->>K: Edited
    Note over K: the watcher also sees page.md: FilesChanged, the window reloads
    K->>D: 2 s later: commit_local
    K->>D: every 45 s, on focus or ⌘S: sync()
    D->>D: lock, commit, fetch
    D->>R: fetch
    alt both changed
        D->>D: merge (conflicts resolved), check out
    end
    D->>R: push (or publish this device's ref to a folder)
    K-->>E: sync-status event
```

A clash on the same lines becomes a conflict block in the page, shown by
the editor with "Keep this version" / "Keep both"
([sync-design.md](sync-design.md#conflict-rules)).

### A question to Sawyer or an agent

```mermaid
sequenceDiagram
    participant P as ChatPanel
    participant C as chat::ask
    participant Q as claude
    participant M as sawmill mcp
    participant D as SyncEngine
    participant B as Backend watcher
    P->>C: chat_ask (Channel for events)
    C->>Q: start claude --print, stream-json, --mcp-config, --resume
    Q->>M: start the server (--agent id)
    Q->>M: tools/call (read_page, update_row …)
    M->>D: SyncEngine::edit: lock, change, commit as the agent
    D-->>B: files change on disk
    B-->>P: workspace-changed: reload
    Q-->>C: text, tool calls, permission requests
    C-->>P: Event over the Channel
    P->>C: chat_answer (allow, allow the folder for good, or not)
    P->>C: chat_steer (more from the person, read at its next step)
    Q-->>C: result: the conversation's session id
    C->>C: save the chat in .docsync/chats
```

An Inbox item's conversation (`ItemChat`, in the item) asks the same way,
through the same `answers`; a new chat's first question carries the item's id.
A chat with an agent can be put on a task afterwards (`chat_join_task`,
`chat/join.rs`). A chat of no task is marked done by the person
(`chat_done`, `chat/done.rs`) or by its agent: `finish` without a task
answers that the conversation is done, and `chat::ask` keeps that with
the chat when the answer ends. Asking in it again clears it.
`show_page` is the one tool that reaches the window: the server writes
`.docsync/show.json`, the app's watcher takes it and emits `show-page`.
Answering an Inbox item (`inbox_answer`) writes the answer on the item,
then asks its agent through the same `chat::ask`. Skipping one
(`inbox_skip`) only closes it: `chat::ask` tells the agent with whatever
it's asked next, and keeps that it did once an answer came.

## State and data

| What | Where | Synced | Written by |
|---|---|---|---|
| Pages, databases, agents, Inbox items, favorites, `trash.json` | the workspace's files | yes, through git | the window (through commands), the MCP server, other programs |
| History, who wrote what | `.git` (author = person or agent, committer = device) | yes | `SyncEngine` |
| Remote, device id for folder remotes | `.docsync/app.json` | no | `session/device.rs`, `session/remote.rs` |
| Chats (and deleted ones), AI run output, an agent's work folder and device rights | `.docsync/chats/`, `.docsync/chats-trash/`, `.docsync/ai-runs/`, `.docsync/projects/<id>/` | no | `chat.rs`, `ai`, `projects/device.rs` |
| Workspaces on this device, device name, the person the device belongs to (and the name, colour and picture their new profiles start with), connected AI and its models, Sawyer's rights | `settings.json` in the app's config folder | no | `workspaces.rs`, `ai/models.rs` |
| The windows: which workspace each shows, where it was, its zoom | `windows.json` in the config folder | no | `windows.rs` |
| Install id | `install-id` in the config folder | no | `session/device.rs` |
| GitHub tokens | the keychain (`dev-sign-in.json` in debug builds) | no | `github/` |
| Agents' secrets: their values (which ones an agent needs is in its `project.json`) | the keychain (`dev-secrets.json` in debug builds) | no | `projects/secrets.rs` |
| Theme, fonts, panel widths, open tabs | the window's local storage (`devicePref.ts`) | no | the window |
| Open workspaces, workers, answers in the making | memory (`AppState`, `AiState`) | no | the backend |

## Concurrency

- **Per workspace, one worker thread** (`worker.rs`) gets messages over a
  channel: `Edited`, `FilesChanged`, `RemoteChanged`, `SyncNow`, `Focused`,
  `Shown`, `Stop`. It is the only one that commits on a timer and syncs,
  and after a sync, at most once an hour, it clears what agents finished
  past the workspace's Keep time (`SyncEngine::clear_finished`), in a commit of its own,
  and this device's chats that were done that long ago (`chat::done::clear`).
- **The sync lock** (`.git/docsync.lock`, a file lock) serialises
  everything that changes a workspace: the worker's commits and syncs, the
  window's writes and every MCP tool call, across processes. It isn't
  re-entrant (`_locked` variants).
- **Changes reach the window through the file system.** Whatever wrote
  (a sync, an agent, another program, the window itself) the watcher sees
  it, the worker waits 300 ms for more and emits `workspace-changed`, and
  the window lists that workspace's pages, agents and Inbox items again
  (`reload` in `workspaceLists.ts`).
- **The MCP server is another process**, started by Claude Code, which is
  started by the app for each question. Several chats can answer at once,
  each with its own `claude` and its own server.

## Security boundaries

- **The windows** (`main`, and `workspace-*` for those opened after it) may
  call the app's commands, open web and mail links and the file pickers,
  nothing more (`src-tauri/capabilities/default.json`,
  the CSP in `tauri.conf.json`).
- **An agent** reaches the workspace only through the MCP tools, and changes
  only itself among agents. On the device it gets what the person allowed
  per agent (commands, the web, folders), as Claude Code permission rules;
  the rest asks first or is blocked (`ai/device.rs`).
- **A repository** from someone else is distrusted: a folder not on the
  device's list opens only after the person says so (`check_trust`), and
  git never checks out symlinks (`core.symlinks`).
- **Credentials** stay in the keychain and reach git only when github.com
  asks for them. An agent's secrets reach only the harness started
  for it, as environment variables, when it may use commands.

What counts as a security problem is in [SECURITY.md](../SECURITY.md).

## Build and release

- Two Rust workspaces: the root (`crates/docsync`, Rust 1.89+) and
  `apps/desktop/src-tauri` (its own, Rust 1.94+).
- CI is one workflow, `ci.yml`: on pull requests, each job filtered by
  path (docsync, the app's Rust and TypeScript, the editor with WebKit
  browser tests, file length). It also runs on pushes to main, only to
  save the Rust caches that PRs start from. `nightly.yml` runs a longer
  sync simulation and other platforms.
- A `v*` tag runs `release.yml`: a signed Apple Silicon build, published as a GitHub Release with the
  `CHANGELOG.md` section as notes; the app updates itself from there.
- Dev builds are a separate app (`dev.sawmill.app.dev`) with their own
  data, so they never touch the installed app's workspaces.

## Known limits

- **Agents don't run on their own yet:** no run records written, and
  nothing the app enforces for outside actions ("asks first" comes with
  connections). A schedule starts its skill as a task
  with a chat with the agent, from the window of the one device it names, only while
  the app is open there (`schedules.ts`)
  ([roadmap step 5](roadmap.md#5-agents-as-files)).
- **No drafts:** a workspace has one working copy, and an agent's changes go
  straight in ([agents-design.md](agents-design.md#drafts)).
- **One AI provider,** Claude Code, behind a trait made for more.
- **Search and backlinks are a scan** of every page
  ([roadmap step 6](roadmap.md#6-search-and-links)).
- **Large files live in git** until the file store
  ([product-design.md](product-design.md#what-stays-out-of-git)).
- **Releases are macOS (Apple Silicon) only.**
