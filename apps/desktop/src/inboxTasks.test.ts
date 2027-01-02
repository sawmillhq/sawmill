import { expect, test } from "vitest";
import type { ActivityRow } from "./activity.ts";
import type { InboxItem, TaskSummary } from "./api.ts";
import { byTask, overview } from "./inboxTasks.ts";

const item = (id: string, task: string | null): InboxItem => ({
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
});

const task = (id: string, made = 100, done: number | null = null, ticks: (number | null)[] = []): TaskSummary => ({
  id,
  title: id,
  made,
  project: "email",
  done,
  checklist: ticks.map((done, n) => ({ id: `${n}`, title: `Item ${n}`, done })),
  todos: { ticked: 0, total: 0 },
});

test("items of one task stand together, where its first one is; one of no task alone", () => {
  const tasks = [task("t1"), task("t2")];
  const groups = byTask([item("1", "t1"), item("2", null), item("3", "t2"), item("4", "t1"), item("5", "gone")], tasks);
  expect(groups.map((g) => [g.task?.id ?? null, g.items.map((i) => i.id)])).toEqual([
    ["t1", ["1", "4"]],
    [null, ["2"]],
    ["t2", ["3"]],
    // Its task is gone: it stands alone.
    [null, ["5"]],
  ]);
});

test("the overview: at work, open, done today; not done earlier", () => {
  const now = new Date(2026, 11, 14, 15, 0).getTime();
  const today = new Date(2026, 11, 14, 9, 0).getTime() / 1000;
  const yesterday = new Date(2026, 11, 13, 9, 0).getTime() / 1000;
  const working = task("working", 5);
  const stuck = task("stuck", 4, null, [today, null]);
  const open = task("open", 3, null, [today, today]);
  const plain = task("plain", 2);
  const done = task("done", 2, today, [null]);
  const old = task("old", 1, yesterday);
  const row = (t: TaskSummary, state: ActivityRow["state"]) => ({ state, of: { task: t, chats: [], items: 0 } }) as unknown as ActivityRow;
  const seen = overview([old, done, plain, open, stuck, working], [row(working, "working"), row(stuck, "stuck")], now);
  expect(seen.working.map((l) => [l.task.id, l.line])).toEqual([["working", "Working"]]);
  // Every item ticked, it's still open: only someone saying so makes it done.
  expect(seen.open.map((l) => [l.task.id, l.line])).toEqual([
    ["stuck", "Stopped · 1 of 2 ticked"],
    ["open", "2 of 2 ticked"],
    ["plain", "Open"],
  ]);
  expect(seen.done.map((l) => [l.task.id, l.line])).toEqual([["done", "Done"]]);
});

test("the overview lists the newest open tasks, and counts the rest", () => {
  const tasks = [1, 2, 3].map((n) => task(`t${n}`, n));
  const seen = overview(tasks, [], Date.now(), 2);
  expect(seen.open.map((l) => l.task.id)).toEqual(["t3", "t2"]);
  expect(seen.moreOpen).toBe(1);
});
