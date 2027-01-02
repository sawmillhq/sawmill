// @vitest-environment jsdom
// A task's top: how many of its page's to-dos are ticked, which never says
// the task is done, "Page", which opens its page beside the conversation,
// and what a task without a conversation on this device shows over its
// page (TaskTop.tsx, TaskStart.tsx).
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectSummary, TaskSummary } from "./api.ts";
import type { ActivityRow } from "./activity.ts";
import { TaskTop, type TaskTopProps } from "./TaskTop.tsx";
import { TaskStart } from "./TaskStart.tsx";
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

let root: Root;
let host: HTMLElement;
/** What was asked of the backend about the task. */
let calls: unknown[][] = [];
const on = { onPage: vi.fn(), onOpenChat: vi.fn(), onNewChat: vi.fn(), onDeleteChat: vi.fn(), onOpenItem: vi.fn(), onChanged: vi.fn(), onError: vi.fn() };

beforeEach(() => {
  calls = [];
  mockIPC((cmd, args) => {
    const { workspace: _, ...rest } = args as Record<string, unknown>;
    if (cmd.startsWith("task_")) calls.push([cmd, rest]);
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

/** The task's top and, as without a conversation, how to start one under it. */
const show = (more: Partial<TaskTopProps> = {}) =>
  act(async () => {
    const props = { task: TASK, own: true, pageBeside: false, row: undefined, chats: [], chat: null, items: [], ...on, ...more };
    root.render(
      createElement(
        WorkspaceContext.Provider,
        { value: "/w" },
        createElement(TaskTop, props),
        createElement(TaskStart, { task: props.task, projects, onNewChat: on.onNewChat }),
      ),
    );
  });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text || b.getAttribute("aria-label") === text);
const click = (el: HTMLElement | undefined | null) => act(async () => el!.click());
/** What the "…" menu of the task `title` offers. */
const menu = async (title: string) => {
  await click(button(`More for “${title}”`));
  return [...host.querySelectorAll<HTMLElement>("[role=menu] [role=menuitem]")];
};
/** Pick `item` in the "…" menu of `title`. */
const more = async (title: string, item: string) => click((await menu(title)).find((i) => i.textContent === item));
it("says how many of its page's to-dos are ticked, and nothing for a page without any; the checklist of its own is gone", async () => {
  await show();
  expect(host.querySelector(".chat-task-standing")?.textContent).toContain("Open · 1 of 3 ticked");
  expect(host.querySelector("input[type=checkbox]")).toBeNull();
  expect(button("Add a checklist")).toBeUndefined();
  await show({ task: { ...TASK, todos: { ticked: 0, total: 0 } } });
  expect(host.querySelector(".chat-task-standing")?.textContent).not.toContain("ticked");
});

it("never says a task is done by its ticks: that's said with “Mark as done”, and a done task says what is ticked too", async () => {
  await show({ task: { ...TASK, todos: { ticked: 3, total: 3 } } });
  expect(host.querySelector(".chat-task-standing")?.textContent).toContain("Open · 3 of 3 ticked");
  await click(button("Mark as done"));
  expect(calls.pop()).toEqual(["task_finish", { task: "ep42" }]);

  await show({ task: { ...TASK, done: 9 } });
  expect(host.querySelector(".chat-task-standing")?.textContent).toContain("Done · 1 of 3 ticked");
  expect(button("Mark as done")).toBeUndefined();
  await click(button("Reopen"));
  expect(calls.pop()).toEqual(["task_reopen", { task: "ep42" }]);
});

it("starts a conversation with its project's agent in a task that has none here", async () => {
  await show();
  expect(host.querySelector(".task-start")?.textContent).toContain("no conversation on this device");
  await click(button("New chat with Video"));
  expect(on.onNewChat).toHaveBeenLastCalledWith({ agent: "video", task: "ep42" });
  await more("Ep. 42", "New chat in this task");
  expect(on.onNewChat).toHaveBeenCalledTimes(2);
});

it("moves the conversation showing to the Trash, once it isn't answering", async () => {
  const chat = (state: ActivityRow["state"]): ActivityRow => ({ id: "c1", title: "Cut it", asked: 1, agent: "video", task: "ep42", state });
  await show({ own: false, chats: [chat("working")], chat: "c1" });
  expect((await menu("Ep. 42")).map((i) => i.textContent)).toEqual(["New chat in this task"]);
  await click(button("More for “Ep. 42”"));
  await show({ own: false, chats: [chat("idle")], chat: "c1" });
  await more("Ep. 42", "Move this chat to the Trash");
  expect(on.onDeleteChat).toHaveBeenCalledWith(chat("idle"));
});

it("opens its page beside the conversation and closes it there, and over its page leads back to the conversation", async () => {
  const chat: ActivityRow = { id: "c1", title: "Cut it", asked: 1, agent: "video", task: "ep42", state: "idle" };
  await show({ own: false, chats: [chat], chat: "c1" });
  expect(host.querySelector("h2")?.textContent).toBe("Ep. 42");
  expect(button("Page")?.getAttribute("aria-expanded")).toBe("false");
  await click(button("Page"));
  expect(on.onPage).toHaveBeenCalledTimes(1);
  await show({ own: false, chats: [chat], chat: "c1", pageBeside: true });
  expect(button("Page")).toBeUndefined();
  expect(button("Close page")?.getAttribute("aria-expanded")).toBe("true");

  // Filling the pane, the page has the name, and the top the way back.
  await show({ own: true, chats: [chat] });
  expect(host.querySelector("h2")).toBeNull();
  expect(button("Page")).toBeUndefined();
  await click(button("Back to conversation"));
  expect(on.onOpenChat).toHaveBeenCalledWith(chat);
});
