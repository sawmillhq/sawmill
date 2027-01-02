// The window's view of one workspace (product-design.md, "One workspace in
// a window"): the sidebar, the main pane with its tabs, the side pane and
// the conversation, and what they do.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type ActivityRow, type Who, activity, seenChats, taskChats, talkedToLast } from "./activity.ts";
import { useAddPage } from "./AddPageDialog.tsx";
import type { WorkActions } from "./ProjectWork.tsx";
import { type WorkEntry, allWork } from "./allWork.ts";
import { useAppUpdates } from "./appUpdates.ts";
import { type ProjectSummary, type ChatSummary, type FolderInfo, type InboxItem, type PageSummary, type TaskSummary, type WorkspaceEntry, type WorkspaceInfo, api, errorText, events, workspaceApi } from "./api.ts";
import { useAppMenu } from "./appMenu.ts";
import { projectActions, projectRemoval } from "./projectRemoval.ts";
import { ProjectPage, type ProjectPageHandle } from "./ProjectPage.tsx";
import { useFilesPane } from "./projectFiles.ts";
import { FilesPane } from "./FilesPane.tsx";
import { AskButton, ChatPanel, useAnswers } from "./ChatPanel.tsx";
import { NEW_PROJECT } from "./chat.ts";
import { chatDone } from "./chatDone.ts";
import { chatRemoval } from "./chatRemoval.ts";
import { DoneView } from "./DoneView.tsx";
import { DevPanel, useDevPanel } from "./DevPanel.tsx";
import { favoritePages } from "./favorites.ts";
import type { Place } from "./history.ts";
import { type ItemRef, chatOf, lastUpdatedFirst, needsYou, sameItem } from "./inbox.ts";
import { useInboxAnswers } from "./inboxAnswers.ts";
import { InboxView } from "./InboxView.tsx";
import { useNewTabMenu } from "./NewTabMenu.tsx";
import { log } from "./devlog.ts";
import { mainMoves, useMainPlace, withChat } from "./mainPlace.ts";
import type { Linkable } from "./pageLinks.tsx";
import { usePageDisplay } from "./pageDisplay.ts";
import { NoPage, PageView, type PageViewHandle } from "./PageView.tsx";
import { chatKey, pageHost } from "./panes.ts";
import { linkTarget } from "./links.ts";
import { type Mode, chatOnReturn, modeOf, pageGoes, useLeft, useSidebarMode } from "./modes.ts";
import { pageBeside, trail } from "./pageTree.ts";
import { chatPlace } from "./preferences.ts";
import { NewTabSearch } from "./Search.tsx";
import type { SearchAction, SearchWorkspace } from "./search.ts";
import { inCodeBlock, useModHeldMark, useShortcuts } from "./shortcuts.ts";
import { Sidebar } from "./Sidebar.tsx";
import { useChatWidth, useSidePageWidth, useSidePaneLayout, useSidebarLayout } from "./sidebarLayout.ts";
import { SendingNote } from "./SendingNote.tsx";
import { SidePage } from "./SidePage.tsx";
import { useSidePage } from "./sidePane.ts";
import { runQuestion, useSchedules } from "./schedules.ts";
import { useBadge, useSaveOnLeave, useShownPages } from "./windowEffects.ts";
import { finishTask, reopenTask, startSkill } from "./taskActions.ts";
import { TaskHead } from "./TaskHead.tsx";
import { TABS, TaskTabs } from "./TaskTabs.tsx";
import { useTaskPageBeside } from "./taskPageBeside.ts";
import { useSkillPages } from "./skillPages.tsx";
import { useSlide } from "./slide.ts";
import { WorkspaceContext } from "./workspace.ts";
import { TabBar } from "./TabBar.tsx";
import { placeExists, placeOf, startPlace, useTabs } from "./tabs.ts";
import { workspaceActions } from "./workspaceActions.ts";
import { useWorkspaceLists } from "./workspaceLists.ts";
import { PageRowsContext, WorkspaceProjectMenu, WorkspacePageMenu } from "./pageRows.tsx";
import { PageTitleBar, SidebarToggle } from "./TitleBar.tsx";
import { Welcome } from "./Welcome.tsx";
import { WindowDialogs, useWindowDialogs } from "./WindowDialogs.tsx";
import { useCloseGone, useCollapsedFolders, useKeepPlace, useStartPlace } from "./windowPlace.ts";

// The same empty lists every time, so what depends on them isn't redone.
const NO_PAGES: PageSummary[] = [];
const NO_AGENTS: ProjectSummary[] = [];
const NO_FOLDERS: FolderInfo[] = [];
const NO_CHATS: ChatSummary[] = [];
const NO_TASKS: TaskSummary[] = [];
const NO_ITEMS: InboxItem[] = [];

