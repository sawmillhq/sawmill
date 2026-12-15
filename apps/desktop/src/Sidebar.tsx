import { CalendarClock, CircleArrowUp, Inbox, Library, ListChecks, Plus, Search, Settings, Sparkles, SquarePen, SquareTerminal, Trash2 } from "lucide-react";
import { type DOMAttributes, type ReactNode, useMemo, useState } from "react";
import { ActivityList } from "./Activity.tsx";
import { type ActivityRow, type Who, whoName } from "./activity.ts";
import { AgentList } from "./AgentList.tsx";
import { downloadShare, progressText, showUpdate, useAppUpdate } from "./appUpdates.ts";
import { ASSISTANT } from "./chat.ts";
import { type AgentSummary, type FolderInfo, type PageSummary, type SyncStatus, type WorkspaceEntry, type WorkspaceInfo, failed, spaceApi } from "./api.ts";
import { Favorites } from "./Favorites.tsx";
import type { Favorite } from "./favorites.ts";
import type { Mode } from "./modes.ts";
import type { PageMove } from "./pageMoves.ts";
import { PageTree } from "./PageTree.tsx";
import { Resizer } from "./Resizer.tsx";
import { SHORTCUTS, keysLabel, tip } from "./shortcuts.ts";
import { SIDEBAR_WIDTH } from "./sidebarLayout.ts";
import { SpaceContext } from "./space.ts";
import { type SpaceSync, SyncStatusBar, syncTrouble } from "./SyncStatusBar.tsx";
import { SidebarTitleBar } from "./TitleBar.tsx";
import { WorkspaceSwitch } from "./WorkspaceSwitch.tsx";

