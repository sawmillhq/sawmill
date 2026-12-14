import { expect, test } from "vitest";
import type { ActivityRow } from "./activity.ts";
import type { TaskStep, TaskSummary } from "./api.ts";
import type { SpaceItem } from "./inbox.ts";
import { byTask, overview, stepsDone } from "./inboxTasks.ts";

const item = (id: string, task: string | null, space = "/a"): SpaceItem => ({
  id,
  agent: "email",
  title: id,
  summary: "",
  needs: "Look",
  about: [],
  blocks: [],
  decision: null,
  changed: null,
  made: 100,
  updated: 100,
  task,
  step: null,
  space,
});

const step = (id: string, done: number | null = null, result: string | null = null): TaskStep => ({
  id,
  title: id,
  agent: "email",
  skill: null,
  done,
  result,
  skipped: null,
});

const task = (id: string, steps: TaskStep[], made = 100): TaskSummary => ({ id, title: id, made, done: null, steps });

test("items of one task stand together, where its first one is; one of no task alone", () => {
  const tasks = { "/a": [task("t1", [step("s")]), task("t2", [step("s")])] };
  const groups = byTask([item("1", "t1"), item("2", null), item("3", "t2"), item("4", "t1"), item("5", "gone")], tasks);
  expect(groups.map((g) => [g.task?.id ?? null, g.items.map((i) => i.id)])).toEqual([
    ["t1", ["1", "4"]],
    [null, ["2"]],
    ["t2", ["3"]],
    // Its task is gone: it stands alone.
    [null, ["5"]],
  ]);
});

test("the same task id in two spaces is two tasks", () => {
  const tasks = { "/a": [task("t", [step("s")])], "/b": [task("t", [step("s")])] };
  const groups = byTask([item("1", "t", "/a"), item("2", "t", "/b")], tasks);
  expect(groups.map((g) => g.items.map((i) => i.id))).toEqual([["1"], ["2"]]);
});

test("how far a task is says nothing for one with a single step", () => {
  expect(stepsDone(task("t", [step("a")]))).toBeNull();
  expect(stepsDone(task("t", [step("a", 5), step("b"), step("c")]))).toBe("1 of 3 steps");
});

test("the overview: at work, ready for the next step, done today; not done earlier", () => {
  const now = new Date(2026, 11, 14, 15, 0).getTime();
  const today = new Date(2026, 11, 14, 9, 0).getTime() / 1000;
  const yesterday = new Date(2026, 11, 13, 9, 0).getTime() / 1000;
  const working = task("working", [step("Edit")], 5);
  const stuck = task("stuck", [step("Script", today), step("Edit")], 4);
  const next = task("next", [step("Script", today), step("Thumbnail")], 3);
  const done = task("done", [step("Send", today, "Sent five")], 2);
  const old = task("old", [step("Send", yesterday)], 1);
  const row = (t: TaskSummary, state: ActivityRow["state"]) =>
    ({ space: "/a", state, of: { task: t, chats: [], step: t.steps[0], needs: null, items: 0 } }) as unknown as ActivityRow;
  const seen = overview({ "/a": [old, done, next, stuck, working] }, [row(working, "working"), row(stuck, "stuck")], now);
  expect(seen.working.map((l) => [l.task.id, l.line])).toEqual([["working", "Working on Edit"]]);
  expect(seen.next.map((l) => [l.task.id, l.line])).toEqual([
    ["stuck", "Stopped at Edit"],
    ["next", "Next: Thumbnail"],
  ]);
  expect(seen.done.map((l) => [l.task.id, l.line])).toEqual([["done", "Sent five"]]);
});

test("the overview lists the newest tasks ready for their next step, and counts the rest", () => {
  const tasks = { "/a": [1, 2, 3].map((n) => task(`t${n}`, [step("s")], n)) };
  const seen = overview(tasks, [], Date.now(), 2);
  expect(seen.next.map((l) => l.task.id)).toEqual(["t3", "t2"]);
  expect(seen.moreNext).toBe(1);
});
