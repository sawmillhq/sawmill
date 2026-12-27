// @vitest-environment jsdom
// A task at one of its steps: the steps as dots, and what the person can do
// with the one that shows (TaskTop.tsx, TaskView.tsx).
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentSummary, PageSummary, TaskStep, TaskSummary } from "./api.ts";
import type { ActivityRow } from "./activity.ts";
import { TaskTop, type TaskTopProps } from "./TaskTop.tsx";
import { TaskView } from "./TaskView.tsx";
import { WorkspaceContext } from "./workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const step = (id: string, title: string, agent: string | null, more: Partial<TaskStep> = {}): TaskStep => ({
  id,
  title,
  agent,
  skill: null,
  done: null,
  result: null,
  pages: [],
  skipped: null,
  ...more,
});
const TASK: TaskSummary = {
  id: "ep42",
  title: "Ep. 42",
  made: 1,
  done: null,
  steps: [
    step("script", "Script", "coach", { done: 2, result: "1,840 words", pages: ["draft"] }),
    step("record", "Record", null),
    step("edit", "Edit", "cutter", { skill: "cut" }),
  ],
};
const agents = [
  { id: "coach", name: "Script coach", icon: null },
  { id: "cutter", name: "Video editor", icon: null },
] as AgentSummary[];
const pages = [
  { id: "cut", title: "Rough cut", kind: "skill", agent: "cutter" },
  { id: "draft", title: "Script for Ep. 42", kind: "page" },
] as PageSummary[];

let root: Root;
let host: HTMLElement;
/** What was asked of the backend about the task. */
let calls: unknown[][] = [];
const on = { onOpenStep: vi.fn(), onOpenNotes: vi.fn(), onOpenChat: vi.fn(), onNewChat: vi.fn(), onDeleteChat: vi.fn(), onOpenItem: vi.fn(), onOpenPage: vi.fn(), onChanged: vi.fn(), onError: vi.fn() };

