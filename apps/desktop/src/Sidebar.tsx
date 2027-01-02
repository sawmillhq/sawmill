import { CircleArrowUp, CircleCheck, Inbox, Library, ListChecks, Search, Settings, Sparkles, SquarePen, SquareTerminal, Trash2 } from "lucide-react";
import { type DOMAttributes, type ReactNode, useMemo, useState } from "react";
import { type Who, whoName } from "./activity.ts";
import { type WorkActions, ProjectWork } from "./ProjectWork.tsx";
import { entryState } from "./projectWork.ts";
import type { WorkEntry } from "./allWork.ts";
import { downloadShare, progressText, showUpdate, useAppUpdate } from "./appUpdates.ts";
import { ASSISTANT } from "./chat.ts";
import { type ProjectSummary, type FolderInfo, type PageSummary, type SyncStatus, type WorkspaceEntry, type WorkspaceInfo, failed, workspaceApi } from "./api.ts";
import { Favorites } from "./Favorites.tsx";
import { type Favorite, favoritesOf } from "./favorites.ts";
import type { Mode } from "./modes.ts";
import type { PageMove } from "./pageMoves.ts";
import { PageTree } from "./PageTree.tsx";
import { Resizer } from "./Resizer.tsx";
import { SHORTCUTS, keysLabel, tip } from "./shortcuts.ts";
import { SIDEBAR_WIDTH } from "./sidebarLayout.ts";
import { type WorkspaceSync, SyncStatusBar } from "./SyncStatusBar.tsx";
import { SidebarTitleBar } from "./TitleBar.tsx";
import { WorkspaceSwitch } from "./WorkspaceSwitch.tsx";

interface SidebarProps {
  /** The mode of what the main pane holds: which of the two lists shows (modes.ts). */
  mode: Mode;
  /** To where the other mode was left. */
  onMode: (mode: Mode) => void;
  /** Every workspace on this device, in order; open ones have `info`. */
  workspaces: WorkspaceEntry[];
  /** The workspace the window shows: the sidebar lists only its own. */
  current: WorkspaceInfo;
  /** How many Inbox items each open workspace has for the person, by its folder, for the switch. */
  inboxCounts: Record<string, number>;
  /** Show another workspace in the window. */
  onSwitch: (path: string) => void;
  /** The workspace's pages, its projects' skills among them. */
  pages: PageSummary[];
  /** Its folders of pages, in order. */
  folders: FolderInfo[];
  /** Its folders changed: list them and its pages again. */
  onFoldersChanged: () => void;
  /** Its sync status. */
  status: SyncStatus | null;
  /** The open page. */
  selected: string | null;
  /** This person's favorite pages, of both modes (favoritesOf). */
  favorites: Favorite[];
  /** The workspace's projects. */
  projects: ProjectSummary[];
  /** The project whose page is open. */
  openProject: string | null;
  onSelectProject: (id: string) => void;
  /** Start a favorite skill: a new chat with its agent, filling the window. */
  onRunSkill: (project: string, skill: PageSummary) => void;
  /** Make a new project. */
  onNewProject: () => void;
  /** How many items the Inbox holds. */
  inboxCount: number;
  /** The Inbox is what's open. */
  inboxOpen: boolean;
  onOpenInbox: () => void;
  /** The workspace's tasks and its chats of none (allWork.ts): what isn't done is listed under its project. */
  work: WorkEntry[];
  /** Which of them is in the main pane: a task's id, or a chat's. */
  openWork: string | null;
  /** What a row of work does, from a click or its menu. */
  workActions: WorkActions;
  /** "Done", everything that is: whether it's what's open, and opening it. */
  done: { open: boolean; onOpen: () => void };
  /** Who a new chat is with (null: Sawyer). */
  talkedToLast: Who | null;
  /** A new chat with `who`; null: with whoever was talked to last. */
  onNewChat: (who: Who | null) => void;
  /** The folders whose pages are hidden, by id. */
  collapsed: Set<string>;
  /** Hide or show a folder's pages. */
  onToggleFolder: (folder: string) => void;
  onSelect: (id: string) => void;
  /** A new page, under `parent` or at the top of `folder` (without either, of the first folder). */
  onCreate: (parent: string | null, folder?: string) => void;
  /** "+" by a folder or a page: asks what to add there. */
  onAdd: (parent: string | null, folder?: string) => void;
  /** Move a page dragged in Library's tree. */
  onMove: (id: string, move: PageMove) => void;
  /** Import Markdown files and folders as pages. */
  onImport: (sources: string[]) => void;
  onWorkspaceChange: (w: WorkspaceInfo) => void;
  /** Saves the open page, makes the change, then lists the workspaces again. */
  onWorkspacesChange: (change: () => Promise<unknown>) => Promise<void>;
  onAddWorkspace: () => void;
  onError: (message: string) => void;
  /** Settings, on a section when one is given. */
  onOpenSettings: (section?: "workspace") => void;
  onSearch: () => void;
  /** For opening a row in a new tab (NewTabMenu.tsx). */
  rowEvents: Pick<DOMAttributes<HTMLElement>, "onPointerDownCapture" | "onContextMenu">;
  /** What was deleted, to restore or delete forever. */
  onOpenTrash: () => void;
  width: number;
  hidden: boolean;
  onResize: (width: number) => void;
  /** Set when the developer panel is available. */
  onOpenDevPanel?: () => void;
  /** A newer version installed in the background, waiting for a restart. */
  /** The running version, when its release notes are still unseen. */
  newNotes: string | null;
  onShowWhatsNew: () => void;
}

