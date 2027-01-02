// @vitest-environment jsdom
// A task's header and its tabs (TaskHead.tsx, TaskTabs.tsx): its name, which
// a click renames; how many of its page's to-dos are ticked, which never
// says the task is done; what it has in the Inbox, as a link; and its chats
// and its page as tabs.
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InboxItem, ProjectSummary, TaskSummary } from "./api.ts";
import type { ActivityRow } from "./activity.ts";
import { TaskHead, type TaskHeadProps } from "./TaskHead.tsx";
import { TaskTabs, type TaskTabsProps, tabbed } from "./TaskTabs.tsx";
import { WorkspaceContext } from "./workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TASK: TaskSummary = {
  id: "ep42",
  title: "Ep. 42",
  made: 1,
  project: "video",
  done: null,
  todos: { ticked: 1, total: 3 },
};
const projects = [{ id: "video", name: "Video", icon: null }] as ProjectSummary[];
const chat = (id: string, title: string, asked: number, state: ActivityRow["state"] = "idle"): ActivityRow => ({ id, title, asked, agent: "video", task: "ep42", state });

let root: Root;
let host: HTMLElement;
/** What was asked of the backend about the task. */
let calls: unknown[][] = [];
const on = { onPage: vi.fn(), onOpenChat: vi.fn(), onNewChat: vi.fn(), onDeleteChat: vi.fn(), onOpenItem: vi.fn(), onChanged: vi.fn(), onError: vi.fn() };

beforeEach(() => {
  calls = [];
  mockIPC((cmd, args) => {
    const { workspace: _, ...rest } = args as Record<string, unknown>;
    if (cmd.startsWith("task_") || cmd === "rename_page") calls.push([cmd, rest]);
    return null;
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  Object.values(on).forEach((fn) => fn.mockClear());
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  clearMocks();
});

const head = (more: Partial<TaskHeadProps> = {}) =>
  act(async () => {
    const props = { task: TASK, projects, row: undefined, chats: [], chat: null, items: [], ...on, ...more };
    root.render(createElement(WorkspaceContext.Provider, { value: "/w" }, createElement(TaskHead, props)));
  });
const tabs = (more: Partial<TaskTabsProps> = {}) =>
  act(async () => {
    root.render(createElement(TaskTabs, { chats: [], chat: null, own: false, pageBeside: false, ...on, ...more }));
  });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text);
const click = (el: HTMLElement | undefined | null) => act(async () => el!.click());
const standing = () => host.querySelector(".task-standing")?.textContent ?? "";
/** The tabs that stand for a chat or the page, and those marked as showing. */
const tabNames = () => [...host.querySelectorAll("[role=tab]")].map((t) => t.textContent?.trim());
const selected = () => [...host.querySelectorAll("[role=tab][aria-selected=true]")].map((t) => t.textContent?.trim());

it("says how many of its page's to-dos are ticked, and nothing for a page without any", async () => {
  await head();
  expect(host.querySelector(".task-progress")?.textContent).toBe("1 of 3");
  expect(host.querySelector<HTMLElement>(".task-progress-bar i")?.style.width).toMatch(/^33\.3/);
  await head({ task: { ...TASK, todos: { ticked: 0, total: 0 } } });
  expect(host.querySelector(".task-progress")).toBeNull();
});

it("never says a task is done by its ticks: that's said with “Mark as done”, and a done task is opened again", async () => {
  await head({ task: { ...TASK, todos: { ticked: 3, total: 3 } } });
  expect(standing()).toContain("Video · Open · started ");
  await click(button("Mark as done"));
  expect(calls.pop()).toEqual(["task_finish", { task: "ep42" }]);

  await head({ task: { ...TASK, done: 9 } });
  expect(standing()).toContain("Video · Done");
  expect(button("Mark as done")).toBeUndefined();
  await click(button("Reopen"));
  expect(calls.pop()).toEqual(["task_reopen", { task: "ep42" }]);
});

it("links to what it has in the Inbox, and lists none of it over the conversation", async () => {
  await head();
  expect(host.querySelector(".task-inbox")).toBeNull();
  const items = ["a", "b"].map((id) => ({ agent: "video", id, title: `Pick ${id}`, task: "ep42" }) as InboxItem);
  await head({ items, row: { ...chat("c1", "Cut it", 1, "waiting"), of: { task: TASK, chats: [], items: 2 } } as ActivityRow });
  expect(standing()).toContain("Video · Waits for you · started ");
  expect(host.querySelector(".task-inbox")?.textContent).toBe("2 waiting in the Inbox");
  expect(host.textContent).not.toContain("Pick a");
  await click(host.querySelector<HTMLElement>(".task-inbox"));
  expect(on.onOpenItem).toHaveBeenCalledWith(items[0]);
});

it("renames the task from its name, and leaves it as it was on Esc", async () => {
  await head();
  expect(host.querySelector("h2")?.textContent).toBe("Ep. 42");
  const field = async () => {
    await click(button("Ep. 42"));
    return host.querySelector<HTMLInputElement>("[aria-label=\"The task's name\"]")!;
  };
  const type = (input: HTMLInputElement, text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, text);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  const key = (input: HTMLInputElement, name: string) => act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })));

  let input = await field();
  await type(input, "Ep. 42: worktrees");
  await key(input, "Escape");
  expect(host.querySelector("h2")?.textContent).toBe("Ep. 42");
  expect(calls).toEqual([]);

  input = await field();
  await type(input, " Ep. 42: worktrees ");
  await key(input, "Enter");
  expect(calls).toEqual([["rename_page", { id: "ep42", title: "Ep. 42: worktrees" }]]);
  expect(on.onChanged).toHaveBeenCalledTimes(1);
});

