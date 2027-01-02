// What the main pane holds and where the conversation is, and the moves
// that change them (product-design.md, "One workspace in a window"). Each
// move saves the open page before the main pane shows something else.
import { type RefObject, useCallback, useRef, useState } from "react";
import { type ActivityRow, taskChat, taskChats } from "./activity.ts";
import type { ChatSummary, TaskSummary } from "./api.ts";
import { useChatPlace } from "./conversationPlace.ts";
import type { MainPlace } from "./history.ts";
import type { ItemRef } from "./inbox.ts";
import type { Mode } from "./modes.ts";
import { WORK_HOST } from "./panes.ts";
import type { PageViewHandle } from "./PageView.tsx";
import { chatPlace } from "./preferences.ts";
import type { useSidePage } from "./sidePane.ts";

/** What a chat starts with: who it's with, and an existing chat, a draft or a question to ask. */
export type ChatWith = { agent: string | null; chat?: string; draft?: string; ask?: string; task?: string };

/** What shows the conversation `chat`; its task at once too, so the task's header stays as one of its conversations gives way to another. */
export const withChat = ({ id, agent, task }: Pick<ChatSummary, "id" | "agent" | "task">): ChatWith => ({
  agent,
  chat: id,
  task: task ?? undefined,
});

/** The main pane's place and the conversation's, as state; `mainMoves` changes them. */
export function useMainPlace() {
  // What the main pane holds, unless the conversation fills it: a page (a
  // project's skill too), a project's page, the Inbox, a list, a new tab.
  const [main, setMain] = useState<MainPlace | null>(null);
  const selected = main?.kind === "page" ? main : null;
  // Text to select once the open page loads, when it was opened from a search.
  const [reveal, setReveal] = useState<string | null>(null);
  const chat = useChatPlace(!!main);
  // Bumped to put the keyboard in the conversation.
  const [chatOpened, setChatOpened] = useState(0);
  // A new chat with a project's agent (or one making a project), until the chat has started it.
  const [chatWith, setChatWith] = useState<ChatWith | null>(null);
  const clearChatWith = useCallback(() => setChatWith(null), []);
  // The chat the conversation shows; null: a new one.
  const [showingChat, setShowingChat] = useState<string | null>(null);
  // What the switch between the modes asked for, done with the next move.
  const withNext = useRef<(() => void) | null>(null);
  return {
    main,
    setMain,
    selected,
    // Stable for the open page: its views reread when these change.
    selectedPage: selected?.page ?? null,
    openProject: main?.kind === "project" ? main.project : null,
    reveal,
    setReveal,
    ...chat,
    chatOpened,
    setChatOpened,
    chatWith,
    setChatWith,
    clearChatWith,
    showingChat,
    setShowingChat,
    withNext,
  };
}

type MainPlaceState = ReturnType<typeof useMainPlace>;

/**
 * The moves between places. `takeNewTab`: whether the move opens a tab
 * (a ⌘-click in the sidebar, or its "Open in new tab"); `inNewTab` opens it.
 */
