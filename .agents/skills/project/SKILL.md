---
name: project
description: What Sawmill is and how it's built — its commands (install, checks, run, updates, audit), security questions, its architecture, the look of the window, how it's released, and its gotchas (Tauri, Milkdown and ProseMirror, the MCP server, Claude Code from the app, testing the editor). Read it with the guidelines skill before any work in this repo; the other skills point here for Sawmill's own details.
---

# Sawmill

Sawmill is a workspace for humans and AI agents whose pages and databases
are plain files in a git repository. The desktop app is Tauri: the Rust
side in `apps/desktop/src-tauri`, the window (React, TypeScript) in
`apps/desktop/src`. The editor is its own package, `packages/editor`
(Milkdown), and syncing is the `crates/docsync` crate. The brand (colours,
logo, type) is in `brand/`.

This file is Sawmill's own. The `guidelines`, `housekeeping`,
`architecture`, `release` and `unattended-work` skills are shared with other repos and come
from ArjanCodes/agent-baseline (see "Shared skills" in `guidelines`): don't
edit them here. Where this file says something different from them, it
wins.

## Working here

- **Worktrees in T3 Code** (its `t3_*` tools are there): move the thread
  into one with `t3_worktree_handoff` (`startFromOrigin: true`), so T3's
  own run command starts the app from the same folder. A worktree made
  with `git worktree add` is unknown to T3: its run command then starts
  the main checkout, without the change. `t3_worktree_status` says whether
  the thread has one, and gives its path for the cleanup. Elsewhere: `git
  worktree add .claude/worktrees/<name>` (or `EnterWorktree`).
- Issues are on `sawmillhq/sawmill`. Link an issue to the thread
  (`link_issue`) when that tool is available. Add the `accessibility`
  label where it applies. A failing property-test case goes in an issue
  as the steps.
- The design notes are `docs/*-design.md` and `docs/markdown.md`.
- **The repository is public**: no private details in issues or PRs.
- The maintainer tries the work in the app while reviewing the PR, from
  its worktree: the PR description says what you tried and what you
  couldn't, not that it was tested in the app.
- Don't use GitHub's auto-merge: `main` has no required status checks
  (the workflows are path-filtered), so it would merge before CI
  finishes.
- After merging, clean up **before** settling or organizing the thread.
- **Tauri commands live in their feature's module** (`pages.rs`,
  `folders.rs`, `databases.rs`, `projects.rs`, `inbox.rs`, `trash.rs`,
  `ai.rs`), beside the logic they call. `src-tauri/src/commands/` is the
  older place: a file there moves into its feature's module the next time
  it's changed, never as a move on its own.

## Setup

- A new worktree has no `target/` or `node_modules`: run `npm install`
  in `apps/desktop` and `packages/editor`. The first Cargo build there
  starts from scratch. In T3 Code, the project's setup script does both
  when it makes the worktree: it ends with `cargo build
  --no-default-features` in `apps/desktop/src-tauri`, the build `tauri
  dev` runs, so the first start compiles only the app crate.
- The dependency manifests:
  - Rust: `Cargo.toml` (workspace) and the crate's own `Cargo.toml`
    (`crates/*`, `apps/desktop/src-tauri`).
  - Frontend: `apps/desktop/package.json`, `packages/*/package.json`.

## Checks

- Rust, root workspace: `cargo fmt --all --check`, `cargo clippy
  --all-targets --locked -- -D warnings`, `cargo test --locked`.
- Rust, app (`apps/desktop/src-tauri`, not in the root workspace): the same
  three in that folder.
- Frontend (`apps/desktop`, `packages/editor`): `npm run typecheck` and
  `npm test </dev/null`.
- File length: `scripts/check-file-length.sh` (CI, `ci.yml`) fails any
  Rust or TypeScript file over 1,000 lines. Split well before that, by
  what the parts do (a module or folder per part).

## Run

- The app: `npm run tauri dev` in `apps/desktop` (after `npm install`).
  In T3 Code, its run command does this from the thread's worktree (see
  "Working here").
- The editor on its own: `npm run dev` in `packages/editor`.
- Reaching the MCP server, Claude Code from the app and the editor's
  browser tests: "Trying the MCP server", "Trying Claude Code from the
  app" and "Testing the editor" below.

## Upkeep

For the housekeeping full pass:

- **Updates:**
  - Frontend: `npm outdated </dev/null` in `apps/desktop` and
    `packages/editor`.
  - Rust: `cargo update --dry-run --verbose` at the root and in
    `apps/desktop/src-tauri`. It lists what a plain `cargo update` would
    take and what is behind a newer major version. When cargo keeps a
    crate back without saying why, ask for it by name: `cargo update -p
    <crate> --precise <version>` prints what stands in the way.
  - Actions, and the shared skills' release in `shared-skills.yml`:
    Dependabot opens a PR for each new release, for review.
  - What no tool reports: the Rust and Node versions CI uses.
    `@types/node` follows that Node version, not the newest.
  - The Playwright image of the browser tests (`ci.yml`) follows
    `playwright-core`: CI fails until both say the same version. The
    version is in `ci.yml` twice, the image tag and the step that
    checks it: change both.
  - `release.yml` pins its actions to a commit: `gh api
    repos/<owner>/<action>/commits/<tag> --jq .sha` gives a tag's.
- **Known vulnerabilities:** `npm audit </dev/null` in the frontend
  folders; the Dependabot alerts cover the Rust side. An alert that can't
  be fixed yet may be one whose fixed version a dependency of ours can't
  use, or whose code isn't in what ships: say so in its issue.
