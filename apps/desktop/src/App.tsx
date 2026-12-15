import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { X } from "lucide-react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { type ActivityRow, type Who, activity, doneTasks, oneStepChat, seenChats, taskChats, talkedToLast } from "./activity.ts";
import { ActivityView } from "./ActivityView.tsx";
import { DoneTasksView } from "./DoneTasksView.tsx";
import { useAddPage } from "./AddPageDialog.tsx";
import { NewSchedule } from "./NewSchedule.tsx";
import { SchedulesView } from "./SchedulesView.tsx";
import { showUpdate, useAppUpdates } from "./appUpdates.ts";
import { type AgentSummary, type InboxItem, type OnTask, type PageSummary, type TaskSummary, type WorkspaceEntry, type WorkspaceInfo, api, errorText, events, spaceApi } from "./api.ts";
import { useAppMenu } from "./appMenu.ts";
import { agentActions, agentRemoval } from "./agentRemoval.ts";
import { AgentPage, type AgentPageHandle } from "./AgentPage.tsx";
import { useFilesPane } from "./agentFiles.ts";
import { FilesPane } from "./FilesPane.tsx";
import { AskButton, ChatPanel, useAnswers } from "./ChatPanel.tsx";
import { NEW_AGENT } from "./chat.ts";
import { chatRemoval } from "./chatRemoval.ts";
import { useChatPlace } from "./conversationPlace.ts";
import { DevPanel, useDevPanel } from "./DevPanel.tsx";
import { message } from "./Dialogs.tsx";
import { favoritePages } from "./favorites.ts";
import type { MainPlace, Place } from "./history.ts";
import { type ItemRef, allItems, chatAbout, needsYou, sameItem } from "./inbox.ts";
import { useInboxAnswers } from "./inboxAnswers.ts";
import { InboxView } from "./InboxView.tsx";
import { useNewTabMenu } from "./NewTabMenu.tsx";
import { TrashView } from "./TrashView.tsx";
import { log } from "./devlog.ts";
import type { Linkable } from "./pageLinks.tsx";
import { usePageDisplay } from "./pageDisplay.ts";
import { NoPage, PageView, type PageViewHandle } from "./PageView.tsx";
import { WORK_HOST, chatKey, pageHost } from "./panes.ts";
import { linkTarget } from "./links.ts";
import { type Mode, chatOnReturn, modeOf, pageGoes, spaceOf, useLeft, useSidebarMode } from "./modes.ts";
import { pageBeside, trail } from "./pageTree.ts";
import { chatPlace } from "./preferences.ts";
import { NewTabSearch, Search } from "./Search.tsx";
import { Settings, type SettingsSection } from "./Settings.tsx";
import { type SearchAction, spacesToSearch } from "./search.ts";
import { inCodeBlock, useModHeldMark, useShortcuts } from "./shortcuts.ts";
import { ShortcutsHelp } from "./ShortcutsHelp.tsx";
import { Sidebar } from "./Sidebar.tsx";
import { useChatWidth, useSidePageWidth, useSidePaneLayout, useSidebarLayout } from "./sidebarLayout.ts";
import { SendingNote } from "./SendingNote.tsx";
import { SidePage } from "./SidePage.tsx";
import { useSidePage } from "./sidePane.ts";
import { runQuestion } from "./schedules.ts";
import { useBadge, useSaveOnLeave, useShownPages } from "./windowEffects.ts";
import { startSkill } from "./taskActions.ts";
import { TaskTop } from "./TaskTop.tsx";
import { TaskView } from "./TaskView.tsx";
import { useSkillPages } from "./skillPages.tsx";
import { useSlide } from "./slide.ts";
import { SpaceContext } from "./space.ts";
import { TabBar } from "./TabBar.tsx";
import { placeExists, placeOf, startPlace, useTabs } from "./tabs.ts";
import { spaceActions } from "./spaceActions.ts";
import { useSpaceLists } from "./spaceLists.ts";
import { PageRowsContext, SpaceAgentMenu, SpacePageMenu } from "./pageRows.tsx";
import { PageTitleBar, SidebarToggle } from "./TitleBar.tsx";
import { UpdateDialog } from "./UpdateDialog.tsx";
import { Welcome } from "./Welcome.tsx";
import { WhatsNew } from "./WhatsNew.tsx";
import { readLastSpace, useCloseGone, useCollapsedFolders, useKeepPlace, useStartPlace } from "./windowPlace.ts";
import { openedFor, runsSchedules, useWindows } from "./windows.ts";

// The same empty lists every time, so what depends on them isn't redone.
const NO_PAGES: PageSummary[] = [];
const NO_AGENTS: AgentSummary[] = [];

/** What a chat starts with: who it's with, and an existing chat, a draft or a question to ask. */
type ChatWith = { agent: string | null; chat?: string; draft?: string; ask?: string; task?: OnTask };

