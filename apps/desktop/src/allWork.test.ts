import { expect, test } from "vitest";
import { activity } from "./activity.ts";
import { allWork, workTitle } from "./allWork.ts";
import type { ChatSummary, TaskSummary } from "./api.ts";

const chat = (id: string, title: string, asked: number, task?: string): ChatSummary => ({
  id,
  title,
  asked,
  agent: "mail",
  ...(task && { task }),
});
const episode: TaskSummary = { id: "ep", title: "Ep. 42", made: 1, project: "mail", done: null, checklist: [{ id: "s", title: "Script", done: 2 }, { id: "r", title: "Record", done: null }], todos: { ticked: 0, total: 0 } };
// Made on another device: no conversation here. Done at 9 s.
const elsewhere: TaskSummary = { id: "far", title: "Record the intro", made: 1, project: "mail", done: 9, checklist: [], todos: { ticked: 0, total: 0 } };
const tasks = [episode, elsewhere];
const rows = activity(
  [chat("4", "Plan the week", 10_000), chat("3", "Try another hook", 8000, "ep"), chat("2", "Write the first draft", 5000, "ep"), chat("1", "Record a voice memo", 3000)],
  [],
  "/a",
  undefined,
  { tasks },
);
const found = (query?: string) => allWork(tasks, rows, query).map((e) => [workTitle(e), e.chat?.id]);
const done = (query?: string, from = rows) => allWork(tasks, from, query).filter((e) => e.done).map(workTitle);

test("all work is each task and each chat of none, the newest first, also a task without a chat on this device", () => {
  expect(found()).toEqual([["Plan the week", "4"], ["Record the intro", undefined], ["Ep. 42", undefined], ["Record a voice memo", "1"]]);
  expect(found("  ")).toEqual(found());
});

test("what's done is a task that is, what's found inside it, and a chat someone marked done, by when it was", () => {
  expect(done()).toEqual(["Record the intro"]);
  expect(done("record")).toEqual(["Record the intro"]);
  // A chat marked done later than the task was comes first; at work again, it isn't done.
  const marked = rows.map((row) => (row.id === "1" ? { ...row, done: 20_000 } : row));
  expect(done(undefined, marked)).toEqual(["Record a voice memo", "Record the intro"]);
  expect(done(undefined, marked.map((row) => ({ ...row, done: null })))).toEqual(["Record the intro"]);
});

test("a search finds a task's chat, under its task's name; what's on a checklist isn't searched", () => {
  expect(found("DRAFT")).toEqual([["Ep. 42 › Write the first draft", "2"]]);
  expect(found("hook")).toEqual([["Ep. 42 › Try another hook", "3"]]);
  expect(found("script")).toEqual([]);
  expect(found("record")).toEqual([["Record the intro", undefined], ["Record a voice memo", "1"]]);
});

test("the words may be in the task's title and in what's inside it, but the task's alone find only the task", () => {
  expect(found("42 draft")).toEqual([["Ep. 42 › Write the first draft", "2"]]);
  expect(found("ep 42")).toEqual([["Ep. 42", undefined]]);
  expect(found("42 memo")).toEqual([]);
});