interface SidebarProps {
  /** The mode of what the main pane holds: which of the two lists shows (modes.ts). */
  mode: Mode;
  /** To where the other mode was left. */
  onMode: (mode: Mode) => void;
  /** Every space on this device, in order; open ones have `info`. */
  spaces: WorkspaceEntry[];
  /** The space the window shows: the sidebar lists only its own. */
  current: WorkspaceInfo;
  /** How many Inbox items each open space has for the person, by its folder, for the switch. */
  inboxCounts: Record<string, number>;
  /** Show another space in the window. */
  onSwitch: (path: string) => void;
  /** Each open space's pages, by its folder; its agents' skills too. */
  pages: Record<string, PageSummary[]>;
  /** Each open space's folders of pages, in order. */
  folders: Record<string, FolderInfo[]>;
  /** A space's folders changed: list them and its pages again. */
  onFoldersChanged: (space: string) => void;
  /** Each open space's sync status, by its folder. */
  statuses: Record<string, SyncStatus | null>;
  /** The open page (an agent's skill, or a page under one, too). */
  selected: { space: string; page: string } | null;
  /** This person's favorite pages, from every open space. */
  favorites: Favorite[];
  /** Each open space's agents, by its folder. */
  agents: Record<string, AgentSummary[]>;
  /** The agent whose page is open. */
  openAgent: { space: string; agent: string } | null;
  onSelectAgent: (space: string, id: string) => void;
  /** Make a skill of `agent`, or with `parent` a page under one of its skills or their pages. */
  onNewSkill: (space: string, agent: string, parent?: string) => void;
  /** Start a skill: a new chat with its agent, filling the window. */
  onRunSkill: (space: string, agent: string, skill: PageSummary) => void;
  /** Make a new agent that lives in `space`. */
  onNewAgent: (space: string) => void;
  /** How many items the Inbox holds. */
  inboxCount: number;
  /** The Inbox is what's open. */
  inboxOpen: boolean;
  onOpenInbox: () => void;
  /** "Scheduled", every skill that starts by itself, is what's open; and opening it, or "New schedule". */
  scheduled: { open: boolean; onOpen: () => void; onNew: () => void };
  /** Every space's conversations, those that wait for the person first (activity.ts). */
  activity: ActivityRow[];
  /** The conversation that fills the main pane. */
  showingChat: { space: string; chat: string } | null;
  /** The task open in the main pane. */
  openTask: { space: string; task: string } | null | undefined;
  /** A conversation, filling the main pane, or a task. */
  onOpenChat: (row: ActivityRow) => void;
  /** The Activity view, with every conversation, is what's open. */
  activityOpen: boolean;
  onOpenActivity: () => void;
  /** "Done tasks", the tasks that left Activity: how many, whether it's what's open, and opening it. */
  done: { count: number; open: boolean; onOpen: () => void };
  /** Who a new chat is with (null: Sawyer). */
  talkedToLast: Who | null;
  /** A new chat with `who`; null: with whoever was talked to last. */
  onNewChat: (who: Who | null) => void;
  /** The folders whose pages are hidden, by id. */
  collapsed: Set<string>;
  /** Hide or show a folder's pages. */
  onToggleFolder: (folder: string) => void;
  onSelect: (space: string, id: string) => void;
  /** A new page, under `parent` or at the top of `folder` (without either, of the first folder). */
  onCreate: (space: string, parent: string | null, folder?: string) => void;
  /** "+" by a folder or a page: asks what to add there. */
  onAdd: (space: string, parent: string | null, folder?: string) => void;
  /** Move a page dragged in a space's tree. */
  onMove: (space: string, id: string, move: PageMove) => void;
  /** Import Markdown files and folders as pages. */
  onImport: (space: string, sources: string[]) => void;
  onWorkspaceChange: (w: WorkspaceInfo) => void;
  /** Saves the open page, makes the change, then lists the workspaces again. */
  onSpacesChange: (change: () => Promise<unknown>) => Promise<void>;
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

/** The switch between the two modes, with the Inbox's count on Work while Library shows. */
function ModeSwitch({ mode, inboxCount, onMode }: { mode: Mode; inboxCount: number; onMode: (mode: Mode) => void }) {
  const segment = (value: Mode, icon: ReactNode, label: string, title: string, count = 0) => (
    <button
      role="radio"
      aria-checked={mode === value}
      aria-label={count ? `${label}, ${count} in the Inbox` : label}
      className={`segment ${value}` + (mode === value ? " selected" : "")}
      title={title}
      onClick={() => onMode(value)}
    >
      {icon}
      {label}
      {count > 0 && <span className="sidebar-count">{count}</span>}
    </button>
  );
  return (
    <div className="segmented words mode-switch" role="radiogroup" aria-label="What the sidebar lists">
      {segment(
        "work",
        <ListChecks size={14} aria-hidden />,
        "Work",
        "The Inbox, your conversations and your agents",
        mode === "work" ? 0 : inboxCount,
      )}
      {segment("library", <Library size={14} aria-hidden />, "Library", "The workspace's pages")}
    </div>
  );
}

/**
 * Search and the switch between the two modes
 * (product-design.md, "Two modes"); then Work's list (the Inbox, Activity
 * with its new chat, and the agents) or Library's (the favorites and the
 * workspace's folders with their page trees); at the bottom the Trash, then
 * the workspace the window shows with the switch to another
 * (WorkspaceSwitch.tsx) above its sync line. Both lists stay in the page, so each keeps what is folded and
 * how far it's scrolled while the other shows.
 */
export function Sidebar(props: SidebarProps) {
  const { spaces, current, pages, statuses, selected, mode } = props;
  const path = current.path;
  // Library's trees leave out the agents' skills, which are under their agent in Work, and the tasks, in Activity.
  const library = useMemo(
    () => Object.fromEntries(Object.entries(pages).map(([path, list]) => [path, list.filter((p) => !p.agent && p.kind !== "task")])),
    [pages],
  );
  // A new folder's name is being typed.
  const [naming, setNaming] = useState(false);
  const newFolder = (name: string | null) => {
    setNaming(false);
    if (!name) return;
    spaceApi(path)
      .folders.create(name)
      .catch((e) => props.onError(failed("make the folder", e)))
      .finally(() => props.onFoldersChanged(path));
  };
  const reorderFolders = (order: string[]) =>
    void spaceApi(path)
      .folders.reorder(order)
      .catch((e) => props.onError(failed("keep the folders in that order", e)))
      .finally(() => props.onFoldersChanged(path));
  const status = statuses[path] ?? null;
  const open: SpaceSync[] = [{ workspace: current, status }];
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
          <div className="sidebar-mode" hidden={mode !== "work"}>
            <button
              className="button sidebar-new-chat"
              title={tip(`A new conversation, with ${props.talkedToLast ? whoName(props.agents, props.talkedToLast) : ASSISTANT}`, "newChat")}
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
            <div className={"sidebar-split" + (props.scheduled.open ? " selected" : "")}>
              <button
                className="sidebar-row"
                data-tab
                title="Every skill that starts by itself"
                aria-current={props.scheduled.open ? "page" : undefined}
                onClick={props.scheduled.onOpen}
              >
                <CalendarClock size={16} aria-hidden />
                <span>Scheduled</span>
              </button>
              <button className="icon-button" title="New schedule" aria-label="New schedule" onClick={props.scheduled.onNew}>
                <Plus size={14} />
              </button>
            </div>
            <nav className="tree" aria-label="Activity and agents">
              <ActivityList
                rows={props.activity}
                agents={props.agents}
                spaceName={() => undefined}
                showing={props.showingChat}
                openTask={props.openTask}
                allOpen={props.activityOpen}
                onOpen={props.onOpenChat}
                onOpenAll={props.onOpenActivity}
                done={props.done}
              />
              {open.length > 0 && (
                <AgentList
                  spaces={[current]}
                  agents={props.agents}
                  pages={pages}
                  open={props.openAgent}
                  selected={selected}
                  onSelect={props.onSelectAgent}
                  onOpenPage={props.onSelect}
                  onNewSkill={props.onNewSkill}
                  onRun={props.onRunSkill}
                  onNew={props.onNewAgent}
                  onChat={(space, agent) => props.onNewChat({ space, agent })}
                  onMove={props.onMove}
                />
              )}
            </nav>
          </div>
          <div className="sidebar-mode" hidden={mode !== "library"}>
            {/* The favorites are in the list that scrolls, above the folders. */}
            <nav className="tree" aria-label="Favorites and folders">
              <Favorites favorites={props.favorites} selected={selected} several={false} onSelect={props.onSelect} />
              <SpaceContext.Provider value={path}>
                <PageTree
                  pages={library[path] ?? []}
                  folders={props.folders[path] ?? []}
                  selected={selected?.space === path ? selected.page : null}
                  closedFolders={props.collapsed}
                  naming={naming}
                  onSelect={(id) => props.onSelect(path, id)}
                  onCreate={(parent) => props.onAdd(path, parent)}
                  onNewPage={(folder) => props.onCreate(path, null, folder)}
                  onMove={(id, move) => props.onMove(path, id, move)}
                  onToggleFolder={props.onToggleFolder}
                  onNamed={newFolder}
                  folderActions={{
                    add: (folder) => {
                      if (props.collapsed.has(folder)) props.onToggleFolder(folder);
                      props.onAdd(path, null, folder);
                    },
                    changed: () => props.onFoldersChanged(path),
                    reorder: reorderFolders,
                    onError: props.onError,
                  }}
                />
              </SpaceContext.Provider>
            </nav>
          </div>
          {/* Under either mode: deleted chats are in it, as well as pages. */}
          <button className="sidebar-row" title="What was deleted, to restore" onClick={props.onOpenTrash}>
            <Trash2 size={16} aria-hidden />
            <span>Trash</span>
          </button>
          {/* The workspace and how its sync stands, together at the bottom. */}
          <div className="sidebar-bottom">
            <WorkspaceSwitch
              info={current}
              spaces={spaces}
              inboxCounts={props.inboxCounts}
              trouble={syncTrouble(current, status) ? "This workspace's changes aren't reaching your other devices" : null}
              onSwitch={props.onSwitch}
              onAddWorkspace={props.onAddWorkspace}
              onNewFolder={() => {
                props.onMode("library");
                setNaming(true);
              }}
              onImport={(sources) => props.onImport(path, sources)}
              onRenamed={props.onWorkspaceChange}
              onOpenSettings={() => props.onOpenSettings("workspace")}
              onSpacesChange={props.onSpacesChange}
              onError={props.onError}
            />
            <div className="sidebar-footer">
              {open.length > 0 && (
                <SyncStatusBar
                  spaces={open}
                  current={path}
                  onWorkspaceChange={props.onWorkspaceChange}
                  onSpacesChange={props.onSpacesChange}
                  onOpenSettings={() => props.onOpenSettings("workspace")}
                />
              )}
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