/**
 * The switch between the two modes, as two tabs with the Inbox's count on Work
 * while Library shows. A bar under the selected tab slides to the other one.
 */
function ModeSwitch({ mode, inboxCount, onMode }: { mode: Mode; inboxCount: number; onMode: (mode: Mode) => void }) {
  const segment = (value: Mode, icon: ReactNode, label: string, title: string, count = 0) => (
    <button
      role="radio"
      aria-checked={mode === value}
      aria-label={count ? `${label}, ${count} in the Inbox` : label}
      className={`mode-tab ${value}` + (mode === value ? " selected" : "")}
      title={title}
      onClick={() => onMode(value)}
    >
      {icon}
      {label}
      {count > 0 && <span className="sidebar-count">{count}</span>}
    </button>
  );
  return (
    <div className={`mode-switch ${mode}`} role="radiogroup" aria-label="What the sidebar lists">
      {segment(
        "work",
        <ListChecks size={14} aria-hidden />,
        "Work",
        "The Inbox, your conversations and your projects",
        mode === "work" ? 0 : inboxCount,
      )}
      {segment("library", <Library size={14} aria-hidden />, "Library", "The workspace's pages")}
      <span className="mode-switch-bar" aria-hidden />
    </div>
  );
}

/**
 * Search and the switch between the two modes
 * (product-design.md, "Two modes"); then Work's list (a new chat, the Inbox,
 * the favorite skills, the projects with their work under them, and "Done") or Library's (the favorites and the
 * workspace's folders with their page trees); at the bottom the Trash, then
 * one row: the workspace the window shows with the switch to another
 * (WorkspaceSwitch.tsx), its sync as an icon, and the app's buttons. Both lists stay in the page, so each keeps what is folded and
 * how far it's scrolled while the other shows.
 */