export function App() {
  // Every space on this device, opened at start; null until then.
  const [spaces, setSpaces] = useState<WorkspaceEntry[] | null>(null);
  // The workspace this window shows: the one it was opened for, or the one
  // last worked in (one that isn't open: the first that is).
  const [chosen, setChosen] = useState<string | null>(null);
  const windows = useWindows();

  // Saves the open page: before a restart into an update, or showing
  // another workspace. Set while one is open.
  const saveOpen = useRef(async () => {});
  // "Check for Updates…" in the app menu, also over the welcome screen.
  useEffect(() => {
    const unlisten = events.onUpdateChecked((report) =>
      report.available ? showUpdate() : void message(report.text, { title: report.title }),
    );
    return () => void unlisten.then((f) => f());
  }, []);

  useEffect(() => {
    const shown = api.windowList().then(openedFor, () => null);
    api.openWorkspaces().then(
      async (list) => {
        setChosen((await shown) ?? readLastSpace());
        setSpaces(list);
      },
      (e) => {
        log("error", "ui", `Couldn't open the workspaces: ${errorText(e)}`);
        setSpaces([]);
      },
    );
  }, []);

  const refresh = useCallback(async () => {
    const list = await api.listWorkspaces();
    setSpaces(list);
    return list;
  }, []);

  // A workspace just added shows in this window.
  const opened = useCallback(
    (w: WorkspaceInfo) => {
      setChosen(w.path);
      void refresh();
    },
    [refresh],
  );

  const open = spaces?.flatMap((s) => (s.info ? [s.info] : [])) ?? [];
  const current = open.find((w) => w.path === chosen) ?? open[0];
  // Noted, so that another window asked for it comes forward rather than show it too.
  useEffect(() => {
    if (current) void api.windowShow(current.path).catch(() => {});
  }, [current?.path]);
  // Another workspace in this window, after the open page is saved; one
  // that another window shows brings that window forward instead.
  const switchTo = async (path: string) => {
    await saveOpen.current();
    if (await api.windowShow(path).catch(() => false)) setChosen(path);
  };

  if (!spaces) return <div className="splash" />;
  return (
    <>
      {current ? (
        <WorkspaceView
          // Each workspace starts afresh in the window, with its own tabs and lists.
          key={current.path}
          current={current}
          spaces={spaces}
          setSpaces={setSpaces}
          refresh={refresh}
          onAdded={opened}
          onSwitch={(path) => void switchTo(path)}
          scheduleAll={runsSchedules(windows)}
          saveOpen={saveOpen}
        />
      ) : (
        <Welcome onOpened={opened} />
      )}
      <UpdateDialog beforeRestart={saveOpen} />
    </>
  );
}