export function mainMoves(
  at: MainPlaceState,
  { page, side, tasks, chats, rows, takeNewTab, inNewTab }: {
    page: RefObject<PageViewHandle | null>;
    side: ReturnType<typeof useSidePage>;
    tasks: TaskSummary[];
    chats: ChatSummary[];
    /** The workspace's tasks and chats as rows (activity.ts): they say which of a task's conversations waits or works. */
    rows: ActivityRow[];
    takeNewTab: () => boolean;
    inNewTab: () => void;
  },
) {
  const { setMain, setReveal, setChatWith, setShowingChat, setChatOpened, withNext } = at;

  // Before the main pane shows something else: the open page is saved, and
  // what the switch between the modes asked for happens with the change.
  const afterSave = async (change: () => void) => {
    const fresh = takeNewTab();
    await page.current?.flush();
    // In one step, so the window never shows the one without the other.
    withNext.current?.();
    withNext.current = null;
    change();
    if (fresh) inNewTab();
  };

  // What's opened from the conversation that fills the window, or from the
  // page beside it, takes the main pane without putting the conversation
  // away: that moves beside it.
  const keepChatBeside = () => {
    if (chatPlace.get() === "main") chatPlace.set("side");
  };

  // Show the conversation, with the keyboard in it: beside what's open,
  // in place of a page that was there, unless it fills the window already.
  const showChat = () => {
    if (!at.chatMain) {
      side.close();
      chatPlace.set("side");
    }
    setChatOpened((n) => n + 1);
  };

  // A page in the main pane. `keepChat`: see `keepChatBeside`.
  const showPage = (id: string | null, find: string | null = null, keepChat = false) =>
    afterSave(() => {
      if (keepChat && id) keepChatBeside();
      side.put("library", null);
      setReveal(find);
      setMain(id ? { kind: "page", page: id } : null);
    });

  // The conversation in the main pane, with the window's width, in place
  // of what was there. `swap`: from "Fill the window" on a conversation
  // beside a page, which crosses to Work with the two in each other's place.
  // `start`: what the chat starts with, set in the same step, so what was
  // there is never shown with it.
  const fillChat = (swap = false, start?: ChatWith) =>
    afterSave(() => {
      if (start) {
        setChatWith(start);
        // Which chat it is, known now: the history takes it in this step.
        setShowingChat(start.chat ?? null);
      }
      if (swap && at.selected) side.put("work", { host: WORK_HOST, page: at.selected.page });
      setMain(null);
      chatPlace.set("main");
      setChatOpened((n) => n + 1);
    });

  // A task's page filling the main pane, under its header, in place of a
  // conversation: from "Fill the window" on its page beside one, and for a
  // task without a conversation on this device.
  const showTask = (task: string) =>
    afterSave(() => {
      side.put("library", null);
      if (chatPlace.get() === "side") chatPlace.set("off");
      setReveal(null);
      setMain({ kind: "page", page: task, notes: true });
    });

  // A task: its conversation that waits or works, or its newest
  // (activity.ts), filling the window, or without one its page. It
  // opens the same way from everywhere.
  const openTask = (task: TaskSummary) => {
    const own = taskChat(taskChats(task.id, chats, rows));
    return own ? fillChat(false, withChat(own)) : showTask(task.id);
  };

  return {
    showChat,
    showTask,
    openTask,
    fillChat,
    // The conversation beside what's open, starting with `start`.
    chatBeside: (start: ChatWith) => {
      setChatWith(start);
      showChat();
    },
    // Nothing at all, with the last tab closed: Library's empty pane, the conversation put away from it.
    showNothing: () =>
      afterSave(() => {
        side.put("library", null);
        setMain(null);
        if (chatPlace.get() === "main") chatPlace.set("off");
      }),
    // A page, or a task where it is now.
    select: (id: string | null, find: string | null = null, keepChat = false) => {
      const task = tasks.find((t) => t.id === id);
      return task ? openTask(task) : showPage(id, find, keepChat);
    },
    // A project's page.
    selectProject: (id: string, keepChat = false) =>
      afterSave(() => {
        if (keepChat) keepChatBeside();
        setMain({ kind: "project", project: id });
      }),
    // The Inbox, in place of a page: its list, or with `item` one item.
    // Only what says which item it is: the history compares places.
    openInbox: (item: ItemRef | null = null) =>
      afterSave(() => setMain({ kind: "inbox", item: item && { agent: item.agent, id: item.id } })),
    // All the work, in place of a page.
    openDone: () => afterSave(() => setMain({ kind: "done" })),
    // A new tab in `to`'s main pane (`fresh`: beside the tabs there are), or one shown again.
    openBlank: (to: Mode, fresh = false) =>
      afterSave(() => {
        setMain({ kind: "new", mode: to });
        if (fresh) inNewTab();
      }),
  };
}