export function Sidebar(props: SidebarProps) {
  const { workspaces, current, pages, selected, mode } = props;
  const path = current.path;
  // Library's trees leave out the projects' skills, which are on their project's page, and the tasks, under their project in Work.
  const library = useMemo(() => pages.filter((p) => !p.project && p.kind !== "task"), [pages]);
  // A new folder's name is being typed.
  const [naming, setNaming] = useState(false);
  const newFolder = (name: string | null) => {
    setNaming(false);
    if (!name) return;
    workspaceApi(path)
      .folders.create(name)
      .catch((e) => props.onError(failed("make the folder", e)))
      .finally(props.onFoldersChanged);
  };
  const reorderFolders = (order: string[]) =>
    void workspaceApi(path)
      .folders.reorder(order)
      .catch((e) => props.onError(failed("keep the folders in that order", e)))
      .finally(props.onFoldersChanged);
  const open: WorkspaceSync[] = [{ workspace: current, status: props.status }];
  // What was done since the person last looked at it: "Done" says how many.
  const doneUnseen = props.work.filter((entry) => entry.done && entryState(entry) === "finished").length;
  return (
    // Hidden, it stays in the page (so it can slide closed and open) but
    // can't be clicked or tabbed into.
    // The system's menu (Look Up, Inspect Element) has nothing for the sidebar's
    // rows; theirs open on a right-click, and a row without one offers to open
    // in a new tab (NewTabMenu.tsx). A text field keeps it, for copy and paste.
    <aside
      className={`sidebar ${mode}`}
      inert={props.hidden}
      aria-hidden={props.hidden || undefined}
      onPointerDownCapture={props.rowEvents.onPointerDownCapture}
      onContextMenu={(e) => {
        props.rowEvents.onContextMenu?.(e);
        if (!(e.target as HTMLElement).closest("input, textarea")) e.preventDefault();
      }}
    >
      <div className="sidebar-clip">
        <div className="sidebar-content" style={{ width: props.width }}>
          <SidebarTitleBar />
          <button className="sidebar-row" title={tip("Search", "search")} onClick={props.onSearch}>
            <Search size={16} aria-hidden />
            <span>Search</span>
            <kbd>{keysLabel(SHORTCUTS.search.keys)}</kbd>
          </button>
          <ModeSwitch mode={mode} inboxCount={props.inboxCount} onMode={props.onMode} />
          {/* The two lists side by side; the one that shows slides into view. */}
          <div className={`sidebar-modes ${mode}`}>
            <div className="sidebar-mode" inert={mode !== "work"} aria-hidden={mode !== "work" || undefined}>
              <button
                className="button sidebar-new-chat"
                title={tip(`A new conversation, with ${props.talkedToLast ? whoName(props.projects, props.talkedToLast) : ASSISTANT}`, "newChat")}
                onClick={() => props.onNewChat(null)}
              >
                <SquarePen size={15} aria-hidden />
                <span>New chat</span>
              </button>
              <button
                className={"sidebar-row" + (props.inboxOpen ? " selected" : "")}
                data-tab
                title="What your agents have for you"
                aria-current={props.inboxOpen ? "page" : undefined}
                onClick={props.onOpenInbox}
              >
                <Inbox size={16} aria-hidden />
                <span>Inbox</span>
                {props.inboxCount > 0 && (
                  <span className="sidebar-count" aria-label={`${props.inboxCount} to look at`}>
                    {props.inboxCount}
                  </span>
                )}
              </button>
              <nav className="tree" aria-label="Favorites, and projects with their work">
                <Favorites
                  mode="work"
                  favorites={favoritesOf(props.favorites, "work")}
                  selected={selected}
                  onSelect={props.onSelect}
                  onRun={props.onRunSkill}
                />
                <ProjectWork
                  workspace={current}
                  projects={props.projects}
                  pages={pages}
                  work={props.work}
                  openProject={props.openProject}
                  openWork={props.openWork}
                  onSelect={props.onSelectProject}
                  onNew={props.onNewProject}
                  onChat={(project) => props.onNewChat({ agent: project })}
                  actions={props.workActions}
                />
              </nav>
              {/* Under the list, whatever it's scrolled to: everything that's done, whoever it was with. */}
              <button
                className={"sidebar-row sidebar-done" + (props.done.open ? " selected" : "")}
                data-tab
                title="The tasks and chats that are done"
                aria-current={props.done.open ? "page" : undefined}
                onClick={props.done.onOpen}
              >
                <CircleCheck size={16} aria-hidden />
                <span>Done</span>
                {doneUnseen > 0 && (
                  <span className="sidebar-count" aria-label={`${doneUnseen} done since you last looked`}>
                    {doneUnseen}
                  </span>
                )}
              </button>
            </div>
            <div className="sidebar-mode" inert={mode !== "library"} aria-hidden={mode !== "library" || undefined}>
              {/* The favorites are in the list that scrolls, above the folders. */}
              <nav className="tree" aria-label="Favorites and folders">
                <Favorites mode="library" favorites={favoritesOf(props.favorites, "library")} selected={selected} onSelect={props.onSelect} />
                <PageTree
                  pages={library}
                  folders={props.folders}
                  selected={selected}
                  closedFolders={props.collapsed}
                  naming={naming}
                  onSelect={props.onSelect}
                  onCreate={(parent) => props.onAdd(parent)}
                  onNewPage={(folder) => props.onCreate(null, folder)}
                  onMove={props.onMove}
                  onToggleFolder={props.onToggleFolder}
                  onNamed={newFolder}
                  onNewFolder={() => setNaming(true)}
                  folderActions={{
                    add: (folder) => {
                      if (props.collapsed.has(folder)) props.onToggleFolder(folder);
                      props.onAdd(null, folder);
                    },
                    changed: props.onFoldersChanged,
                    reorder: reorderFolders,
                    onError: props.onError,
                  }}
                />
              </nav>
            </div>
          </div>
          {/* Under either mode: deleted chats are in it, as well as pages. */}
          <button className="sidebar-row sidebar-footer-row" title="What was deleted, to restore" onClick={props.onOpenTrash}>
            <Trash2 size={16} aria-hidden />
            <span>Trash</span>
          </button>
          {/* The workspace, how its sync stands and the app's own buttons, in one row at the bottom. */}
          <div className="sidebar-footer">
            <WorkspaceSwitch
              info={current}
              workspaces={workspaces}
              inboxCounts={props.inboxCounts}
              onSwitch={props.onSwitch}
              onAddWorkspace={props.onAddWorkspace}
              onImport={props.onImport}
              onRenamed={props.onWorkspaceChange}
              onOpenSettings={() => props.onOpenSettings("workspace")}
              onWorkspacesChange={props.onWorkspacesChange}
              onError={props.onError}
            />
            <SyncStatusBar
              workspaces={open}
              current={path}
              onWorkspaceChange={props.onWorkspaceChange}
              onWorkspacesChange={props.onWorkspacesChange}
              onOpenSettings={() => props.onOpenSettings("workspace")}
            />
            <UpdateButton />
            {props.newNotes && (
              <button
                className="icon-button notice"
                title={`What's new in version ${props.newNotes}`}
                aria-label="What's new"
                onClick={props.onShowWhatsNew}
              >
                <Sparkles size={15} />
              </button>
            )}
            <button
              className="icon-button"
              title={tip("Settings", "openSettings")}
              aria-label="Settings"
              onClick={() => props.onOpenSettings()}
            >
              <Settings size={15} />
            </button>
            {props.onOpenDevPanel && (
              <button
                className="icon-button"
                title={tip("Developer panel", "toggleDevPanel")}
                aria-label="Developer panel"
                onClick={props.onOpenDevPanel}
              >
                <SquareTerminal size={15} />
              </button>
            )}
          </div>
        </div>
      </div>
      <Resizer
        edge="right"
        label="Resize the sidebar"
        width={props.width}
        limits={SIDEBAR_WIDTH}
        onResize={props.onResize}
      />
    </aside>
  );
}