function WorkspaceView({
  current,
  spaces,
  setSpaces,
  refresh,
  onAdded,
  onSwitch,
  scheduleAll,
  saveOpen,
}: {
  /** The workspace the window shows. */
  current: WorkspaceInfo;
  /** Every space on this device, in order, for the switch; at least one is open. */
  spaces: WorkspaceEntry[];
  setSpaces: (update: (now: WorkspaceEntry[] | null) => WorkspaceEntry[] | null) => void;
  /** List the spaces again. */
  refresh: () => Promise<WorkspaceEntry[]>;
  /** A space was added (on the welcome screen over this one). */
  onAdded: (w: WorkspaceInfo) => void;
  /** Show another workspace in the window. */
  onSwitch: (path: string) => void;
  /** This window starts the scheduled skills of every open workspace (windows.ts). */
  scheduleAll: boolean;
  /** Set to what saves the open page. */
  saveOpen: { current: () => Promise<void> };
}) {
  // Every open workspace keeps syncing, and its Inbox counts on the switch;
  // the window shows only `current` (product-design.md, "One workspace in a window").
  const all = spaces.flatMap((s) => (s.info ? [s.info] : []));
  const open = [current];
  // What the main pane holds, unless the conversation fills it: a page (an
  // agent's skill too), an agent's page, the Inbox, a list, a new tab.
  const [main, setMain] = useState<MainPlace | null>(null);
  const selected = main?.kind === "page" ? main : null;
  const openAgent = main?.kind === "agent" ? main : null;
  // What the selected tab showed when the workspace was left, which it opens on.
  const [start] = useState(() => startPlace(current.path));
  // The folders whose pages are hidden in Library.
  const { collapsed, toggle: toggleFolder } = useCollapsedFolders();
  // "Add workspace…": the welcome screen over the window.
  const [adding, setAdding] = useState(false);
  // The open page's title while it's typed, for the title bar.
  const [draftTitle, setDraftTitle] = useState<{ id: string; title: string } | null>(null);
  // Text to select once the open page loads, when it was opened from a search.
  const [reveal, setReveal] = useState<string | null>(null);
  const sidebar = useSidebarLayout();
  const [error, setErrorState] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"search" | "shortcuts" | "settings" | "whatsNew" | "trash" | "schedule" | null>(null);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | undefined>();
  const openSettings = (section?: SettingsSection) => {
    setSettingsSection(section);
    setDialog("settings");
  };
  const { chatNow, chatMain, chatUsed, chatPane } = useChatPlace(!!main);
  const chatWidth = useChatWidth();
  const sidePageWidth = useSidePageWidth();
  const [chatOpened, setChatOpened] = useState(0);
  // Show the conversation, with the keyboard in it: beside what's open,
  // in place of a page that was there, unless it fills the window already.
  const showChat = () => {
    if (!chatMain) {
      side.close();
      chatPlace.set("side");
    }
    setChatOpened((n) => n + 1);
  };
  // A new chat with an agent (or one making an agent), until the chat has started it.
  const [chatWith, setChatWith] = useState<ChatWith | null>(null);
  const clearChatWith = useCallback(() => setChatWith(null), []);
  // The conversation beside what's open, starting with `start`, in `space`, where its agent and chats are.
  const chatBeside = (start: ChatWith) => {
    setChatWith(start);
    showChat();
  };
  // The chat the conversation shows, in the current space; null: a new one.
  const [showingChat, setShowingChat] = useState<{ space: string; chat: string } | null>(null);
  // Another AI may have been connected in Settings.
  const [aiVersion, setAiVersion] = useState(0);
  useEffect(() => {
    if (dialog === "settings") return () => setAiVersion((n) => n + 1);
  }, [dialog]);
  const setError = useCallback((message: string | null) => {
    if (message) log("error", "ui", `Shown to the user: ${message}`);
    setErrorState(message);
  }, []);
  // Every open workspace's lists, for the switch's Inbox counts and the schedules.
  const allPaths = all.map((w) => w.path).join("\n");
  const { pages, folders, statuses, agents, inboxItems, setInboxItems, chats, tasks, reload, listChats } = useSpaceLists(allPaths, setError);
  // What makes a page Work's, so it opens in Work's main pane: the agent
  // it belongs to, as its skill or under one, or that it's a task. `list`: a newer page list.
  const workOf = (space: string, id: string, list = pages[space]) => {
    const found = list?.find((p) => p.id === id);
    return found?.agent ? { agent: found.agent } : found?.kind === "task" ? { task: true as const } : null;
  };
  // An agent's page shows in its own space only: another may be chosen a step before it goes.
  const shownAgent = openAgent?.space === current.path ? openAgent : null;
  // The place shown in the middle, for back and forward; a page says whose skill it is, or that it's a task.
  const shownPlace: Place | null = chatMain
    ? { kind: "chat", ...(showingChat && { ...showingChat, agent: chats[showingChat.space]?.find((c) => c.id === showingChat.chat)?.agent }) }
    : selected
      ? { ...selected, ...workOf(selected.space, selected.page) }
      : openAgent && !shownAgent ? null : main;
  // The mode of what the main pane holds: the sidebar lists what it is about (modes.ts).
  const mode = modeOf(shownPlace);
  // A page in the side pane, beside what the main pane holds: a database's
  // row beside its database page in Library, a document beside anything
  // in Work. It lies over a conversation that's in the side pane.
  const side = useSidePage(mode, current.path, selected?.space === current.path ? selected.page : null);
  // An agent's files beside its page, in developer mode; a page in the side pane lies over them.
  const files = useFilesPane(chatMain ? null : shownAgent, !!side.shown);
  const { doneItem, held, heldAnswers } = useInboxAnswers(setInboxItems, reload, setError);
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
  const agentPage = useRef<AgentPageHandle>(null);
  const sidePageRef = useRef<PageViewHandle>(null);
  const currentRef = useRef(current.path);
  currentRef.current = current.path;

  /** A space's info changed: a rename, a move, who is signed in. */
  const updateInfo = useCallback(
    (w: WorkspaceInfo) =>
      setSpaces((now) => now?.map((s) => (s.info?.path === w.path ? { ...s, name: w.name, info: w } : s)) ?? now),
    [setSpaces],
  );

  const currentPages = pages[current.path];
  const currentAgents = agents[current.path];
  const listed = useStartPlace(current.path, currentPages, currentAgents, setMain, {
    place: start,
    exists: (place) => stillThere(place),
    show: (place) => void show(place),
  });

  useEffect(() => {
    const unlisten = [
      events.onWorkspaceChanged((space) => {
        log("debug", "ui", `Workspace changed on disk: reloading ${space}`);
        void reload(space);
        if (space === currentRef.current) setDiskVersion((n) => n + 1);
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
  }, [reload, refresh, updateInfo]);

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
  useShownPages((space, id) => space === current.path && void reload(space).then((list) => openPage(space, id, null, list)));
  useSaveOnLeave(useCallback(() => void page.current?.flush(), []));

  useCloseGone(selected, openAgent, { pages, agents, open: [current.path] }, () => setMain(null));
  useKeepPlace(selected, openAgent, current.path);

  // Before the main pane shows something else: the open page is saved, and
  // what the switch between the modes asked for happens with the change.
  const withNext = useRef<(() => void) | null>(null);
  const afterSave = async (change: () => void) => {
    // A ⌘-click in the sidebar, or its "Open in new tab".
    const inNewTab = newTab.take();
    await page.current?.flush();
    // In one step, so the window never shows the one without the other.
    withNext.current?.();
    withNext.current = null;
    change();
    if (inNewTab) tabs.inNewTab();
  };

  // What's opened from the conversation that fills the window, or from the
  // page beside it, takes the main pane without putting the conversation
  // away: that moves beside it.
  const keepChatBeside = () => {
    if (chatPlace.get() === "main") chatPlace.set("side");
  };

  // Nothing at all, with the last tab closed: Library's empty pane, the conversation put away from it.
  const showNothing = () =>
    afterSave(() => {
      side.put("library", null);
      setMain(null);
      if (chatPlace.get() === "main") chatPlace.set("off");
    });

  // A page in the main pane. `keepChat`: see `keepChatBeside`.
  // A task of one step is its conversation, where it has one (activity.ts).
  const select = (space: string, id: string | null, find: string | null = null, keepChat = false) => {
    const own = id ? oneStepChat(tasks[space], chats[space], id) : undefined;
    if (own) return fillChat(false, { space, with: { agent: own.agent, chat: own.id } });
    return afterSave(() => {
      if (keepChat && id) keepChatBeside();
      side.put("library", null);
      setReveal(find);
      setMain(id ? { kind: "page", space, page: id } : null);
    });
  };

  // An agent's page.
  const selectAgent = (space: string, id: string, keepChat = false) =>
    afterSave(() => {
      if (keepChat) keepChatBeside();
      setMain({ kind: "agent", space, agent: id });
    });

  // The conversation in the main pane, with the window's width, in place
  // of what was there. `swap`: from "Fill the window" on a conversation
  // beside a page, which crosses to Work with the two in each other's place.
  // `start`: the chat it shows, in its space (null: the one at hand), set
  // in the same step, so what was there is never shown in another space.
  const fillChat = (swap = false, start?: { space: string | null; with: ChatWith }) =>
    afterSave(() => {
      if (start) {
        const space = start.space ?? currentRef.current;
        setChatWith(start.with);
        // Which chat it is, known now: the history takes it in this step.
        setShowingChat(start.with.chat ? { space, chat: start.with.chat } : null);
      }
      if (swap && selected?.space === current.path) side.put("work", { space: selected.space, host: WORK_HOST, page: selected.page });
      setMain(null);
      chatPlace.set("main");
      setChatOpened((n) => n + 1);
    });

  // The Inbox, in place of a page: its list, or with `item` one item, in
  // its space, so its links and the chat beside it are that space's.
  const openInbox = (item: ItemRef | null = null) =>
    afterSave(() => {
      // Only what says which item it is: the history compares places.
      setMain({ kind: "inbox", item: item && { space: item.space, agent: item.agent, id: item.id } });
    });
  const openItem = useCallback((item: ItemRef | null) => void openInbox(item), []);

  // A conversation from Activity, filling the window, in its space.
  const openChat = (row: ActivityRow) => void fillChat(false, { space: row.space, with: { agent: row.agent, chat: row.id } });
  // A row of Activity: a task with more than one conversation opens as the task, in Work's main pane.
  const openActivity = (row: ActivityRow) => (row.of && row.of.chats.length > 1 ? void select(row.space, row.of.task.id) : openChat(row));
  // Every conversation, every schedule, or every done task, in place of a page.
  const openList = (kind: "activity" | "schedules" | "done") => afterSave(() => setMain({ kind }));
  // A new tab in `to`'s main pane (`fresh`: beside the tabs there are), or one shown again.
  const openBlank = (to: Mode, fresh = false) =>
    afterSave(() => {
      setMain({ kind: "new", mode: to });
      if (fresh) tabs.inNewTab();
    });
  const deleteChat = chatRemoval({ showing: showingChat, startNew: (agent) => setChatWith({ agent }), listChats, setError });
  const onShowingChat = useCallback(
    (chat: string | null) => setShowingChat(chat ? { space: currentRef.current, chat } : null),
    [],
  );

  // The chat that makes an agent, filling the window as a new chat does. It is the space's own: chats belong to a space.
  const newAgent = (space: string) => void fillChat(false, { space, with: { agent: NEW_AGENT } });

  const { create, movePage, importPages, changeSpaces, pageActions } = spaceActions({
    flush: async () => page.current?.flush(),
    reload,
    refresh,
    updateInfo,
    setError,
    show: (space, id) => openPage(space, id),
    reread: (space) => space === currentRef.current && setDiskVersion((n) => n + 1),
    // The open page goes through its view, which knows what shows in its place.
    removeOpen: (space, id) => space === current.path && id === selectedPage && (removeShown?.(), true),
  });

  // Stable for the open page: its views reread when these change.
  const selectedPage = selected?.page ?? null;
  const { display: openDisplay, onDisplay, change: changeDisplay } = usePageDisplay(current.path, selectedPage, setError);
  const onTitleChange = useCallback(
    (title: string) => selectedPage && setDraftTitle({ id: selectedPage, title }),
    [selectedPage],
  );
  const reloadCurrent = useCallback(() => void reload(currentRef.current), [reload]);
  // An agent changed from its page: the sidebar, and the open view, read it again.
  const agentChanged = useCallback(() => {
    reloadCurrent();
    setDiskVersion((n) => n + 1);
  }, [reloadCurrent]);
  // "Run" on a skill: a task for it, and a new chat with its agent on its
  // step, in its space, asked to do it, filling the window.
  const runSkill = (space: string, agent: string, skill: PageSummary) =>
    startSkill(space, agent, skill, (task) => void fillChat(false, { space, with: { agent, ask: runQuestion(skill.title), task } }), setError);
  const { openSkill, skillLeft, newSkill, skillHeading } = useSkillPages({
    open,
    scheduled: scheduleAll ? all : [],
    pages,
    agents,
    selected,
    reload,
    select,
    agentChanged,
    setError,
    run: runSkill,
  });
  // What ⌘⇧⌫ moves to the Trash: the open page (a skill too) or agent.
  const agentDeps = { agents, spaces: open.map((w) => w.path), selectAgent, openInbox, reload, setError };
  const removeShown = selectedPage ? () => void page.current?.remove() : agentRemoval(shownAgent, agentDeps);
  const agentMenus = agentActions({ ...agentDeps, open: shownAgent, chat: (space, agent) => newChat({ space, agent }), newSkill, agentChanged });
  // A page that is asked for: beside what Work holds, or in Library's main
  // pane (modes.ts); an agent's skill, a page under one, or a task, in
  // Work's main pane. `list`: the space's pages, newer than what this render has.
  const openPage = (space: string, id: string, find: string | null = null, list = pages[space]) =>
    !workOf(space, id, list) && pageGoes(mode, space, current.path) === "beside" ? side.open(id, find) : void select(space, id, find);
  /**
   * Open a page in the main pane, from a row of the database there or from
   * the side pane; its title may be new, so the page list is read first.
   * From Work's side pane that crosses to Library with the page alone: the
   * conversation that filled the window is put away, not moved beside it.
   */
  const openRow = (row: string) => void reload(current.path).then(() => select(current.path, row));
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
  const shownPages = currentPages ?? NO_PAGES;
  // The workspace's Inbox items that need the person, without those whose answer is on its way.
  const shownInbox = allItems(inboxItems, [current.path]).filter(
    (item) => needsYou(item) && !heldAnswers.some((answer) => sameItem(answer, item)),
  );
  // Each open workspace's, for the switch; the app's icon counts them all.
  const inboxCounts = Object.fromEntries(
    all.map((w) => [w.path, w.path === current.path ? shownInbox.length : allItems(inboxItems, [w.path]).filter(needsYou).length]),
  );
  useBadge(Object.values(inboxCounts).reduce((sum, n) => sum + n, 0));

  // The workspace's conversations, and who a new one is with.
  const writing = useAnswers();
  const seen = useSyncExternalStore(seenChats.subscribe, seenChats.get);
  const activityRows = useMemo(
    () => activity(chats, writing, [current.path], seen, { tasks, items: inboxItems }),
    [chats, writing, current.path, seen, tasks, inboxItems],
  );
  // The tasks that are done, which have left Activity.
  const done = useMemo(() => doneTasks(tasks, [current.path], activityRows), [tasks, current.path, activityRows]);
  // The task open in the main pane.
  const openTask = selected?.space === current.path ? tasks[current.path]?.find((t) => t.id === selected.page) : undefined;
  const stillAround = (who: Who) => !who.agent || !!agents[who.space]?.some((a) => a.id === who.agent);
  const lastTalkedTo = talkedToLast(activityRows, stillAround);
  // In the main pane, with who was talked to last unless it's said who.
  // Sawyer works in the space that's open; an agent, in its own.
  const newChat = (who: Who | null, draft?: string) => {
    const target = who ?? lastTalkedTo;
    void fillChat(false, { space: target?.agent ? target.space : null, with: { agent: target?.agent ?? null, draft: draft || undefined } });
  };
  // The open page, for the title bar's "…"; the row on show as a page, if it is one.
  const openPageSummary = shownPages.find((p) => p.id === selectedPage);
  // Locking it from there, except a database (a task has no "…": it's never edited, TaskView.tsx).
  const pageLock = openDisplay && openPageSummary && openPageSummary.kind !== "database"
    ? { locked: openDisplay.locked === "on", set: (on: boolean) => void changeDisplay("locked", on ? "on" : null) } : undefined;
  const openAgentSummary = currentAgents?.find((a) => a.id === shownAgent?.agent);
  const shownRow = shownPages.find((p) => p.id === selectedPage && p.kind === "row" && p.parent);

  // Back and forward through the places shown in the middle (`shownPlace`).
  const stillThere = (place: Place) => placeExists(place, { pages, agents, chats, inbox: shownInbox });
  // A conversation that filled the window: the one it showed, or a new one.
  const showChatPlace = (place: Extract<Place, { kind: "chat" }>) => {
    const row = activityRows.find((r) => r.space === place.space && r.id === place.chat);
    if (row) return openChat(row);
    if (!place.chat || !place.space) return newChat(null);
    void fillChat(false, { space: place.space, with: { agent: place.agent ?? null, chat: place.chat } });
  };
  const show = (place: Place) =>
    place.kind === "chat"
      ? showChatPlace(place)
      : place.kind === "page"
        ? select(place.space, place.page)
        : place.kind === "agent"
          ? selectAgent(place.space, place.agent)
          : place.kind === "activity" || place.kind === "schedules" || place.kind === "done"
            ? openList(place.kind)
            : place.kind === "new"
              ? openBlank(place.mode)
            : openInbox(place.item);
  // The main pane's tabs, each with its own back and forward.
  const tabs = useTabs(current.path, shownPlace, stillThere, (place, to) =>
    void (place ? show(place) : to === "work" ? openInbox() : showNothing()),
  );
  // A tab whose page is gone from its space's list (to the Trash, here or
  // elsewhere, with a page above it too) closes, once the selected tab has
  // what the window shows: a skill moved to the Trash from its page leaves
  // its agent's page in its tab.
  const settled = !shownPlace || JSON.stringify(placeOf(tabs.strip.tabs[tabs.strip.at])) === JSON.stringify(shownPlace);
  useEffect(() => {
    if (!settled) return;
    tabs.closeShowing((place) => place.kind === "page" && !!pages[place.space]?.length && !pages[place.space].some((p) => p.id === place.page));
  }, [pages, settled]);
  const newTab = useNewTabMenu((space, id) => void select(space, id));
  // "Open in new tab" in a row's page or agent menu (pageRows.tsx).
  const openInNewTab = (space: string, at: { page: string } | { agent: string }) =>
    newTab.inNewTab(() => void ("page" in at ? select(space, at.page) : selectAgent(space, at.agent)));
  // The sidebar's switch selects the tab of the other mode selected last,
  // with the conversation beside again if it was, showing the one it
  // showed. With no such tab only the sidebar changes: the tabs stay.
  const left = useLeft(mode, chatNow, showingChat);
  const sidebarMode = useSidebarMode(mode, tabs.strip.tabs[tabs.strip.at]?.id);
  const switchMode = (to: Mode) => {
    const at = tabs.lastIn(to);
    if (to === mode || at < 0) return sidebarMode.browse(to);
    const last = placeOf(tabs.strip.tabs[at]);
    const chatAt = chatOnReturn(last, left[to]);
    const was = chatAt !== "off" && left[to].showing;
    const showsIt = was && showingChat?.space === was.space && showingChat.chat === was.chat;
    const row = was && !showsIt && activityRows.find((r) => r.space === was.space && r.id === was.chat);
    if (chatAt !== "main") {
      const space = spaceOf(last) ?? current.path;
      withNext.current = () => {
        chatPlace.set(chatAt);
        if (row && row.space === space) setChatWith({ agent: row.agent, chat: row.id });
      };
    }
    tabs.select(at);
  };

  const step = (by: 1 | -1) => {
    const next = pageBeside(shownPages, selectedPage, by);
    if (next) void select(current.path, next);
  };

  const searchSpaces = spacesToSearch(open, current, pages, agents);
  const addPage = useAddPage({ spaces: open, pages, folders, create, onError: setError });

  // From ⌘K, or from a new tab (`inTab`), where what's chosen takes the tab's place, a page in the main pane.
  const runSearch = (action: SearchAction, inTab = false) => {
    setDialog(null);
    if (action.kind === "openPage") (inTab ? select : openPage)(action.space, action.id, action.reveal ?? null);
    else if (action.kind === "newChat") newChat(null, action.draft);
    else void create(current.path, null, action.title, action.database ? "database" : "page");
  };

  // What "[[" links to in the current space. One object, as the editors read it once per change.
  const shownAgents = currentAgents ?? NO_AGENTS;
  const linkable = useMemo<Linkable>(
    () => ({ pages: shownPages, agents: shownAgents, onPageCreated: reloadCurrent }),
    [shownPages, shownAgents, reloadCurrent],
  );

  // A link to a page goes there in the pane it's in (`beside`: it's in the
  // side pane), and from Work beside what's there. An agent's page, and
  // its skills, and tasks are always in the main pane.
  const openLink = async (href: string, beside = false) => {
    let list = shownPages;
    let target = linkTarget(href, list, shownAgents);
    // A page made a moment ago ("/page" in the editor, or by an agent) that the list doesn't have yet.
    if (target.kind === "none" && /\/page\.md([?#]|$)/.test(href)) {
      list = await reload(current.path);
      target = linkTarget(href, list, shownAgents);
    }
    log("info", "ui", `Link clicked: ${href} (${target.kind})`);
    if (target.kind === "page") {
      if (workOf(current.path, target.id, list)) void select(current.path, target.id, null, beside);
      else if (beside) side.open(target.id);
      else openPage(current.path, target.id, null, list);
    } else if (target.kind === "agent") void selectAgent(current.path, target.agent, beside);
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
    toggleChat: () => (chatKey(chatNow, !!side.shown) === "close" ? chatPlace.set("off") : showChat()),
    newChat: () => newChat(null),
    newPage: () => void create(current.path, null),
    newSubpage: selectedPage ? () => void create(current.path, selectedPage) : undefined,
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
      void page.current?.flush().then(() => all.forEach((w) => void spaceApi(w.path).syncNow()));
    },
    // The side pane's page fills the window; a row that does goes back
    // beside its database; or the conversation beside fills the window.
    togglePeek: side.shown
      ? () => openRow(side.shown!)
      : shownRow
        ? () => {
            const { space } = selected!;
            void select(space, shownRow.parent!).then(() =>
              side.put("library", { space, host: pageHost(shownRow.parent!), page: shownRow.id }),
            );
          }
        : chatNow === "side"
          ? () => void fillChat(true)
          : undefined,
    toggleDevPanel: dev.enabled ? dev.toggle : undefined,
    toggleDevPanelSize: dev.enabled ? dev.toggleSize : undefined,
  });

  // What the side pane shows: a page lies over the conversation there.
  const sideKind = side.shown || files.shown ? "page" : chatNow === "side" ? "chat" : null;
  // A conversation in view that finished is seen, in Activity too.
  const chatInView = showingChat && (chatMain || sideKind === "chat") ? showingChat : null;
  const finishedInView = chatInView && activityRows.find((r) => r.state === "finished" && r.space === chatInView.space && r.id === chatInView.chat);
  useEffect(() => seenChats.see(finishedInView), [finishedInView]);
  const { sideOver, columns } = useSidePaneLayout(
    sidebar.hidden ? 0 : sidebar.width,
    sideKind,
    chatWidth.width,
    sidePageWidth.width,
  );

  // What the window knows of task `id` of the space at hand, and what's done with it.
  const taskOf = (id: string) => ({
    task: tasks[current.path]?.find((t) => t.id === id), row: activityRows.find((r) => r.space === current.path && r.of?.task.id === id),
    chats: taskChats(id, current.path, chats[current.path] ?? [], activityRows), items: (inboxItems[current.path] ?? []).filter((i) => i.task === id),
    onOpenItem: (item: InboxItem) => openItem({ ...item, space: current.path }), onChanged: () => void reload(current.path), onError: setError,
  });
  // A task (TaskView.tsx), whose conversations open beside it.
  const taskView = (task: TaskSummary) => (
    <TaskView key={`${current.path}\n${task.id}`} {...taskOf(task.id)} task={task} agents={agents} showing={sideKind === "chat" ? showingChat : null}
      diskVersion={diskVersion} linkable={linkable} reader={reader} onChat={chatBeside} onOpenLink={openLink} onLoaded={onShown} />
  );
  // Across the top of the main pane, whatever it holds: back and forward, and its tabs.
  const tabBar = (
    <TabBar
      tabs={tabs}
      lists={{ pages, agents, chats }}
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
    <SpaceContext.Provider value={current.path}>
      <PageRowsContext.Provider value={{ actions: pageActions, agentActions: agentMenus, spaces: open, pages, agents, folders, openInNewTab }}>
      <div
        inert={adding}
        className={"layout" + (sidebar.hidden ? " sidebar-hidden" : "") + (sideOver ? " side-over" : "")}
        style={columns}
      >
        <Sidebar
          mode={sidebarMode.shown}
          onMode={switchMode}
          spaces={spaces}
          current={current}
          inboxCounts={inboxCounts}
          onSwitch={onSwitch}
          pages={pages}
          statuses={statuses}
          selected={selected}
          favorites={favoritePages(open, pages, agents)}
          agents={agents}
          openAgent={openAgent}
          onSelectAgent={(space, id) => void selectAgent(space, id)}
          onNewSkill={(space, agent, parent) => void newSkill(space, agent, parent)}
          onRunSkill={runSkill}
          onNewAgent={(space) => void newAgent(space)}
          inboxCount={shownInbox.length}
          inboxOpen={main?.kind === "inbox"}
          onOpenInbox={() => void openInbox()}
          activity={activityRows}
          showingChat={chatMain ? showingChat : null}
          onOpenChat={openActivity}
          openTask={openTask && { space: current.path, task: openTask.id }}
          activityOpen={main?.kind === "activity"}
          onOpenActivity={() => void openList("activity")}
          done={{ count: done.length, open: main?.kind === "done", onOpen: () => void openList("done") }}
          scheduled={{ open: main?.kind === "schedules", onOpen: () => void openList("schedules"), onNew: () => setDialog("schedule") }}
          talkedToLast={lastTalkedTo}
          onNewChat={newChat}
          collapsed={collapsed}
          onToggleFolder={toggleFolder}
          onSelect={(space, id) => void select(space, id)}
          folders={folders}
          onFoldersChanged={(space) => void reload(space)}
          onCreate={(space, parent, folder) => void create(space, parent, "", "page", null, folder ?? null)}
          onAdd={addPage.ask}
          onMove={(space, id, move) => void movePage(space, id, move)}
          onImport={(space, sources) => void importPages(space, sources)}
          onWorkspaceChange={updateInfo}
          onSpacesChange={changeSpaces}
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
        {!chatMain && (
          <main className="main">
            {tabBar}
            {main?.kind !== "new" && (
              <PageTitleBar
                space={current}
                trail={selectedPage ? trail(shownPages, selectedPage) : []}
                agent={openSkill?.agent ? shownAgents.find((a) => a.id === openSkill.agent) : undefined}
                onAgent={(id) => void selectAgent(current.path, id)}
                draftTitle={draftTitle && draftTitle.id === selectedPage ? draftTitle.title : null}
                // While the conversation isn't in sight: put away, or under a page in the side pane.
                ask={sideKind === "chat" ? undefined : <AskButton onOpen={showChat} />}
                onSelect={(id) => id !== selectedPage && void select(current.path, id)}
                display={openTask ? undefined : openDisplay}
                onDisplayChange={(key, value) => void changeDisplay(key, value)}
                // None for a task yet: what's done to a page (favorites, duplicating, moving) isn't for one.
                menu={openTask ? undefined : openPageSummary ? <SpacePageMenu space={current.path} page={openPageSummary} rename={() => page.current?.rename()} lock={pageLock} />
                  : openAgentSummary && <SpaceAgentMenu space={current.path} agent={openAgentSummary} rename={() => agentPage.current?.rename()} />}
              />
            )}
            {notices}
            <div className="main-scroll">
              {main?.kind === "new" ? (
                <NewTabSearch key={tabs.strip.at} spaces={searchSpaces} onAction={(action) => runSearch(action, true)} />
              ) : main?.kind === "schedules" ? (
                <SchedulesView
                  spaces={open}
                  agents={agents}
                  pages={pages}
                  onOpen={(space, id) => void select(space, id)}
                  onNew={() => setDialog("schedule")}
                  onChanged={(space) => void reload(space)}
                  onError={setError}
                />
              ) : main?.kind === "done" ? (
                <DoneTasksView tasks={done} agents={agents} spaces={open} onOpen={(space, id) => void select(space, id)} />
              ) : main?.kind === "activity" ? (
                <ActivityView
                  rows={activityRows}
                  agents={agents}
                  spaces={open}
                  onOpen={openActivity}
                  onDelete={(row) => void deleteChat(row)}
                />
              ) : main?.kind === "inbox" ? (
                <InboxView
                  items={shownInbox}
                  spaces={open}
                  agents={agents}
                  pages={pages}
                  open={main.item}
                  onOpen={openItem}
                  onDone={(item) => void doneItem(item)}
                  onAnswer={(given) => held.hold(given)}
                  onUndo={heldAnswers.length ? () => held.undo() : undefined}
                  onChat={(item) => chatBeside({ agent: item.agent, draft: chatAbout(item) })}
                  onOpenPage={(id) => openPage(current.path, id)}
                  onOpenLink={openLink}
                  tasks={tasks}
                  rows={activityRows}
                  onOpenTask={(space, task) => void select(space, task)}
                />
              ) : shownAgent ? (
                <AgentPage
                  key={`${shownAgent.space}\n${shownAgent.agent}`}
                  ref={agentPage}
                  id={shownAgent.agent}
                  space={current}
                  diskVersion={diskVersion}
                  onChat={() => chatBeside({ agent: shownAgent.agent })}
                  files={{ open: !!files.shown, toggle: files.toggle }}
                  onChanged={agentChanged}
                  onOpenLink={openLink}
                  onError={setError}
                  linkable={linkable}
                />
              ) : openTask ? (
                taskView(openTask)
              ) : selectedPage ? (
                <PageView
                  key={`${current.path}\n${selectedPage}`}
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
                    // An agent's page: its agent's page shows in its place.
                    if (openSkill?.agent) void selectAgent(current.path, openSkill.agent);
                    else setMain(null);
                    await reload(current.path);
                  }}
                  onError={setError}
                  onOpenPage={openRow}
                  onPeekPage={side.open}
                  reader={reader}
                  linkable={linkable}
                />
              ) : (
                listed && <NoPage hasPages={shownPages.length > 0} onNew={() => void create(current.path, null)} />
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
            onFill={() => openRow(side.id!)}
            onClose={side.close}
          />
        )}
        {files.agent && !side.id && (
          <FilesPane
            key={`${files.agent.space}\n${files.agent.agent}`}
            agent={files.agent.agent}
            name={agents[files.agent.space]?.find((a) => a.id === files.agent!.agent)?.name ?? "Agent"}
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
            // Chats belong to a space: another space shows its own.
            key={current.path}
            hidden={sideKind !== "chat" && !chatMain}
            opened={chatOpened}
            place={chatPane}
            tabs={chatMain ? tabBar : undefined}
            notices={chatMain ? notices : undefined}
            onFill={() => void fillChat(true)}
            width={chatWidth.width}
            onResize={chatWidth.setWidth}
            pages={shownPages}
            // What the conversation is about: the page in the other pane, or in Work's main pane a skill or a task.
            page={mode === "work" ? (side.shown ?? (openSkill || openTask ? selectedPage : null)) : selectedPage}
            spaceName={current.name}
            aiVersion={aiVersion}
            onBeforeAsk={flush}
            onOpenLink={(href) => void openLink(href, chatMain)}
            onOpenPage={(id) => openPage(current.path, id)}
            onOpenAgent={(id) => void selectAgent(current.path, id, true)}
            elsewhere={open.filter((w) => w.path !== current.path).map((w) => ({ space: w.path, name: w.name, agents: agents[w.path] ?? [] }))}
            onChatIn={(space, agent, draft) => newChat({ space, agent }, draft)}
            onConnect={() => openSettings("ai")}
            onClose={() => chatPlace.set("off")}
            startWith={chatWith}
            onStarted={clearChatWith}
            onShowing={onShowingChat}
            taskTop={(on, working) => <TaskTop on={on} working={working} {...taskOf(on.task)} chat={showingChat?.chat ?? null}
              onOpenTask={(id) => void select(current.path, id, null, true)} onOpenChat={openChat} />}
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
        {dialog === "search" && (
          <Search spaces={searchSpaces} onAction={runSearch} onClose={() => setDialog(null)} />
        )}
        {addPage.dialog}
        {dialog === "whatsNew" && <WhatsNew onClose={() => setDialog(null)} />}
        {dialog === "trash" && (
          <TrashView spaces={open} onRestored={(space, item) => (item.kind === "chat" ? listChats(space) : void reload(space))} onError={setError} onClose={() => setDialog(null)} />
        )}
        {dialog === "schedule" && (
          <NewSchedule spaces={open} agents={agents} pages={pages} onSaved={(space) => void reload(space)} onClose={() => setDialog(null)} />
        )}
        {dialog === "shortcuts" && <ShortcutsHelp devPanel={dev.enabled} onClose={() => setDialog(null)} />}
        {dialog === "settings" && (
          <SpaceContext.Provider value={current.path}>
            <Settings
              section={settingsSection}
              workspace={current}
              onWorkspaceChange={updateInfo}
              onSpacesChange={changeSpaces}
              onShowShortcuts={() => setDialog("shortcuts")}
              onClose={() => setDialog(null)}
            />
          </SpaceContext.Provider>
        )}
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
    </SpaceContext.Provider>
  );
}