- **Suppressions** here include `#[allow(...)]` and `@ts-expect-error`.

## Unattended work

A run scheduled in T3 Code takes small issues at night; which kinds merge
without review is under `unattended` in `.agents/settings.yml`.

- Always for review, here: syncing and anything that writes, moves or
  deletes the user's pages and files (`crates/docsync`, the page format in
  `docs/markdown.md`), what an agent or an MCP tool may reach, the
  commands the app starts, the window's rights (Tauri capabilities, the
  CSP), and updates, releases and signing (`.github/workflows/`,
  `tauri.conf.json`).
- `main` has no required checks (the workflows are path-filtered): merge
  without review only once every check that ran on the PR has passed.

## Security

The places in housekeeping question 7, as they are in Sawmill:

- **A path or content from a page, a file or a repository:** can it read
  or write outside the workspace, or end up being run?
- **A command the app starts** (`claude`, `codex`): can anything from
  a page or a repository get into its arguments, its environment or its
  config?
- **The GitHub token or another credential:** can it reach a page, the
  log, a commit or another program?
- **What an agent or an MCP tool may reach:** still no more than it was
  started with?
- **The window's rights:** are the Tauri capabilities
  (`src-tauri/capabilities/`) and the CSP (`tauri.conf.json`) still no
  wider than what the window uses?
- **Updates and releases:** the update files, their signing, and the
  secrets and actions in `.github/workflows/`.

`SECURITY.md` says what counts as a security problem here.

## The look of the window

Housekeeping question 8, as it is in Sawmill. To look at a part of the
window, mount it alone ("Testing the editor" below).

- **A control that exists already:** `.button`, `.button.primary`,
  `.input`, `.icon-button`, `.link`, `.muted`, `.small`, `.row` and
  `kbd` (styles/base.css), `.menu` and `.menu-item` (styles/window.css),
  `.dialog` (styles/dialogs.css), `.page-menu` in the editor. Does new
  CSS style again what one of these does? Use the class.
- **Colours:** a variable from styles/base.css (in the editor a
  `--page-*` one), never a hex or `rgb()` value in a rule. A shadow is
  a colour too: take `--shadow-control`, `-soft`, `-menu`, `-lifted` or
  `-dialog` by how far the thing is off the page, and `--scrim` behind
  a dialog. `brand/README.md` says which colour is for what.