beforeEach(() => {
  calls = [];
  mockIPC((cmd, args) => {
    if (cmd === "read_page") return { body: "" };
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

/** The task at `step`, with its top and, without a conversation, the step under it. */
const show = (step: string, more: Partial<TaskTopProps> = {}) =>
  act(async () => {
    const props = { task: TASK, step, row: undefined, chats: [], chat: null, items: [], agents, pages, diskVersion: 0, ...on, ...more };
    root.render(
      createElement(
        WorkspaceContext.Provider,
        { value: "/w" },
        createElement(TaskTop, props),
        createElement(TaskView, { ...props, linkable: { pages: [], agents: [], onPageCreated: () => {} }, reader: {} as never, onOpenLink: () => {} }),
      ),
    );
  });
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text || b.getAttribute("aria-label") === text);
const click = (el: HTMLElement | undefined) => act(async () => el!.click());
/** Pick `item` in the "…" menu of the step titled `title`. */
const more = async (title: string, item: string) => {
  await click(button(`More for “${title}”`));
  await click([...host.querySelectorAll<HTMLElement>("[role=menuitem]")].find((i) => i.textContent === item));
};
const type = (field: HTMLInputElement, text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

it("shows the steps as dots, with a check on what's done, and leads to an earlier or a later one", async () => {
  await show("record");
  const dots = [...host.querySelectorAll<HTMLButtonElement>(".task-dot-step")];
  expect(dots.map((d) => [d.getAttribute("aria-label"), d.getAttribute("aria-current")])).toEqual([
    ["Script: Done: 1,840 words", null],
    ["Record: Not started", "step"],
    ["Edit: Not started", null],
    ["Add a step", null],
  ]);
  expect(dots.map((d) => !!d.querySelector(".lucide-check"))).toEqual([true, false, false, false]);
  await click(dots[0]);
  await click(dots[2]);
  expect(on.onOpenStep.mock.calls).toEqual([["script"], ["edit"]]);
});

it("says what to do about a step without a conversation: start an agent's, mark a person's done and go on", async () => {
  // What a done step made is there to look at, and the next step a click away.
  await show("script");
  await click(button("Script for Ep. 42"));
  expect(on.onOpenPage).toHaveBeenCalledWith("draft");
  expect(host.querySelector(".chat-task-result")?.textContent).toBe("1,840 words");
  expect(button("Start") ?? button("Mark done")).toBeUndefined();
  await click(button("Next: Record"));
  expect(on.onOpenStep).toHaveBeenLastCalledWith("record");

  await show("record");
  expect(button("Start")).toBeUndefined();
  await click(button("Mark done"));
  expect(calls).toEqual([["task_done", { task: "ep42", step: "record" }]]);
  expect(on.onOpenStep).toHaveBeenLastCalledWith("edit");

  await show("edit");
  await click(button("Start"));
  expect(on.onNewChat).toHaveBeenLastCalledWith({ agent: "cutter", task: { task: "ep42", step: "edit" }, ask: "Do your skill “Rough cut” now." });
  await click(button("New chat on this step"));
  expect(on.onNewChat).toHaveBeenLastCalledWith({ agent: "cutter", task: { task: "ep42", step: "edit" } });
});

it("adds a step, renames one, and says who does it: a person, or an agent and one of its skills", async () => {
  await show("record");
  await click(button("Add a step"));
  const add = host.querySelector<HTMLInputElement>("[aria-label=\"The new step's title\"]")!;
  await type(add, "  Thumbnail ");
  await click([...host.querySelectorAll<HTMLElement>(".task-step-add button")][0]);
  expect(calls.pop()).toEqual(["task_edit", { task: "ep42", change: { kind: "add", title: "Thumbnail", agent: null, skill: null } }]);
  expect(add.value).toBe("");

  await more("Record", "Rename");
  const name = host.querySelector<HTMLInputElement>("[aria-label=\"The step's title\"]")!;
  await type(name, "Record it");
  await act(async () => name.blur());
  expect(calls.pop()).toEqual(["task_edit", { task: "ep42", change: { kind: "rename", step: "record", title: "Record it" } }]);

  await click(button("You"));
  const who = [...host.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
  expect(who.map((w) => [w.textContent, w.getAttribute("aria-checked")])).toEqual([
    ["You", "true"],
    ["Script coach", "false"],
    ["Video editor", "false"],
    ["Rough cut", "false"],
  ]);
  await click(who[3]);
  expect(calls.pop()).toEqual(["task_edit", { task: "ep42", change: { kind: "assign", step: "record", agent: "cutter", skill: "cut" } }]);
});

it("moves, skips, opens again and removes a step from its menu, by what the step allows", async () => {
  const items = async (step: string, title: string) => {
    await show(step);
    await click(button(`More for “${title}”`));
    const labels = [...host.querySelectorAll("[role=menu] [role=menuitem]")].map((i) => i.textContent);
    await click(button(`More for “${title}”`));
    return labels;
  };
  expect(await items("script", "Script")).toEqual(["New chat on this step", "Rename", "Move later", "Open again"]);
  expect(await items("record", "Record")).toEqual(["New chat on this step", "Rename", "Move earlier", "Move later", "Skip", "Remove"]);
  expect(await items("edit", "Edit")).toEqual(["New chat on this step", "Rename", "Move earlier", "Skip", "Remove"]);
  await more("Edit", "Move earlier");
  expect(calls.pop()).toEqual(["task_edit", { task: "ep42", change: { kind: "move", to: 1, step: "edit" } }]);
});

it("moves a step's conversation to the Trash, once it isn't answering", async () => {
  const chat = (state: ActivityRow["state"]): ActivityRow => ({ id: "c1", title: "Cut it", asked: 1, agent: "cutter", task: "ep42", step: "edit", state });
  await show("edit", { chats: [chat("working")], chat: "c1" });
  await click(button("More for “Edit”"));
  expect(host.querySelector("[role=menu]")?.textContent).not.toContain("Trash");
  await click(button("More for “Edit”"));
  await show("edit", { chats: [chat("done")], chat: "c1" });
  await more("Edit", "Move this chat to the Trash");
  expect(on.onDeleteChat).toHaveBeenCalledWith(chat("done"));
});

it("leaves the steps of a task marked done as they are", async () => {
  await show("record", { task: { ...TASK, done: 9, steps: TASK.steps.map((s) => (s.done ? s : { ...s, skipped: 9 })) } });
  expect(button("Add a step")).toBeUndefined();
  expect(button("Reopen")).toBeDefined();
  expect(host.querySelector(".task-step-who")?.tagName).toBe("SPAN");
  await click(button("More for “Record”"));
  expect([...host.querySelectorAll("[role=menuitem]")].map((i) => i.textContent)).toEqual(["New chat on this step"]);
});
