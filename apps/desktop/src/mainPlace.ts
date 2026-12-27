// What the main pane holds and where the conversation is, and the moves
// that change them (product-design.md, "One workspace in a window"). Each
// move saves the open page before the main pane shows something else.
import { type RefObject, useCallback, useRef, useState } from "react";
import { type ActivityRow, currentStep, stepChat, stepChats, taskChats } from "./activity.ts";
import type { ChatSummary, InboxItem, OnTask, TaskSummary } from "./api.ts";
import { useChatPlace } from "./conversationPlace.ts";
import type { MainPlace } from "./history.ts";
import type { ItemRef } from "./inbox.ts";
import type { Mode } from "./modes.ts";
import { WORK_HOST } from "./panes.ts";
import type { PageViewHandle } from "./PageView.tsx";
import { chatPlace } from "./preferences.ts";
import type { useSidePage } from "./sidePane.ts";

/** What a chat starts with: who it's with, and an existing chat, a draft or a question to ask. */
export type ChatWith = { agent: string | null; chat?: string; draft?: string; ask?: string; task?: OnTask };

/** What shows the conversation `chat`; its task at once too, so the task's top stays as one step's gives way to another's. */
export const withChat = ({ id, agent, task, step }: Pick<ChatSummary, "id" | "agent" | "task" | "step">): ChatWith => ({
  agent,
  chat: id,
  task: task && step ? { task, step } : undefined,
});

/** The main pane's place and the conversation's, as state; `mainMoves` changes them. */
export function useMainPlace() {
  // What the main pane holds, unless the conversation fills it: a page (an
  // agent's skill too), an agent's page, the Inbox, a list, a new tab.
  const [main, setMain] = useState<MainPlace | null>(null);
  const selected = main?.kind === "page" ? main : null;
  // Text to select once the open page loads, when it was opened from a search.
  const [reveal, setReveal] = useState<string | null>(null);
  const chat = useChatPlace(!!main);
  // Bumped to put the keyboard in the conversation.
  const [chatOpened, setChatOpened] = useState(0);
  // A new chat with an agent (or one making an agent), until the chat has started it.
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
    openAgent: main?.kind === "agent" ? main.agent : null,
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
  { page, side, tasks, chats, rows, items, takeNewTab, inNewTab }: {
    page: RefObject<PageViewHandle | null>;
    side: ReturnType<typeof useSidePage>;
    tasks: TaskSummary[];
    chats: ChatSummary[];
    /** The workspace's tasks and chats as rows (activity.ts), and its Inbox items: they say which step a task is at. */
    rows: ActivityRow[];
    items: InboxItem[];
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

  // A task at a step that shows without a conversation, or its notes, with nothing beside it.
  const showTask = (task: string, what: { step?: string; notes?: true }) =>
    afterSave(() => {
      side.put("library", null);
      if (chatPlace.get() === "side") chatPlace.set("off");
      setReveal(null);
      setMain({ kind: "page", page: task, ...what });
    });

  // A task, at `step` or the one it's at now (activity.ts): the step's
  // conversation, filling the window, or without one the step itself. It
  // opens the same way from everywhere.
  const openTask = (task: TaskSummary, step?: string) => {
    const under = taskChats(task.id, chats, rows);
    const at = step ?? currentStep(task, under, items.filter((i) => i.task === task.id))?.id;
    const own = at && stepChat(stepChats(task, at, under));
    return own ? fillChat(false, withChat(own)) : showTask(task.id, at ? { step: at } : { notes: true });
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
    // A page, or a task at its current step.
    select: (id: string | null, find: string | null = null, keepChat = false) => {
      const task = tasks.find((t) => t.id === id);
      return task ? openTask(task) : showPage(id, find, keepChat);
    },
    // An agent's page.
    selectAgent: (id: string, keepChat = false) =>
      afterSave(() => {
        if (keepChat) keepChatBeside();
        setMain({ kind: "agent", agent: id });
      }),
    // The Inbox, in place of a page: its list, or with `item` one item.
    // Only what says which item it is: the history compares places.
    openInbox: (item: ItemRef | null = null) =>
      afterSave(() => setMain({ kind: "inbox", item: item && { agent: item.agent, id: item.id } })),
    // The chats of no task, every schedule, or every done task, in place of a page.
    openList: (kind: "chats" | "schedules" | "done") => afterSave(() => setMain({ kind })),
    // A new tab in `to`'s main pane (`fresh`: beside the tabs there are), or one shown again.
    openBlank: (to: Mode, fresh = false) =>
      afterSave(() => {
        setMain({ kind: "new", mode: to });
        if (fresh) inNewTab();
      }),
  };
}