/** A newer version: shows its download, and opens what's new in it. */
function UpdateButton() {
  const update = useAppUpdate();
  if (!update) return null;
  const { version, status } = update;
  const busy = status.state === "downloading" || status.state === "installing";
  const title =
    status.state === "ready"
      ? `Version ${version} is installed: restart to use it`
      : status.state === "failed"
        ? `Version ${version} couldn't be downloaded: try again`
        : busy
          ? `Version ${version}: ${progressText(status)}`
          : `Version ${version} is available: see what's new`;
  return (
    <button className="icon-button notice" title={title} aria-label={title} onClick={() => showUpdate()}>
      {busy ? <ProgressRing share={downloadShare(status)} /> : <CircleArrowUp size={15} />}
    </button>
  );
}

/** A circle that fills as the download goes; a turning arc while its size isn't known. */
function ProgressRing({ share }: { share: number | null }) {
  const r = 6;
  const around = 2 * Math.PI * r;
  return (
    <svg width={15} height={15} viewBox="0 0 15 15" aria-hidden className={`progress-ring${share === null ? " turning" : ""}`}>
      <circle cx={7.5} cy={7.5} r={r} className="progress-ring-track" />
      <circle
        cx={7.5}
        cy={7.5}
        r={r}
        className="progress-ring-done"
        strokeDasharray={around}
        strokeDashoffset={around * (1 - (share ?? 0.25))}
      />
    </svg>
  );
}