it("moves the conversation showing to the Trash, once it isn't answering", async () => {
  await head({ chats: [chat("c1", "Cut it", 1, "working")], chat: "c1" });
  expect(button("More for “Ep. 42”")).toBeUndefined();
  const idle = chat("c1", "Cut it", 1);
  await head({ chats: [idle], chat: "c1" });
  await click(button("More for “Ep. 42”"));
  await click([...host.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === "Move this chat to the Trash"));
  expect(on.onDeleteChat).toHaveBeenCalledWith(idle);
});

it("has a tab for each of its chats, the oldest first, with the one showing marked, and starts a new one", async () => {
  const chats = [chat("3", "Send the declines", 3), chat("1", "Run skill “Triage”", 1)];
  await tabs({ chats, chat: "3" });
  expect(tabNames()).toEqual(["Run skill “Triage”", "Send the declines", "Page"]);
  expect(selected()).toEqual(["Send the declines"]);
  await click(button("Send the declines"));
  expect(on.onOpenChat).not.toHaveBeenCalled();
  await click(button("Run skill “Triage”"));
  expect(on.onOpenChat).toHaveBeenCalledWith(chats[1]);
  await click(button("New chat"));
  expect(on.onNewChat).toHaveBeenCalledTimes(1);

  // A new chat, not asked in yet, has a tab of its own.
  await tabs({ chats, chat: null });
  expect(tabNames()).toEqual(["Run skill “Triage”", "Send the declines", "New chat", "Page"]);
  expect(selected()).toEqual(["New chat"]);
  expect(button("New chat")).toBeUndefined();
});

it("keeps the oldest chats under “2 more” when there are many, and the one showing always has a tab", async () => {
  const chats = ["6", "5", "4", "3", "2", "1"].map((id) => chat(id, `Chat ${id}`, Number(id)));
  expect(tabbed(chats, "6").tabs.map((c) => c.id)).toEqual(["3", "4", "5", "6"]);
  expect(tabbed(chats, "1")).toEqual({ tabs: [chats[5], chats[2], chats[1], chats[0]], rest: [chats[4], chats[3]] });
  expect(tabbed(chats.slice(0, 4), "3").rest).toEqual([]);

  await tabs({ chats, chat: "6" });
  expect(tabNames()).toEqual(["Chat 3", "Chat 4", "Chat 5", "Chat 6", "Page"]);
  await click(button("2 more"));
  const rest = [...host.querySelectorAll<HTMLElement>("[role=menuitem]")];
  expect(rest.map((i) => i.textContent)).toEqual(["Chat 1", "Chat 2"]);
  await click(rest[0]);
  expect(on.onOpenChat).toHaveBeenCalledWith(chats[5]);
});

it("shows its page from “Page”, which is gone while the page is beside, and marked while the page shows in the chats' place", async () => {
  const chats = [chat("c1", "Cut it", 1)];
  await tabs({ chats, chat: "c1" });
  await click(button("Page"));
  expect(on.onPage).toHaveBeenCalledTimes(1);

  await tabs({ chats, chat: "c1", pageBeside: true });
  expect(tabNames()).toEqual(["Cut it"]);

  // Its page in the conversation's place: no chat is marked, and a task without one still starts one.
  await tabs({ chats, own: true });
  expect(selected()).toEqual(["Page"]);
  await click(button("Page"));
  expect(on.onPage).toHaveBeenCalledTimes(1);
  await tabs({ own: true });
  expect(tabNames()).toEqual(["Page"]);
  await click(button("New chat"));
  expect(on.onNewChat).toHaveBeenCalledTimes(1);
});