- **The same kind of thing, the same values:** corner radius, font
  size and weight, padding and gaps, shadow, how long a transition
  takes, icon size. `brand/README.md` ("Typography", "Sizes in the
  app") lists the weights, heading sizes, corners and icon sizes. For
  what it doesn't list, the value most used for that kind of thing is
  the standard, and a value of its own (0.15s beside 0.12s) needs a
  reason.
- **States:** hover, keyboard focus, disabled and selected, as its
  neighbours have them. The focus ring comes from one rule in
  styles/base.css (`:where(:focus-visible)`): a control only writes its
  own when it shows focus another way, and then `outline: none` needs
  something in its place. The editor has no such rule of its own, so
  its controls set `outline: 2px solid var(--page-accent)`.
- **Motion:** a panel that shows and hides slides, in the time
  `--slide` gives (220ms), never pops. One beside the page keeps its
  column in `.layout`'s grid and the column's width goes to 0, with
  its content at a fixed width inside a clip (the sidebar, the side
  pane). One over the window takes the class `slides-up` and
  `useSlide` (slide.ts), which keeps it in the page while it leaves
  (the developer panel). A page in the side pane is only there while it
  shows, so it uses `useSlide` too: it needs an animation of its own
  while it closes, or it's gone before its column has closed. A
  window over the page (a dialog) rises in
  `--rise` (160ms), a menu in `--pop`, and a control changing state
  takes 0.12s. Whatever floats over the page goes in the raised-surface
  rule in styles/base.css. Hover and press ease by one rule there too
  (buttons, links, rows that light up); a new kind of row that lights up
  goes in its list, and menu rows stay instant.
- **Waiting:** a spinner or "…ing" label for something that's usually
  quick waits for `useLongWait` (Waiting.tsx), so it never flashes; a
  view still reading its page shows `<Waiting />`.
- **Both themes:** does it read in light and in dark? A value that
  only suits one of them is a variable missing.
- **Words:** labels in sentence case, "…" as one character, and the
  same word for the same thing everywhere. Where the app runs is
  "this device", never "this computer".
- **Small states:** an error in the window's banner, away from what
  caused it, says what couldn't be done, then why: `failed("move the
  page", e)` (api.ts), not the bare `errorText(e)`. Next to its control
  (a settings row, a dialog) the place says what it was about.
  Waiting says what it's waiting for ("Joining “Notes”…"), never
  "Working…".

In the full pass, count what the stylesheets use and read the tail of
each list, where the odd ones are:

```sh
for p in font-size font-weight border-radius box-shadow transition outline z-index; do
  echo "== $p"
  grep -ohE "$p: [^;]+" apps/desktop/src/styles/*.css packages/editor/src/styles/*.css |
    sort | uniq -c | sort -rn
done
# Colours outside a variable's definition
grep -nE '#[0-9a-fA-F]{3,8}\b|rgba?\(' apps/desktop/src/styles/*.css packages/editor/src/styles/*.css |
  grep -vE ':[0-9]+:\s*--'
# Icon sizes
grep -rohE 'size=\{[0-9]+\}' apps/desktop/src packages/editor/src --include='*.tsx' |
  sort | uniq -c | sort -rn
```

Look at where a value is used before changing it: some are meant (a
chat bubble's corners, a round avatar). Bring a stray one in line as
part of the pass. Moving a whole kind of value to a shared variable,
or anything that changes how a screen looks at a glance, is an issue,
for the maintainer to look at first.

## Release

What the `release` skill needs to know here, and what it does differently:

- `.github/workflows/release.yml` builds, signs and publishes the release,
  and installed apps update themselves. How that works (signing, update
  keys, secrets): `apps/desktop/README.md`, "Releases".
- Check main with `gh run list --workflow ci.yml --branch main -L 1`.
- Only a website change? That's not released here: the site is in
  sawmillhq/website, and a merge to its `main` deploys it.
- The release notes' last line: `- Plus smaller improvements to style,
  wording and security, and fixes.` The kinds here: style, motion,
  wording, keyboard shortcuts, performance, security, fixes.
- One line per item (the app reads `- ` lines; it doesn't join wrapped
  ones). `**bold**` and `` `code` `` are the only formatting it shows.
- Heading exactly `## X.Y.Z — <day> <Month> <year>` (an em dash): the
  workflow finds the section by the version and fails without one.
- The app shows `CHANGELOG.md` under "What's New…" and points out the
  running version's section once after an update, so the section must be
  in the tagged commit.
- The app shows a newer version's notes before it updates: latest.json's
  `notes`, which is the release's text. Its `- ` lines up to the next `## `
  heading are shown, so the release body's "## Install" must stay a heading.
- The release run takes about 10–15 minutes. `gh release view` should
  list `Sawmill_aarch64.dmg`, `Sawmill_aarch64.app.tar.gz`, its `.sig`,
  and `latest.json` (without that one, installed apps don't update).
- The names come from the workflow's `releaseAssetNamePattern`;
  tauri-action v1 would otherwise put the version in them. Its
  `latest.json` links to `api.github.com/.../releases/assets/<id>`, which
  GitHub refuses with 403 once a network has used its 60 unauthenticated
  API requests an hour, so updates failed (#310). A step after it puts
  each file's download link (`github.com/.../releases/download/<tag>/...`)
  in its place. Check: `latest.json` names only `github.com` links, and
  `curl -sSIL <url>` ends in a 200 with the file's size.

## Architecture

For the `architecture` skill:

- The parts and where they live: the root `Cargo.toml` (the workspace),
  `crates/*` (`docsync` is sync), `apps/desktop` (the window, in React),
  `apps/desktop/src-tauri` (the app's Rust side, outside the root
  workspace), `packages/*` (the editor), `brand/`, `scripts/`.
- Entry points: `src-tauri/src/main.rs` and `lib.rs` (setup, the commands
  registered with Tauri, `sawmill mcp`), `apps/desktop/src/main.tsx` and
  `App.tsx`, `packages/editor/src` (what it exports).
- The boundaries: the Tauri commands and events (each feature's module and
  `src-tauri/src/commands/`, `api.ts` in the window), the MCP tools (`src-tauri/src/mcp/`), the AI
  programs the app starts (`src-tauri/src/ai/`), git
  (`crates/docsync/src/git/libgit.rs`, libgit2 in the process), GitHub,
  the updater.
- The data: the files in a workspace ("On-disk format" in
  `docs/sync-design.md`) and on the device (settings, `.docsync/`).
- The dependencies that shape the design: Tauri, Milkdown/ProseMirror,
  libgit2 (`git2`). Build and release also read `tauri.conf.json`.
- The ideas everything rests on: plain files in git, one repository per
  workspace with folders in it, the app owns sync, agents through Claude
  Code or Codex over MCP.
- The concepts, in the product's words: workspace, folder, page,
  database, row, view, agent, run, inbox item, chat, person, device,
  remote. Show which are files and which live only on the device.
- The parts for the component diagram: the window, the editor package,
  the Tauri backend, `docsync`, the MCP server, the AI providers, git,
  GitHub, the cloud folder or remote. Over: Tauri command, event, MCP over
  stdio, a process, a file, HTTPS.
- The flows that matter most: opening the app to the first page; an edit
  being saved and synced, and a conflict; an agent run (the app starting
  `claude`, the MCP server writing through `SyncEngine::edit`, the window
  hearing of it).
- Concurrency: the sync worker, the folder watcher, the MCP server as
  another process, and the sync lock.
- For a review, also read `docs/product-design.md` and the other
  `docs/*-design.md`.
- Link `docs/architecture.md` from `README.md`, under "Building it".

## Gotchas

- Tauri swallows files dropped on the window unless `dragDropEnabled` is
  `false` in the window config (both `tauri.conf.json` and
  `tauri.macos.conf.json`); it is, so HTML5 drops reach the editor. The
  catch: a file drop nobody cancels makes the webview open the file in
  place of the app. `refuseFileDrops` (windowChrome.ts) refuses those;
  anything that takes files must `preventDefault` its `dragover`.
- ProseMirror ignores DOM events that are already `defaultPrevented`. The
  editor's file drops (`react/FileDrop.tsx`) listen on the window in the
  capture phase, so they run first and the editor never also takes the drop
  as text.
- ProseMirror puts `img.ProseMirror-separator` elements next to inline
  nodes such as images: query `img[src]` in tests, and don't rely on
  `:only-child` in CSS.
- `apps/desktop/src-tauri` is not in the root Cargo workspace: run
  `cargo fmt --check` (and clippy, tests) in that folder too, as CI does;
  `cargo fmt --all` at the root skips it.
- Dev builds report `git describe` as their version (build.rs, `run` in
  lib.rs); tauri.conf.json's `0.1.0` is a placeholder, and releases take
  the tag's. A build script's output is under
  `target/debug/build/sawmill/<hash>/`, not `build/sawmill-<hash>/`.

- Milkdown's presets are flat arrays of plugins, and `$nodeSchema` /
  `$useKeymap` / `$remark` return pairs. To replace a piece (as lists.ts
  replaces Milkdown's lists), leave its plugins out with `without()` in
  editor.ts rather than patching around them.
- Milkdown's serializer never runs remark transformers. To change the
  Markdown tree before it's written, wrap `serializerCtx` (see
  `joinListsOnSave` in lists.ts); the clipboard reads it lazily, so it
  gets the wrapper too.

- Milkdown's Markdown spelling is decided by remark-stringify's `join`
  rules (`configureHouseStyle` in markdown.ts). In a tight list item the
  blocks are joined with no blank line, so anything that can continue the
  block before it (paragraph, table) or turn it into a heading (a rule)
  needs a `join` rule of ours.

- Milkdown's `remarkHtmlTransformer` runs before our own remark plugins:
  by then a block of HTML at the top level, in a list item or a quote is
  a paragraph holding an `html` node. Match both shapes (`htmlOf` in
  markdown.ts).
- Milkdown's `remarkLineBreak` also runs before our remark plugins: a
  soft line break inside a paragraph is already a `break` node there, not
  `\n` in the text (see `groupCallouts` in callouts.ts).
- Milkdown's own `text` handler (core's `remarkHandlers`) writes spaces at
  the end of a piece of text as they are, so a piece that's only spaces at
  the start of a line (" " before bold) was lost on reading back; our house
  style wraps it (`spacesAtLineStart` in markdown.ts). A new kind of inline
  node for remark (a colour's `textColor`) needs a `handlers` entry there
  too (colors.ts).
- Milkdown runs input rules itself (`$inputRule`): it ignores
  ProseMirror's `inCodeMark` (check for code yourself), and Backspace right
  after a rule takes it back unless the rule says `undoable: false`.
- A change that should be an undo step of its own (an emoji in place of
  `:thu`): `closeHistory` on its transaction, then dispatch an empty
  `closeHistory(view.state.tr)` so what's typed next is another step
  (`insertEmoji` in emoji.ts). Otherwise history merges it with the typing
  around it.
- To write a marker remark would escape (`[!NOTE]`), add it as an `html`
  node in `toMarkdown`, and use a `join` rule for what follows it.
- State that isn't part of the page (whether a toggle is open, an AI
  suggestion) lives in a plugin state shown through decorations, never in
  node attributes: those would make the page dirty and end up compared on
  save. `editor.load()` makes a new editor state, so such state is gone
  after it: whatever waits on it (a rewrite in the making) must check it's
  still there.
- To animate a change to a node (a to-do ticked), don't put the animation
  on the rule for its new state: a new attribute makes a new element, so
  it would also play for every such node when a page opens. Give the node
  a class for one transaction with a decoration (`tickedKey` in lists.ts)
  and animate that.
- WebKit paints the gaps between blocks in the selection colour of the
  editor element itself, so hiding a selected block's native selection needs
  `.ProseMirror-hideselection::selection` as well as `*::selection`.
- Not every selection is a `TextSelection`: a triple click in a table cell
  gives prosemirror-tables' `CellSelection` (its `$from`/`$to` are the
  first cell's only: go over `selection.ranges`), ⌘A an `AllSelection`,
  and Esc or the grip a `NodeSelection`. What works on "the selection"
  has to say what each means (`writingTarget` in writing.ts).
- Content made for a place in the page may not fit there: blocks for a
  piece of a table cell, say. ProseMirror's `replaceRange` then drops it
  without saying so (the old text went and nothing came in its place).
  Check with `canReplace` first and shape the content to fit (`contentFor`
  in writing.ts).

- The app's program is also the MCP server (`sawmill mcp [folder]`,
  mcp.rs), where stdout is the protocol: nothing in the Rust backend may
  print to stdout (`devlog` goes to stderr). It runs without Tauri, so what
  the app gets from its `AppHandle` (settings folder, resource folder) is
  worked out by hand there.
- The sync lock (`SyncEngine::lock`) is a file lock and not re-entrant: an
  engine method that holds it can't call another that takes it. Split off a
  `_locked` part, as `write_page_body` does.
- The MCP server can't reach the window: it's another process. What the
  window has to do for an agent goes by a note in `.docsync/` that the
  app's folder watcher takes (`show.rs`, for `show_page`), handled in the
  watcher itself, not the sync worker, which may be busy for seconds.
- On Linux a folder watcher misses files written into a folder that was
  made a moment before (it only starts watching a new folder once it hears
  of it), which macOS doesn't show. Make the folder before watching
  (`show::prepare`), and never from the side that writes the file.
- A program that writes beside the app (the MCP server) changes files only
  inside `SyncEngine::edit`, which commits exactly that change in its own
  name. Writing through `Workspace` alone leaves the files for the app to
  commit as the person's.
- Who the device's person is lives in a global (`person.rs`), which tests
  leave unsettled: then `people::set_up` (run when a workspace opens, and
  by `refresh_person`) writes no profile. A test that settles it
  (`person::settle`, `join`) would give every workspace the other tests
  open a profile, so try that flow in a throwaway test run on its own.
- An id becomes a path only through `docsync::workspace::id_path` (and
  the helpers on it: `page_dir`, `project_dir`, `run_path`…), which refuses
  what isn't an id (`layout::is_id`). Ids also come from synced files, so
  callers don't check them themselves, and a new folder per id gets a
  helper on `id_path`.

- The Trash is read from the history (`docsync::trash`): deleting is just
  removing the folder. From the window, delete through
  `trash::move_to_trash` (src-tauri/src/trash.rs), which commits what's
  waiting first, so the Trash keeps the last version, and the deletion
  right away, so it's listed at once. Something new that can be deleted
  needs its marker file in the pathspecs of `trash::list` and a place in
  its `group`.

- Every workspace on the device is open at once (`AppState::sessions`). A
  command about one takes `workspace: PathBuf` (its folder, as
  `WorkspaceInfo.path` has it) and finds it with `state.engine(&workspace)`
  or `state.with(...)`; events about one carry it too. A command that
  changes it goes through `state.change(&workspace, "name", |engine| …)`,
  which tells its worker. In the window, use
  `useWorkspace()` (workspace.ts) rather than `workspaceApi(path)` where a component
  shows the open page's workspace: `WorkspaceContext` says which. A command with
  a raw body (`add_page_asset`) gets it as a header, and `page-asset:`
  URLs as `?workspace=`.
- A window shows one workspace (`windows.rs`), though every window lists all
  of them (`useWorkspaceLists`, for the switch's counts and the schedules):
  what it shows takes `current`, and the views below `WorkspaceView` take
  that workspace's lists, not records keyed by path. Places and tabs
  carry no workspace; `readTabs` drops the `space` field older saved tabs have. There can be
  several windows: an event for one window only goes out with `emit_to`
  and is heard with `listenHere` (api.ts), as `listen` alone hears what's
  sent to any window. A new window's label starts `workspace-`, which the
  capability names; the window opened first runs every workspace's schedules.
- Only a top-level page of Library's tree names a folder (`folder` in
  its `meta.json`, `docsync::folders`): a page under another, a row, a
  task and a skill name none. `Workspace::create_page` and
  `create_database_page` write the first folder's id; something that
  makes a page another way (`create_task`, `create_skill`) writes its
  meta itself, without one. Ask `tree::list_pages` which folder a page is
  in (`PageSummary::folder`), not its `meta.json`: a page that names a
  folder that's gone shows in the first. The window's `create_page`,
  `create_database_page` and `move_page` take a `folder` for the top
  level. A workspace always has a folder: the last can't be deleted, and
  the upgrade that runs after every sync makes one if a merge left none.
- A page can be read-only once it's locked from its "…" menu (`locked`
  among its display options in `meta.json`, so it syncs), and a task's
  notes always are (TaskView.tsx). That's `readOnly` on `PageView`,
  `PageBody` and the editor's `PageEditorView`, which then leaves out its
  menus, handles and drops. Blocks that draw their own controls (an
  image's crop and caption, an embed's resize bar) and the writing hint
  work whatever the view says: hide them under `.page-editor.read-only`
  (the editor's media.css, placeholders.css). Agents still write
  to a locked page; the lock is against editing by accident.
- Text written as a page is goes through one component, `PageBody`
  (PageBody.tsx): a page (an agent's skill is one) and an agent's notes.
  What every one of them should get when editing goes there (as writing
  on below the text did, writeOnBelow.ts), not in `PageView` or
  `AgentPage`: those pass on only what differs, such as saving and
  images.
- The window's page list holds the agents' skills and the pages under
  them too, marked with `agent`, and the tasks (`kind: "task"`). What is
  Library's (its tree, previous/next page, the last page the switch leads
  to) leaves those out; they open in Work's main pane (`workOf` in
  WorkspaceView.tsx), and their place says so (`agent`, `task`), which `modeOf` reads.
- Page views (`PageView`, `DatabasePageView`) have effects on their props
  (`initial`, `onDisplay`, `reread`) that set state in `App`. Pass them
  stable values (`useMemo`, `useCallback`), never `{ ...page }` or an
  inline arrow: each render would rerun the effect, and that renders again
  without end. A repeated "Opened … page" line in the log is the sign.
- A workspace from elsewhere is distrusted. A command that opens a
  workspace in a folder the person chose calls `check_trust`
  (commands/workspace.rs) before anything runs Git there, and the window
  reaches it through `openFolder` / `locateFolder` (trust.ts), which ask
  first. Folders on the device's list need no question. (libgit2 starts
  none of the programs a `.git/config` can name: no hooks, fsmonitor or
  credential helpers.)
