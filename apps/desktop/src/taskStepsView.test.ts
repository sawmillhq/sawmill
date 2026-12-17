// @vitest-environment jsdom
// A task's steps in its view: what the person can do with each, and what
// that asks for (TaskSteps.tsx).
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentSummary, PageSummary, TaskStep, TaskSummary } from "./api.ts";
import { TaskSteps } from "./TaskSteps.tsx";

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
const on = { onChat: vi.fn(), onDone: vi.fn(), onEdit: vi.fn(), onOpenPage: vi.fn() };

beforeEach(() => {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  Object.values(on).forEach((fn) => fn.mockClear());
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const show = (task = TASK) => act(() => root.render(createElement(TaskSteps, { task, chats: [], agents, pages, showing: null, ...on })));
const rows = () => [...host.querySelectorAll<HTMLElement>(".task-step")];
const button = (within: ParentNode, text: string) => [...within.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent === text || b.getAttribute("aria-label") === text);
const click = (el: HTMLElement | undefined) => act(() => el!.click());
/** Pick `item` in the "…" menu of the step titled `title`. */
const more = (title: string, item: string) => {
  click(button(host, `More for “${title}”`));
  click(button(host.querySelector("[role=menu]")!, item));
};
const type = (field: HTMLInputElement, text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });

it("starts an agent's step that hasn't started with its skill, and says a person's is done", () => {
  show();
  const [script, record, edit] = rows();
  // What a done step made is there to look at.
  click(button(script, "Script for Ep. 42"));
  expect(on.onOpenPage).toHaveBeenCalledWith("draft");
  expect(button(script, "Start") ?? button(script, "Mark done")).toBeUndefined();

  click(button(record, "Mark done"));
  expect(on.onDone).toHaveBeenCalledWith({ task: "ep42", step: "record" });
  expect(button(record, "Start")).toBeUndefined();

  click(button(edit, "Start"));
  expect(on.onChat).toHaveBeenCalledWith({ agent: "cutter", task: { task: "ep42", step: "edit" }, ask: "Do your skill “Rough cut” now." });
  // Until it has started, "Start" is the way in; the menu still says it's done.
  expect(button(edit, "New chat on this step")).toBeUndefined();
  more("Edit", "Mark done");
  expect(on.onDone).toHaveBeenLastCalledWith({ task: "ep42", step: "edit" });
});

it("adds a step, renames one, and says who does it: a person, or an agent and one of its skills", () => {
  show();
  const add = host.querySelector<HTMLInputElement>("[aria-label='Add a step']")!;
  type(add, "  Thumbnail ");
  click(button(host, "Add"));
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "add", title: "Thumbnail", agent: null, skill: null });
  expect(add.value).toBe("");

  more("Record", "Rename");
  const name = host.querySelector<HTMLInputElement>("[aria-label=\"The step's title\"]")!;
  type(name, "Record it");
  act(() => name.blur());
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "rename", step: "record", title: "Record it" });

  // "You" for a person's step; the list has each agent and, under it, its skills.
  click(button(rows()[1], "You"));
  const who = [...host.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
  expect(who.map((w) => [w.textContent, w.getAttribute("aria-checked")])).toEqual([
    ["You", "true"],
    ["Script coach", "false"],
    ["Video editor", "false"],
    ["Rough cut", "false"],
  ]);
  click(who[3]);
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "assign", step: "record", agent: "cutter", skill: "cut" });
});

it("moves, skips, opens again and removes a step from its menu, by what the step allows", () => {
  show();
  const items = (title: string) => {
    click(button(host, `More for “${title}”`));
    const labels = [...host.querySelectorAll("[role=menu] [role=menuitem]")].map((i) => i.textContent);
    click(button(host, `More for “${title}”`));
    return labels;
  };
  // A done step: only opened again; the first can't go up, the last can't go down.
  expect(items("Script")).toEqual(["Rename", "Move down", "Open again"]);
  expect(items("Record")).toEqual(["Rename", "Move up", "Move down", "Skip", "Remove"]);
  expect(items("Edit")).toEqual(["Rename", "Mark done", "Move up", "Skip", "Remove"]);

  more("Record", "Move down");
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "move", to: 2, step: "record" });
  more("Record", "Skip");
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "skip", step: "record" });
  more("Script", "Open again");
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "reopen", step: "script" });
  more("Edit", "Remove");
  expect(on.onEdit).toHaveBeenLastCalledWith({ kind: "remove", step: "edit" });
});

it("leaves the steps of a task marked done as they are", () => {
  show({ ...TASK, done: 9, steps: TASK.steps.map((s) => (s.done ? s : { ...s, skipped: 9 })) });
  expect(host.querySelector("[aria-label='Add a step']")).toBeNull();
  expect(host.querySelector(".task-step-more")).toBeNull();
  expect(rows()[1].querySelector(".task-step-who")?.tagName).toBe("SPAN");
});