export function WorkspaceView({
  current,
  workspaces,
  setWorkspaces,
  refresh,
  onAdded,
  onSwitch,
  scheduleAll,
  saveOpen,
  startMode,
  modeNow,
}: {
  /** The workspace the window shows. */
  current: WorkspaceInfo;
  /** Every workspace on this device, in order, for the switch; at least one is open. */
  workspaces: WorkspaceEntry[];
  setWorkspaces: (update: (now: WorkspaceEntry[] | null) => WorkspaceEntry[] | null) => void;
  /** List the workspaces again. */
  refresh: () => Promise<WorkspaceEntry[]>;
  /** A workspace was added (on the welcome screen over this one). */
  onAdded: (w: WorkspaceInfo) => void;
  /** Show another workspace in the window. */
  onSwitch: (path: string) => void;
  /** This window starts the scheduled skills of every open workspace (windows.ts). */
  scheduleAll: boolean;
  /** Set to what saves the open page. */
  saveOpen: { current: () => Promise<void> };
  /** The mode to open in, coming from another workspace; null: as the workspace was left. */
  startMode: Mode | null;
  /** Set to the mode the sidebar shows, for the next workspace switched to. */
  modeNow: { current: Mode | null };
}) {
  // Every open workspace keeps syncing, and its Inbox counts on the switch;
  // the window shows only `current` (product-design.md, "One workspace in a window").
  const all = workspaces.flatMap((s) => (s.info ? [s.info] : []));
  const mainPlace = useMainPlace();
  const { main, setMain, selected, selectedPage, openProject, reveal, chatNow, chatMain, chatUsed, chatPane, chatOpened } = mainPlace;
  const { chatWith, setChatWith, clearChatWith, showingChat, setShowingChat } = mainPlace;
  // The task the conversation showing works on, as the conversation says.
  const [chatTask, setChatTask] = useState<string | null>(null);
  const onShowing = useCallback((chat: string | null, task: string | null) => {
    setShowingChat(chat);
    setChatTask(task);
  }, [setShowingChat]);
  // What the selected tab showed when the workspace was left, which it opens on.
  const [start] = useState(() => startPlace(current.path, startMode));
  // The folders whose pages are hidden in Library.
  const { collapsed, toggle: toggleFolder } = useCollapsedFolders();
  // "Add workspace…": the welcome screen over the window.
  const [adding, setAdding] = useState(false);
  // The open page's title while it's typed, for the title bar.
  const [draftTitle, setDraftTitle] = useState<{ id: string; title: string } | null>(null);
  const sidebar = useSidebarLayout();
  const [error, setErrorState] = useState<string | null>(null);
  const dialogs = useWindowDialogs();
  const { dialog, setDialog, openSettings } = dialogs;
  const chatWidth = useChatWidth();
  const sidePageWidth = useSidePageWidth();
  const setError = useCallback((message: string | null) => {
    if (message) log("error", "ui", `Shown to the user: ${message}`);
    setErrorState(message);
  }, []);
  // Every open workspace's lists, for the switch's Inbox counts and the schedules.
  const allPaths = all.map((w) => w.path).join("\n");
  const { pages, folders, statuses, projects, inboxItems, setInboxItems, chats, tasks, reload, listChats } = useWorkspaceLists(allPaths, setError);
  // What the window shows: the current workspace's lists (undefined until they're read).
  const here = current.path;
  const listedPages = pages[here];
  const listedProjects = projects[here];
  const listedChats = chats[here];
  const shownPages = listedPages ?? NO_PAGES;
  const shownProjects = listedProjects ?? NO_AGENTS;
  const shownChats = listedChats ?? NO_CHATS;
  const shownFolders = folders[here] ?? NO_FOLDERS;
  const shownTasks = tasks[here] ?? NO_TASKS;
  const shownItems = inboxItems[here] ?? NO_ITEMS;
  const reloadHere = useCallback(() => reload(here), [reload, here]);
  const setShownItems = useCallback(
    (update: (now: InboxItem[]) => InboxItem[]) => setInboxItems((now) => ({ ...now, [here]: update(now[here] ?? []) })),
    [setInboxItems, here],
  );
  // This window starts the scheduled skills of every workspace when it's the first (windows.ts).
  useSchedules(scheduleAll ? all : [], projects, pages, setError);
  // What makes a page Work's, so it opens in Work's main pane: the project
  // it belongs to, as its skill or under one, or that it's a task. `list`: a newer page list.
  const workOf = (id: string, list = shownPages) => {
    const found = list.find((p) => p.id === id);
    return found?.project ? { project: found.project } : found?.kind === "task" ? { task: true as const } : null;
  };
  // The place shown in the middle, for back and forward; a page says whose skill it is, or that it's a task.
  const shownPlace: Place | null = chatMain
    ? { kind: "chat", ...(showingChat && { chat: showingChat, agent: shownChats.find((c) => c.id === showingChat)?.agent }) }
    : selected
      ? { ...selected, ...workOf(selected.page) }
      : main;
  // The mode of what the main pane holds: the sidebar lists what it is about (modes.ts).
  const mode = modeOf(shownPlace);
  // A page in the side pane, beside what the main pane holds: a database's
  // row beside its database page in Library, a document beside anything
  // in Work. It lies over a conversation that's in the side pane.
  const side = useSidePage(mode, selectedPage);
  // A project's files beside its page, in developer mode; a page in the side pane lies over them.
  const files = useFilesPane(chatMain ? null : openProject, !!side.shown);
  const { doneItem, held, heldAnswers } = useInboxAnswers(here, shownChats, setShownItems, reloadHere, setError);
  const dev = useDevPanel();
  const devSlide = useSlide<HTMLElement>(dev.open);
  // Who is reading: in a conflict block, their own versions say "You".
  const reader = {
    person: current.person,
    personId: current.personId,
    device: current.device,
    deviceId: current.deviceId,
  };
  // Bumped when files change on disk, so the open page rereads its file.
  const [diskVersion, setDiskVersion] = useState(0);
  const page = useRef<PageViewHandle>(null);
  const projectPage = useRef<ProjectPageHandle>(null);
  const sidePageRef = useRef<PageViewHandle>(null);
  // The workspace's tasks and conversations as rows (activity.ts).
  const writing = useAnswers();
  const seen = useSyncExternalStore(seenChats.subscribe, seenChats.get);
  const activityRows = useMemo(
    () => activity(shownChats, writing, here, seen, { tasks: shownTasks, items: shownItems }),
    [shownChats, writing, here, seen, shownTasks, shownItems],
  );
  // All of it, a task or a conversation of none each, done or not (allWork.ts).
  const work = useMemo(() => allWork(shownTasks, activityRows), [shownTasks, activityRows]);
  // The moves between what the main pane and the conversation show (mainPlace.ts).
  const { showChat, showTask, openTask, fillChat, chatBeside, showNothing, select, selectProject, openInbox, openDone, openBlank } =
    mainMoves(mainPlace, { page, side, tasks: shownTasks, chats: shownChats, rows: activityRows, takeNewTab: () => newTab.take(), inNewTab: () => tabs.inNewTab() });

  /** A workspace's info changed: a rename, a move, who is signed in. */
  const updateInfo = useCallback(
    (w: WorkspaceInfo) =>
      setWorkspaces((now) => now?.map((s) => (s.info?.path === w.path ? { ...s, name: w.name, info: w } : s)) ?? now),
    [setWorkspaces],
  );

  const listed = useStartPlace(here, listedPages, listedProjects, setMain, {
    place: start,
    exists: (place) => stillThere(place),
    show: (place) => void show(place),
  });

  useEffect(() => {
    const unlisten = [
      events.onWorkspaceChanged((workspace) => {
        log("debug", "ui", `Workspace changed on disk: reloading ${workspace}`);
        void reload(workspace);
        if (workspace === here) setDiskVersion((n) => n + 1);
        // Another device may have renamed it.
        void refresh();
      }),
      events.onWorkspaceInfo((w) => {
        log("info", "ui", w.movedTo ? `Moved to ${w.movedTo.label}; not followed yet` : `Kept in ${w.keptIn}`);
        updateInfo(w);
      }),
      // Signing in or out can change who new edits are by.
      events.onAccountChanged(() => void refresh()),
    ];
    return () => unlisten.forEach((u) => void u.then((f) => f()));
  }, [reload, refresh, updateInfo, here]);

  const { newNotes, notesShown } = useAppUpdates();
  const showWhatsNew = () => {
    notesShown();
    setDialog("whatsNew");
  };
  const flush = async () => {
    await Promise.all([page.current?.flush(), sidePageRef.current?.flush()]);
  };
  saveOpen.current = flush;
  useEffect(() => () => void (saveOpen.current = async () => {}), [saveOpen]);

  // An AI agent shows a page of this window's workspace: it may have just made it, so the list first.
  useShownPages((workspace, id) => workspace === here && void reloadHere().then((list) => openPage(id, null, list)));
  useSaveOnLeave(useCallback(() => void page.current?.flush(), []));

  useCloseGone(selectedPage, openProject, { pages: listedPages, projects: listedProjects }, () => setMain(null));
  useKeepPlace(selectedPage, openProject, here);

  const openItem = useCallback((item: ItemRef | null) => void openInbox(item), []);

  // A conversation, filling the window.
  const openChat = (row: ActivityRow) => void fillChat(false, withChat(row));
  const deleteChat = chatRemoval(here, { showing: showingChat, startNew: ({ agent, task }) => setChatWith({ agent, task: task ?? undefined }), listChats: () => listChats(here), setError });
  const setChatDone = chatDone(here, { listChats: () => listChats(here), setError });
  // A row of work, under its project in the sidebar or in "Done": a task where it is now, or a chat of none.
  const openWork = (entry: WorkEntry) => (entry.task ? void select(entry.task.id) : openChat(entry.chat!));
  const workActions: WorkActions = {
    open: openWork,
    openInNewTab: (entry) => newTab.inNewTab(() => openWork(entry)),
    markDone: ({ task, chat, row }) =>
      task
        ? void finishTask(here, task, { items: shownItems.filter((i) => i.task === task.id).length, chats: row?.of?.chats ?? [] }, reloadHere, setError)
        : void setChatDone(chat!.id, true),
    remove: (chat) => void deleteChat(chat),
  };
  const reopenWork = ({ task, chat }: WorkEntry) => (task ? reopenTask(here, task.id, reloadHere, setError) : void setChatDone(chat!.id, false));

  // The chat that makes a project, filling the window as a new chat does.
  const newProject = () => void fillChat(false, { agent: NEW_PROJECT });

  const { create, movePage, importPages, changeWorkspaces, pageActions } = workspaceActions(here, {
    flush: async () => page.current?.flush(),
    reload: reloadHere,
    refresh,
    updateInfo,
    setError,
    show: (id) => openPage(id),
    reread: () => setDiskVersion((n) => n + 1),
    // The open page goes through its view, which knows what shows in its place.
    removeOpen: (id) => id === selectedPage && (removeShown?.(), true),
  });

  const { display: openDisplay, onDisplay, change: changeDisplay } = usePageDisplay(here, selectedPage, setError);
  const onTitleChange = useCallback(
    (title: string) => selectedPage && setDraftTitle({ id: selectedPage, title }),
    [selectedPage],
  );
  const reloadCurrent = useCallback(() => void reloadHere(), [reloadHere]);
  // A project changed from its page: the sidebar, and the open view, read it again.
  const projectChanged = useCallback(() => {
    reloadCurrent();
    setDiskVersion((n) => n + 1);
  }, [reloadCurrent]);
  // "Run" on a skill: a task for it, and a new chat with its agent on it,
  // asked to do the skill, filling the window. The task is listed first, so
  // its header and its page are there with the chat.
  const runSkill = (project: string, skill: PageSummary) =>
    startSkill(here, project, skill, (task) => void reloadHere().then(() => fillChat(false, { agent: project, ask: runQuestion(skill.title), task })), setError);
  const { openSkill, skillLeft, newSkill, skillHeading } = useSkillPages({
    workspace: current,
    pages: shownPages,
    projects: shownProjects,
    selected: selectedPage,
    reload: reloadHere,
    select,
    projectChanged,
    setError,
    run: runSkill,
  });
  // What ⌘⇧⌫ moves to the Trash: the open page (a skill too) or project.
  const projectDeps = { workspace: here, projects: shownProjects, selectProject, openInbox, reload: reloadHere, setError };
  // Not a task: its page has no "…" to do it from either.
  const removeShown = selectedPage
    ? shownTasks.some((t) => t.id === selectedPage) ? undefined : () => void page.current?.remove()
    : projectRemoval(openProject, projectDeps);
  const projectMenus = projectActions({ ...projectDeps, open: openProject, chat: (project) => newChat({ agent: project }), newSkill, projectChanged });
  // A page that is asked for: beside what Work holds, or in Library's main
  // pane (modes.ts); a project's skill, a page under one, or a task, in
  // Work's main pane. `list`: the workspace's pages, newer than what this render has.
  const openPage = (id: string, find: string | null = null, list = shownPages) =>
    !workOf(id, list) && pageGoes(mode) === "beside" ? side.open(id, find) : void select(id, find);
  /**
   * Open a page in the main pane, from a row of the database there or from
   * the side pane; its title may be new, so the page list is read first.
   * From Work's side pane that crosses to Library with the page alone: the
   * conversation that filled the window is put away, not moved beside it.
   */
  const openRow = (row: string) => void reloadHere().then(() => select(row));
  // "Fill the window" on the side pane's page. A task's stays in Work: it
  // takes the conversation's place, under the task's header (tasks-design.md, "The task").
  const fillSide = (id: string) => (shownTasks.some((t) => t.id === id) ? void showTask(id) : openRow(id));
  // The first page is on screen (or there's none to show): the first syncs
  // wait for that, so they don't hold up reading the page.
  const shown = useRef(false);
  const onShown = useCallback(() => {
    if (shown.current) return;
    shown.current = true;
    void api.workspaceShown();
  }, []);
  useEffect(() => {
    if (listed && !selected) onShown();
  }, [listed, selected, onShown]);
  // The workspace's Inbox items that need the person, without those whose answer is on its way.
  const shownInbox = lastUpdatedFirst(shownItems).filter(
    (item) => needsYou(item) && !heldAnswers.some((answer) => sameItem(answer, item)),
  );
  // Each open workspace's, for the switch; the app's icon counts them all.
  const inboxCounts = Object.fromEntries(
    all.map((w) => [w.path, w.path === here ? shownInbox.length : (inboxItems[w.path] ?? []).filter(needsYou).length]),
  );
  useBadge(Object.values(inboxCounts).reduce((sum, n) => sum + n, 0));

  // The task whose page fills the main pane, in place of a conversation.
  const shownTask = selectedPage ? shownTasks.find((t) => t.id === selectedPage) : undefined;
  // Shown before it was known which conversation it opens on (as the app starts): on to that one.
  const unsettled = shownTask && !selected?.notes;
  useEffect(() => {
    if (unsettled && listedChats) void openTask(shownTask);
  }, [unsettled, !listedChats]);
  const stillAround = (who: Who) => !who.agent || shownProjects.some((a) => a.id === who.agent);
  const lastTalkedTo = talkedToLast(activityRows, stillAround);
  // The chat an Inbox item has, which the item shows.
  const itemChat = (item: InboxItem) => chatOf(item, here, shownChats, writing);
  // In the main pane, with who was talked to last unless it's said who.
  const newChat = (who: Who | null, draft?: string) => {
    const target = who ?? lastTalkedTo;
    void fillChat(false, { agent: target?.agent ?? null, draft: draft || undefined });
  };
  // The open page, for the title bar's "…"; the row on show as a page, if it is one.
  const openPageSummary = shownPages.find((p) => p.id === selectedPage);
  // Locking it from there, except a database (a task has no "…").
  const pageLock = openDisplay && openPageSummary && openPageSummary.kind !== "database"
    ? { locked: openDisplay.locked === "on", set: (on: boolean) => void changeDisplay("locked", on ? "on" : null) } : undefined;
  const openProjectSummary = shownProjects.find((a) => a.id === openProject);
  const shownRow = shownPages.find((p) => p.id === selectedPage && p.kind === "row" && p.parent);

  // Back and forward through the places shown in the middle (`shownPlace`).
  const stillThere = (place: Place) =>
    placeExists(place, { pages: listedPages, projects: listedProjects, chats: listedChats, inbox: shownInbox });
  // A conversation that filled the window: the one it showed, or a new one.
  const showChatPlace = (place: Extract<Place, { kind: "chat" }>) => {
    if (!place.chat) return newChat(null);
    const chat = shownChats.find((c) => c.id === place.chat);
    void fillChat(false, chat ? withChat(chat) : { agent: place.agent ?? null, chat: place.chat });
  };
  const show = (place: Place) =>
    place.kind === "chat"
      ? showChatPlace(place)
      : place.kind === "page"
        ? place.notes
          ? showTask(place.page)
          : select(place.page)
        : place.kind === "project"
          ? selectProject(place.project)
          : place.kind === "done"
            ? openDone()
            : place.kind === "new"
              ? openBlank(place.mode)
            : openInbox(place.item);
  // The main pane's tabs, each with its own back and forward.
  const tabs = useTabs(
    here,
    shownPlace,
    stillThere,
    (place, to) => void (place ? show(place) : to === "work" ? openInbox() : showNothing()),
    startMode,
  );
  // A tab whose page is gone from the workspace's list (to the Trash, here
  // or elsewhere, with a page above it too) closes, once the selected tab has
  // what the window shows: a skill moved to the Trash from its page leaves
  // its project's page in its tab.
  const settled = !shownPlace || JSON.stringify(placeOf(tabs.strip.tabs[tabs.strip.at])) === JSON.stringify(shownPlace);
  useEffect(() => {
    if (!settled) return;
    tabs.closeShowing((place) => place.kind === "page" && !!listedPages?.length && !listedPages.some((p) => p.id === place.page));
  }, [listedPages, settled]);
  const newTab = useNewTabMenu((id) => void select(id));
  // "Open in new tab" in a row's page or project menu (pageRows.tsx).
  const openInNewTab = (at: { page: string } | { project: string }) =>
    newTab.inNewTab(() => void ("page" in at ? select(at.page) : selectProject(at.project)));
  // The sidebar's switch selects the tab of the other mode selected last,
  // with the conversation beside again if it was, showing the one it
  // showed. With no such tab only the sidebar changes: the tabs stay.
  const left = useLeft(mode, chatNow, showingChat);
  const sidebarMode = useSidebarMode(mode, tabs.strip.tabs[tabs.strip.at]?.id);
  modeNow.current = sidebarMode.shown;
  const switchMode = (to: Mode) => {
    const at = tabs.lastIn(to);
    if (to === mode || at < 0) return sidebarMode.browse(to);
    const last = placeOf(tabs.strip.tabs[at]);
    const chatAt = chatOnReturn(last, left[to]);
    const was = chatAt !== "off" && left[to].showing;
    const row = was && showingChat !== was && shownChats.find((c) => c.id === was);
    if (chatAt !== "main") {
      mainPlace.withNext.current = () => {
        chatPlace.set(chatAt);
        if (row) setChatWith(withChat(row));
      };
    }
    tabs.select(at);
  };

  const step = (by: 1 | -1) => {
    const next = pageBeside(shownPages, selectedPage, by);
    if (next) void select(next);
  };

  const addPage = useAddPage({ workspace: current, pages: shownPages, folders: shownFolders, create, onError: setError });

  // From ⌘K, or from a new tab (`inTab`), where what's chosen takes the tab's place, a page in the main pane.
  const runSearch = (action: SearchAction, inTab = false) => {
    setDialog(null);
    if (action.kind === "openPage") (inTab ? select : openPage)(action.id, action.reveal ?? null);
    else if (action.kind === "newChat") newChat(null, action.draft);
    else void create(null, action.title, action.database ? "database" : "page");
  };

  // What "[[" links to in the workspace. One object, as the editors read it once per change.
  const searched = useMemo<SearchWorkspace>(() => ({ path: here, pages: shownPages, projects: shownProjects }), [here, shownPages, shownProjects]);
  const linkable = useMemo<Linkable>(
    () => ({ pages: shownPages, projects: shownProjects, onPageCreated: reloadCurrent }),
    [shownPages, shownProjects, reloadCurrent],
  );

  // A link to a page goes there in the pane it's in (`beside`: it's in the
  // side pane), and from Work beside what's there. A project's page, and
  // its skills, and tasks are always in the main pane.
  const openLink = async (href: string, beside = false) => {
    let list = shownPages;
    let target = linkTarget(href, list, shownProjects);
    // A page made a moment ago ("/page" in the editor, or by an agent) that the list doesn't have yet.
    if (target.kind === "none" && /\/page\.md([?#]|$)/.test(href)) {
      list = await reloadHere();
      target = linkTarget(href, list, shownProjects);
    }
    log("info", "ui", `Link clicked: ${href} (${target.kind})`);
    if (target.kind === "page") {
      if (workOf(target.id, list)) void select(target.id, null, beside);
      else if (beside) side.open(target.id);
      else openPage(target.id, null, list);
    } else if (target.kind === "project") void selectProject(target.project, beside);
    else if (target.kind === "external") openUrl(target.url).catch((e) => setError(`Couldn't open ${target.url}: ${errorText(e)}`));
  };

  const closeTab = () => void (dialog || tabs.close(tabs.strip.at));
  const openNewTab = () => void (dialog || openBlank(mode, true));
  useAppMenu(adding, { openSettings: () => openSettings(), showWhatsNew, closeTab, newTab: openNewTab });

  useModHeldMark();
  useShortcuts(adding ? {} : {
    search: () => setDialog((d) => (d === "search" ? null : "search")),
    toggleSidebar: sidebar.toggle,
    // In a code block, ⌘/ comments lines out, as in a code editor.
    showShortcuts: () => (inCodeBlock() ? false : setDialog((d) => (d === "shortcuts" ? null : "shortcuts"))),
    openSettings: () => (dialog === "settings" ? setDialog(null) : openSettings()),
    // None beside a task: it has its own.
    toggleChat: shownTask ? undefined : () => (chatKey(chatNow, !!side.shown) === "close" ? chatPlace.set("off") : showChat()),
    newChat: () => newChat(null),
    newPage: () => void create(null),
    newSubpage: selectedPage ? () => void create(selectedPage) : undefined,
    previousPage: () => step(-1),
    nextPage: () => step(1),
    back: dialog ? undefined : () => tabs.goTo(tabs.backTo),
    forward: dialog ? undefined : () => tabs.goTo(tabs.forwardTo),
    closeTab: dialog ? undefined : closeTab,
    newTab: dialog ? undefined : openNewTab,
    ...(dialog ? {} : tabs.keys),
    deletePage: removeShown,
    syncNow: () => {
      log("info", "ui", "Save and sync requested from the keyboard");
      void page.current?.flush().then(() => all.forEach((w) => void workspaceApi(w.path).syncNow()));
    },
    // The side pane's page fills the window; a row that does goes back
    // beside its database; or the conversation beside fills the window.
    togglePeek: side.shown
      ? () => fillSide(side.shown!)
      : shownRow
        ? () =>
            void select(shownRow.parent!).then(() => side.put("library", { host: pageHost(shownRow.parent!), page: shownRow.id }))
        : chatNow === "side"
          ? () => void fillChat(true)
          : undefined,
    toggleDevPanel: dev.enabled ? dev.toggle : undefined,
    toggleDevPanelSize: dev.enabled ? dev.toggleSize : undefined,
  });

  // What the side pane shows: a page lies over the conversation there.
  const sideKind = side.shown || files.shown ? "page" : chatNow === "side" ? "chat" : null;
  // A conversation or a task in view that finished is seen.
  const chatInView = showingChat && (chatMain || sideKind === "chat") ? showingChat : null;
  // The task in view, whichever of its conversations shows.
  const taskInView = shownTask?.id ?? (chatInView ? activityRows.find((r) => r.of?.chats.some((c) => c.id === chatInView))?.of?.task.id : undefined);
  const finishedInView = activityRows.find((r) => r.state === "finished" && (r.of ? r.of.task.id === taskInView : r.id === chatInView));
  useEffect(() => seenChats.see(finishedInView, here), [finishedInView, here]);
  // The conversation showing, when it's one of no task whose answer ended: it's marked done, or opened again, from its title bar.
  const looseShowing = activityRows.find((r) => r.id === showingChat && !r.of && !r.task && (r.state === "idle" || r.state === "finished"));
  const { sideOver, pageOver, columns } = useSidePaneLayout(
    sidebar.hidden ? 0 : sidebar.width,
    sideKind,
    chatWidth.width,
    sidePageWidth.width,
  );
  // The task in view. The conversation says which it works on: a new one isn't listed yet.
  // It counts under a page that lies over it in the side pane too.
  const chatThere = chatMain || chatNow === "side";
  const listedChat = shownChats.find((c) => c.id === showingChat);
  const taskAt = shownTask?.id ?? (chatThere ? (chatTask ?? listedChat?.task ?? undefined) : undefined);
  const chatLoose = !chatTask && (showingChat ? !!listedChat && !listedChat.task : true);
  // Its page beside its conversations, by itself where the window has room for both.
  const taskBeside = useTaskPageBeside(side, {
    work: mode === "work",
    tasks: shownTasks,
    task: taskAt,
    room: chatMain && !pageOver,
    other: mode === "work" && !taskAt && (!chatThere || chatLoose),
    fill: (task) => void showTask(task),
  });
  // The task whose header is over Work's main pane and the page beside it: the one its conversation works on, or whose page fills the pane.
  const headTask = mode !== "work" ? undefined : shownTask ? (unsettled ? undefined : shownTask) : chatMain ? shownTasks.find((t) => t.id === chatTask) : undefined;
  // Over both panes, side by side: the side pane starts under it.
  const headSpans = !!headTask && !sideOver && !!side.id;
  // Under a task's header or over its conversation beside a page: its chats (`chat` shows, null: a new one) and its page (`own`: that shows).
  const taskTabs = (id: string, chat: string | null, own = false) => {
    const task = shownTasks.find((t) => t.id === id);
    return task && (
      // Under a header that is over both panes, the side pane has "Page" over it, whichever page it holds.
      <TaskTabs key={id} chats={taskChats(id, shownChats, activityRows)} chat={chat} own={own} pageBeside={headSpans && !!side.shown}
        max={own || chatMain ? TABS : 2} onOpenChat={openChat}
        onNewChat={() => void fillChat(false, { agent: task.project, task: id })} onPage={() => taskBeside.page(id)} />
    );
  };
  // Across the top of the main pane, whatever it holds: back and forward, and its tabs.
  const tabBar = (
    <TabBar
      tabs={tabs}
      lists={{ workspace: here, pages: shownPages, projects: shownProjects, chats: listedChats, tasks: shownTasks }}
      nav={{ sidebarHidden: sidebar.hidden, onSearch: () => setDialog("search"), inboxCount: shownInbox.length, onInbox: () => void openInbox() }}
      work={mode === "work"}
      onNew={openNewTab}
    />
  );
  // Under the main pane's bar, whatever the pane holds: the window's notices.
  const notices = (
    <>
      {error && (
        <div className="banner banner-error" role="alert">
          <span>{error}</span>
          <button className="icon-button" aria-label="Dismiss" title="Dismiss" onClick={() => setError(null)}>
            <X size={14} />
          </button>
        </div>
      )}
      <SendingNote held={heldAnswers} onUndo={() => held.undo()} />
    </>
  );

  return (
    <WorkspaceContext.Provider value={here}>
      <PageRowsContext.Provider value={{ actions: pageActions, projectActions: projectMenus, workspace: current, pages: shownPages, projects: shownProjects, folders: shownFolders, openInNewTab, newPageIn: (agent, page) => void newSkill(agent, page) }}>
      <div
        inert={adding}
        className={"layout" + (sidebar.hidden ? " sidebar-hidden" : "") + (sideOver ? " side-over" : "") + (headSpans ? " task-spans" : "")}
        style={columns}
      >
        <Sidebar
          mode={sidebarMode.shown}
          onMode={switchMode}
          workspaces={workspaces}
          current={current}
          inboxCounts={inboxCounts}
          onSwitch={onSwitch}
          pages={shownPages}
          status={statuses[here] ?? null}
          selected={selectedPage}
          favorites={favoritePages(current, shownPages, shownProjects)}
          projects={shownProjects}
          openProject={openProject}
          onSelectProject={(id) => void selectProject(id)}
          onRunSkill={runSkill}
          onNewProject={newProject}
          inboxCount={shownInbox.length}
          inboxOpen={main?.kind === "inbox"}
          onOpenInbox={() => void openInbox()}
          work={work}
          openWork={mode === "work" && sideKind !== "chat" ? (taskInView ?? chatInView) : null}
          workActions={workActions}
          done={{ open: main?.kind === "done", onOpen: () => void openDone() }}
          talkedToLast={lastTalkedTo}
          onNewChat={newChat}
          collapsed={collapsed}
          onToggleFolder={toggleFolder}
          onSelect={(id) => void select(id)}
          folders={shownFolders}
          onFoldersChanged={reloadCurrent}
          onCreate={(parent, folder) => void create(parent, "", "page", null, folder ?? null)}
          onAdd={addPage.ask}
          onMove={(id, move) => void movePage(id, move)}
          onImport={(sources) => void importPages(sources)}
          onWorkspaceChange={updateInfo}
          onWorkspacesChange={changeWorkspaces}
          onAddWorkspace={() => void Promise.resolve(page.current?.flush()).then(() => setAdding(true))}
          onError={setError}
          onOpenSettings={openSettings}
          onSearch={() => setDialog("search")}
          rowEvents={newTab.events}
          onOpenTrash={() => void Promise.resolve(page.current?.flush()).then(() => setDialog("trash"))}
          width={sidebar.width}
          hidden={sidebar.hidden}
          onResize={sidebar.setWidth}
          onOpenDevPanel={dev.enabled ? dev.toggle : undefined}
          newNotes={newNotes?.version ?? null}
          onShowWhatsNew={showWhatsNew}
        />
        <div className={"main-top" + (headSpans ? " spans" : "")}>
          {tabBar}
          {headTask && (
            <TaskHead key={headTask.id} task={headTask} projects={shownProjects} row={activityRows.find((r) => r.of?.task.id === headTask.id)}
              chats={taskChats(headTask.id, shownChats, activityRows)} chat={chatMain ? showingChat : null}
              items={shownItems.filter((i) => i.task === headTask.id)} onDeleteChat={(row) => void deleteChat(row)}
              onOpenItem={openItem} onChanged={reloadCurrent} onError={setError} />
          )}
        </div>
        {!chatMain && (
          <main className="main">
            {shownTask ? !unsettled && taskTabs(shownTask.id, null, true) : main?.kind !== "new" && (
              <PageTitleBar
                workspace={current}
                trail={selectedPage ? trail(shownPages, selectedPage) : []}
                project={openSkill?.project ? shownProjects.find((p) => p.id === openSkill.project) : undefined}
                onProject={(id) => void selectProject(id)}
                draftTitle={draftTitle && draftTitle.id === selectedPage ? draftTitle.title : null}
                // While the conversation isn't in sight: put away, or under a page in the side pane.
                ask={sideKind === "chat" ? undefined : <AskButton onOpen={showChat} />}
                onSelect={(id) => id !== selectedPage && void select(id)}
                display={openDisplay}
                onDisplayChange={(key, value) => void changeDisplay(key, value)}
                menu={openPageSummary ? <WorkspacePageMenu page={openPageSummary} rename={() => page.current?.rename()} lock={pageLock} />
                  : openProjectSummary && <WorkspaceProjectMenu project={openProjectSummary} rename={() => projectPage.current?.rename()} />}
              />
            )}
            {notices}
            <div className="main-scroll">
              {main?.kind === "new" ? (
                <NewTabSearch key={tabs.strip.at} workspace={searched} onAction={(action) => runSearch(action, true)} />
              ) : main?.kind === "done" ? (
                <DoneView
                  tasks={shownTasks}
                  rows={activityRows}
                  projects={shownProjects}
                  onOpenTask={(task) => void openTask(task)}
                  onOpenChat={openChat}
                  onReopen={reopenWork}
                  onDelete={(row) => void deleteChat(row)}
                />
              ) : main?.kind === "inbox" ? (
                <InboxView
                  items={shownInbox}
                  projects={shownProjects}
                  pages={shownPages}
                  device={current.deviceId}
                  open={main.item}
                  onOpen={openItem}
                  onDone={(item) => void doneItem(item)}
                  onAnswer={(given) => held.hold(given)}
                  onUndo={heldAnswers.length ? () => held.undo() : undefined}
                  chatOf={itemChat}
                  onOpenChat={(item, chat) => void fillChat(false, { agent: item.agent, chat })}
                  onBeforeAsk={flush}
                  onOpenPage={(id) => openPage(id)}
                  onOpenLink={openLink}
                  tasks={shownTasks}
                  rows={activityRows}
                  onOpenTask={(task) => void select(task)}
                />
              ) : openProject ? (
                <ProjectPage
                  key={openProject}
                  ref={projectPage}
                  id={openProject}
                  workspace={current}
                  diskVersion={diskVersion}
                  summary={openProjectSummary}
                  skills={{
                    open: (id) => void select(id),
                    add: () => void newSkill(openProject),
                    run: (skill) => runSkill(openProject, skill),
                    move: (id, move) => void movePage(id, move),
                  }}
                  onChat={() => chatBeside({ agent: openProject })}
                  files={{ open: !!files.shown, toggle: files.toggle }}
                  onChanged={projectChanged}
                  onOpenLink={openLink}
                  onError={setError}
                  linkable={linkable}
                />
              ) : unsettled ? null : selectedPage ? (
                <PageView
                  key={selectedPage}
                  ref={page}
                  id={selectedPage}
                  diskVersion={diskVersion}
                  reveal={reveal}
                  onOpenLink={openLink}
                  onRenamed={reloadCurrent}
                  onTitleChange={onTitleChange}
                  display={openDisplay}
                  onDisplay={onDisplay}
                  onLoaded={onShown}
                  onLeftChanged={skillLeft}
                  {...skillHeading}
                  onDeleted={async () => {
                    // A project's page: its project's page shows in its place.
                    if (openSkill?.project) void selectProject(openSkill.project);
                    else setMain(null);
                    await reloadHere();
                  }}
                  onError={setError}
                  onOpenPage={openRow}
                  onPeekPage={side.open}
                  reader={reader}
                  linkable={linkable}
                  bare={!!shownTask}
                />
              ) : (
                listed && <NoPage hasPages={shownPages.length > 0} onNew={() => void create(null)} />
              )}
            </div>
          </main>
        )}
        {side.id && (
          <SidePage
            id={side.id}
            reveal={side.find}
            pageRef={sidePageRef}
            slide={side.slide}
            width={sidePageWidth.width}
            onResize={sidePageWidth.setWidth}
            diskVersion={diskVersion}
            reader={reader}
            linkable={linkable}
            onOpenLink={(href) => void openLink(href, true)}
            onRenamed={reloadCurrent}
            onError={setError}
            onOpenPage={side.open}
            onFill={() => fillSide(side.id!)}
            onClose={taskBeside.close}
            inTask={headSpans ? { own: side.id === headTask!.id, onOwn: () => taskBeside.page(headTask!.id) } : undefined}
          />
        )}
        {files.project && !side.id && (
          <FilesPane
            key={files.project}
            project={files.project}
            name={shownProjects.find((p) => p.id === files.project)?.name ?? "Project"}
            slide={files.slide}
            width={sidePageWidth.width}
            onResize={sidePageWidth.setWidth}
            diskVersion={diskVersion}
            onError={setError}
            onClose={files.close}
          />
        )}
        {chatUsed && (
          <ChatPanel
            // Chats belong to a workspace: another shows its own.
            key={here}
            hidden={sideKind !== "chat" && !chatMain}
            opened={chatOpened}
            place={chatPane}
            notices={chatMain ? notices : undefined}
            onFill={() => void fillChat(true)}
            width={chatWidth.width}
            onResize={chatWidth.setWidth}
            pages={shownPages}
            // What the conversation is about: the page in the other pane, or in Work's main pane a skill or a task.
            page={mode === "work" ? (side.shown ?? (openSkill || shownTask ? selectedPage : null)) : selectedPage}
            workspaceName={current.name}
            aiVersion={dialogs.aiVersion}
            onBeforeAsk={flush}
            onOpenLink={(href) => void openLink(href, chatMain)}
            onOpenPage={(id) => openPage(id)}
            onOpenProject={(id) => void selectProject(id, true)}
            onConnect={() => openSettings("ai")}
            onClose={() => chatPlace.set("off")}
            startWith={chatWith}
            onStarted={clearChatWith}
            onShowing={onShowing}
            taskTabs={(task) => taskTabs(task, showingChat)}
            tasks={shownTasks}
            done={looseShowing ? { is: looseShowing.done != null, set: (done) => void setChatDone(looseShowing.id, done) } : null}
            onJoined={() => {
              void reloadHere();
              listChats(here);
            }}
          />
        )}
        <SidebarToggle hidden={sidebar.hidden} onToggle={sidebar.toggle} />
        {devSlide.mounted && (
          <DevPanel
            slide={devSlide}
            maximized={dev.maximized}
            tab={dev.tab}
            onTab={dev.setTab}
            onToggleSize={dev.toggleSize}
            onClose={dev.toggle}
          />
        )}
        {newTab.menu}
        <WindowDialogs dialogs={dialogs} workspace={current} searched={searched}
          devPanel={dev.enabled} onSearch={runSearch} onRestored={(chat) => (chat ? listChats(here) : reloadCurrent())}
          onWorkspaceChange={updateInfo} onWorkspacesChange={changeWorkspaces} onError={setError} />
        {addPage.dialog}
      </div>
      </PageRowsContext.Provider>
      {adding && (
        <Welcome
          onOpened={(w) => {
            setAdding(false);
            onAdded(w);
          }}
          onCancel={() => setAdding(false)}
        />
      )}
    </WorkspaceContext.Provider>
  );
}