- Git checks symlinks out as plain files in workspaces: `LibGit` makes
  `core.symlinks` false in each repository's own config when it opens it
  (`keep_symlinks_off`, libgit.rs), so a symlink someone pushed can't lead
  a write outside the workspace. Anything that writes the working tree goes
  through `LibGit`; a raw `git` command (only tests run one) must not.
- libgit2's local transport refuses to list a folder's refs while any of
  them points at objects that haven't arrived (a cloud folder fills in any
  order), so `LibGit` reads folder remotes itself (`fetch_from_folder`,
  `folder_refs` in libgit/transfer.rs). libgit2 also can't count a merged
  file's conflicts (`count_conflicts`), and its history walks are ours
  (libgit/history.rs, git log's default simplification).
- `git2` uses OpenSSL for HTTPS on every Unix, macOS and iOS too (with the
  system's trust store there); built against Homebrew's, the app wouldn't start on
  a Mac without it. So docsync builds it in (`vendored-openssl` under
  `cfg(unix)`). After a dependency change, `otool -L
  apps/desktop/src-tauri/target/debug/sawmill` must list no `/opt/homebrew`
  library.
- libgit2's `Indexer` with `verify` set also checks that every object a
  pack's objects point to is in that pack: a publish's pack builds on
  earlier ones, so it fails. Reading a pack through it with `verify` off
  still checks each object and the checksum (`read_whole`, libgit/packs.rs).
- After an update, macOS can take seconds to hand over the keychain (it may
  ask the user). Nothing on the way to the first page may wait for
  `github::user()` or `access_token()`: use `github::known_user()`, and
  git reads the token only when the remote asks for it
  (`github::git_credentials`, github/account.rs).

- Reading an image's pixels in a canvas needs `crossOrigin = "anonymous"`
  and a CORS header: `page-asset:` is another origin than the window, and
  sends none. Image crops avoid this by not touching pixels (imageView.ts).
- Every colour comes from the brand (brand/README.md, brand/tokens.css),
  also in the editor package and in things copied from another app's look
  (the Notion-style crop panel): no stock greys or blues. In the editor,
  use its `--page-*` variables so light and dark mode both work (the app
  maps them to its theme in styles/base.css); its primary button is
  `--page-accent` with `--page-accent-text`.
- The logo, spinner, favicon, icon sources and `logoShapes.ts` all come
  from `brand/build.py`: change it and run it, never one file by hand. The
  PNGs (brand/logo/png, brand/images) are WebKit screenshots with the
  `playwright-core` in `packages/editor` (`omitBackground: true` for
  transparent ones);
  give such a page `<meta charset="utf-8">` or "…" comes out garbled.
- The window's styles are in `apps/desktop/src/styles/`, one file per part
  of the window; app.css only imports them, and their order is the cascade.
  Put a rule in the file for its part, and check a move between files
  doesn't change which rule wins.
- A field with a list of results to click under it (⌘K search) needs
  macOS's typing suggestions off: while one shows, the first click only
  closes it. `autoComplete="off"`, `autoCorrect="off"`,
  `spellCheck={false}` and `writingsuggestions="false"` (by a spread:
  React's types don't know it yet), as Search.tsx does. Playwright's
  WebKit never shows them, so a browser check won't catch it.
- Page icons' pictures (icons and emoji) are built by
  `apps/desktop/icons.vite.ts` (a Vite plugin serving `virtual:icons`,
  loaded lazily by `icons.ts`). A
  scratch Vite config that mounts something showing an icon needs that
  plugin too. Files next to vite.config.ts are type-checked with the app,
  whose `types` leave out Node's: such a file says
  `/// <reference types="node" />`.
- To ask for files from the editor, `click()` a detached `<input
  type="file">` (`chooseImages` in images.ts): wry opens macOS's file
  panel for it, and the editor package stays free of Tauri. jsdom opens
  nothing: stub `HTMLInputElement.prototype.click`, set the input's
  `files` and fire `change` (writingCommands.test.tsx).
- A page's files in `assets/` are only deleted once no view shows the page
  (`openPageView` in pageAssets.ts): an editor's undo could bring a link
  back while it's open, in the main pane or the side pane.
- Questions and notices use `ask` / `message` from Dialogs.tsx (shown in
  the app's own look by `<Dialogs />`), never the dialog plugin's or
  `window.confirm`, nor `app.dialog()` in Rust: the backend emits an event
  and the window asks (`update-checked`, updater.rs). The look has to carry
  over to a web or phone version. Only choosing files and folders stays
  native (`open`, `save`), as every platform has its own picker.
- An embed's frame (embeds.ts) needs its host in `frame-src` of the CSP
  (tauri.conf.json). YouTube's player refuses with error 153 when the page
  around it isn't http(s), as in a release build (`tauri://localhost`), and
  its `origin` and `widget_referrer` parameters don't help; so YouTube goes
  through `sawmill.so/embed/youtube` (sawmillhq/website), which frames the
  player. Load a frame from a `file://` page in Playwright's WebKit to see
  what a release does. A frame's fullscreen fills the window, and the way
  out is the player's: once it got stuck with none. So while anything is
  fullscreen, Escape belongs to the native "Exit Video Full Screen"
  (menu.rs, windowChrome.ts), and the window calls `exitFullscreen()`
  itself, which also ends a cross-origin frame's. Coming back, the app
  loses the page's scroll (Playwright's WebKit keeps it, so a test has to
  move it), and embeds.ts puts it back. A frame may ask for new windows
  ("Watch on YouTube"); the main window is made in code (`"create": false`
  in the configs) so new_windows.rs can send them to the browser. And a frame ignores the
  pointer while any menu, list or dialog is open (styles/media.css), as a menu can
  sit over a video and a click on it mustn't reach the player.
- WebKit doesn't focus a clicked button, so a popover that closes when its
  field loses focus to something outside it closes before its own button's
  click arrives (`relatedTarget` is null). Keep the focus in the field with
  `preventDefault()` on mousedown (react/EmbedPrompt.tsx). jsdom and a
  keyboard test can't show it; click it in the browser tests (browser/).
- `textarea` doesn't take the app's font by itself (styles/base.css sets
  it for `button` and `input` only): give it `font: inherit`.
  `select` neither, and WebKit's own look ignores padding: give it
  `font: inherit` and `appearance: none`, with a chevron of ours
  (`.select-picker`, styles/base.css).

## Trying the MCP server

- By hand: pipe JSON-RPC lines into `src-tauri/target/debug/sawmill mcp
  <folder>` (`initialize`, then `tools/call`); `2>/dev/null` hides the
  developer log. Use a scratch workspace: without a folder it serves the
  first one in Sawmill Dev's list. To make one (with an agent in it)
  without the app, run a throwaway test in `crates/docsync/tests/` that
  calls `SyncEngine::init` on a scratchpad folder with
  `LibGit::new()`, then `create_project` and `commit_local`, and prints
  the agent's id (`-- --nocapture`); delete the test after.
- An agent only gets its instructions (`agents::instructions`) from the
  app. With the real client by hand, pass what you're trying with
  `--append-system-prompt`.
- What every agent and Sawyer are told is in the built-in skills,
  `src-tauri/skills/<id>/SKILL.md` (`ai/skills.rs`), never in strings in
  the code. A paragraph there is one line: the text goes to the AI as it
  is. The `sawmill` skill is also the MCP server's instructions, for any
  client.
- With the real client: `claude -p "<what to do>" --mcp-config <file>
  --strict-mcp-config --allowedTools mcp__sawmill </dev/null`, the file being
  `{"mcpServers":{"sawmill":{"command":"<binary>","args":["mcp","<folder>"]}}}`.
  Then `git log --format='%an <%ae> | %s'` in the folder shows whose
  commits they are.
- `mcp/tests.rs` drives the server with the messages a client sends
  (`Agent::ask`); add a tool's cases there.
- `add_file` refuses hidden files and folders, and `tempfile::tempdir()`
  names its folders `.tmp…`: a test file it should take goes in
  `tempfile::Builder::new().prefix("outside").tempdir()`.
- `--agent <id>` after the folder adds the tools an agent changes itself
  with (`mcp/tools/itself.rs`) and reports to the Inbox with
  (`mcp/tools/inbox.rs`), `--agent new` the one that makes it first.
  Claude Code lists the tools once, at the start, so a server for a new
  agent lists them all and the agent's own refuse until it's made.

## Trying Claude Code from the app

- `apps/desktop/src-tauri/src/ai/claude_code.rs` starts the user's own
  `claude`. To see what it prints for a change in its options, run the same
  command in a shell, with `--model haiku` added to spend little.
- `CLAUDE_CONFIG_DIR=<scratch folder>` gives a signed-out Claude Code
  without touching the real sign-in: `claude auth status` then says
  `"loggedIn": false` (and exits 1), and a question answers "Not logged in".
- `claude auth login` opens the browser. To watch it without that, put a
  fake `open` first on its `PATH`.
- A shell started by Claude Code (this one, usually) has `CLAUDECODE` and
  `CLAUDE_CODE_*` set. The app removes them for the `claude` it starts
  (`SESSION_VARIABLES`); do the same by hand with `env -u`.
- In a cargo test `current_exe()` is the test program, not the app, so the
  MCP server the app passes to Claude can't start there. The tests use a
  stand-in `claude` script and check what it was started with. The chat's
  tests (`chat.rs`) use a scripted `Provider` instead, and `chat/steps.rs`
  calls the real tools through `mcp::Server`.
- To try the chat with the real Claude without the window: for one run,
  let `claude_code.rs` take the server's path from an environment variable
  (the built `target/debug/sawmill`) and call `chat::ask` from a throwaway
  test on a copy of a workspace. Put both files back afterwards.
- The adapter talks stream-json both ways: the question is one JSON line
  on stdin, which stays open until the `result` line (Claude Code waits
  for another question until then). A stand-in `claude` script must
  `read -r` a line, never `cat` stdin, or it waits for an end that comes
  after its own answer. To watch a permission request by hand, run it with
  `--permission-prompt-tool stdio` from a small script that answers each
  `control_request` (`can_use_tool`) with a `control_response`. It never
  asks for commands that only look (`date`, `ls`): try one that writes
  (`echo x > file`), nor for reading in its folders (`--add-dir`). A
  folder's writes go without asking by the rule `Edit(//<abs path>/**)`
  (`//` starts an absolute path); pass each rule as its own argument after
  `--allowedTools`, as a folder's name may hold a space.
- `claude --print --resume <session>` continues a session under the same
  id. One it doesn't have prints "No conversation found" and fails; the
  adapter then starts a new one. It sends the system prompt the session
  began with, not the one given now, without `--system-prompt-snapshot off`.
- Answers in the making each have a place (`AiState::begin(what)`): every
  chat its own (`chat_stop` stops it), the writing commands and "Try it"
  share `ai::ONCE` (`ai_stop`). In the window they live in `answers`
  (ChatPanel.tsx), not in the panel's state, so they outlast a remount
  (the panel is keyed by workspace).
- Mounting ChatPanel alone needs `WorkspaceContext` set and an alias for
  `@tauri-apps/api` too, and `<Dialogs />` beside it to see its questions.
  Alias only what the scratch file imports itself: the app's files find
  their own packages, and a pattern such as `micromark*` also catches the
  editor package's `micromark-util-*`, which then don't load. The page
  icons plugin (`icons.vite.ts`) needs the scratch config to be a `.ts`.
- To look at a part of the window that calls the Rust side (Settings › AI),
  mount it alone as under "Testing the editor" with `mockIPC` from
  `@tauri-apps/api/mocks`. A `Channel` argument arrives as the object: call
  its `onmessage`. `setUpTheme` needs a real window: set
  `document.documentElement.dataset.theme` instead.
- The whole window mounts the same way, to walk through the panes and
  the two modes: `<App />` with `<Dialogs />`, `mockWindows("main")`, and
  `mockIPC(handler, { shouldMockEvents: true })` answering
  `open_workspaces`, `list_pages`, `list_folders`, `read_page`, `project_list`,
  `project_read`, `inbox_list`, `chat_list`, `chat_read` and
  `ai_providers`, with null for the rest.
- What the main pane holds is one `Place` (`main` in `useMainPlace`,
  mainPlace.ts), and the conversation filling it is where the conversation
  is (`chatPlace`); the mode follows from the two. An opener (`mainMoves`)
  changes them, and what the switch between the modes asks for
  (`withNext`), in one step (`afterSave`): what's left for an effect gives
  a render in between, in the old mode, and what a mode remembers as it's
  left (`useLeft`) is read from the last render in that mode.
- A provider asked without the workspace's tools (`Request::tools` false,
  as the writing commands do) starts no MCP server, so the real `claude`
  can be tried from a throwaway cargo test as it is: call
  `ai::writing::write` with `claude_code::CLAUDE`, with the session
  variables removed (`env -u CLAUDECODE ... cargo test`).

## Testing the editor

- `test/dragging.test.ts` drops every block at every offered place on
  random pages (`test/randomPages.ts`, fast-check) and checks content,
  nesting, save-and-reopen and undo. For a deeper search before merging
  editor changes: `RUNS=3000 npx vitest run test/dragging.test.ts </dev/null`.
- `test/keyboard.test.ts` does the same for random sequences of keys, "turn
  into" and typing: valid page, text kept, save-and-reopen, undo all.
  `RUNS=3000` works there too; run it a few times, as each run has a new seed.
- When either finds a bug, fast-check prints a small Markdown page (and the
  steps): fix it, then add that case as an example test next to the
  feature's other tests.
- jsdom has no layout. What needs it (what's painted, where things are
  while dragging) has browser tests in `packages/editor/browser/`: WebKit,
  the app's engine, driven by `playwright-core` (a dev dependency) against
  the demo. `npm run test:browser` runs them (first time:
  `npx playwright-core install webkit`); CI runs them too. Add a case there
  when an editor change depends on layout or painting and you'd otherwise
  check it by hand: `harness.ts` opens any Markdown in the demo, finds
  lines, drags by the grip, reads the saved page and the colours painted in
  a rectangle. Measure from the page (a line's box), never fixed pixels:
  CI's Linux fonts differ. To check a test catches the bug, break the fix
  for a run.
- For a look by hand (menu placement, screenshots), drive the demo
  (`npx vite demo --port 5191` in `packages/editor`) with a scratchpad
  script importing `playwright-core` from `packages/editor/node_modules`.
  The demo's AI is a pretend one (capitals, a word at a time; "Ask AI…"
  with "fail" fails), which is enough to look at the writing commands.
  Menus open with a 120 ms animation: wait for it before a screenshot.
  Keep placement logic in pure functions (`placement.ts`) so it can be
  unit-tested.
- The desktop app has no browser mock, so to try one of its components
  (drag and drop, layout) mount it alone: a scratchpad `index.html` +
  `main.tsx` importing it and `app.css` by absolute path, served with
  `npx vite <dir> --config <dir>/vite.config.mjs` run from `apps/desktop`;
  that config imports `@vitejs/plugin-react` from `apps/desktop/node_modules`
  by path (its `dist/index.js`: the folder alone doesn't resolve), aliases
  `react`, `react-dom` and `lucide-react` there, and sets
  `server.fs.strict: false`. Pick a port nothing listens on (`lsof -nP
  -iTCP:<port> -sTCP:LISTEN`): another session's server answers with a 404
  that looks like yours. A component that shows an agent's or a
  workspace's icon builds a file address through Tauri: give the page
  `window.__TAURI_INTERNALS__ = { convertFileSrc: (p) => p }` in a script
  before the module. The first load reloads once while Vite
  optimizes dependencies: load again if `evaluate` says the context was
  destroyed.
- The window's columns (`.layout`) slide for 220 ms when a panel's width
  changes: in a browser check, wait for that before measuring a panel, or
  it reads the old width.
- The editor's menu rules (`.page-menu`, `.page-menu button`) are in
  styles/menus.css, after the page's own: a rule for one menu with the same
  specificity in an earlier file, or above them, loses: give it more (`.page-menu.page-ai-menu`) or put it after.
  A menu with a submenu beside it needs `overflow: visible`, or its
  `overflow-y: auto` cuts the submenu off. In a browser check, test that
  `elementFromPoint` at a menu's middle is the menu, not just its box.
- In the app the page scrolls in `.main-scroll`, under the title bar, so
  a menu kept inside the window can still be cut off: place against
  `visibleArea` (placement.ts), which `useMenuPlacement` does. The editor
  demo has no such layout; to see the app's, mount the editor in a
  `.titlebar` + `.main-scroll` frame with app.css (and `mockIPC` for the
  AI), as under "Testing the editor".
- Menus scroll their active row with `showRow` (placement.ts), never
  `scrollIntoView`: that also scrolls the page, which moves the menu away
  from where it was just placed. And a `DOMRect`'s fields are getters, so
  `{ ...rect }` copies nothing.
- Milkdown writes an empty paragraph as `<br />`, an HTML block that runs
  until a blank line. An empty item's line is written that way too (a bare
  `-` under a line reads as a heading underline, and `- [ ]` as text), so
  what's nested under it needs a blank line before it (lists.ts).
