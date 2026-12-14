import { expect, test } from "vitest";
import { type ActivityRow, type Who, activity, doneTasks, listed, seeing, talkedToLast } from "./activity.ts";
import type { ChatSummary, InboxItem, TaskSummary } from "./api.ts";
import { type Answering, NEW_AGENT, asked } from "./chat.ts";

const chat = (id: string, asked: number, agent: string | null = null, answered?: number): ChatSummary => ({
  id,
  title: `Chat ${id}`,
  asked,
  agent,
  ...(answered ? { answered } : {}),
});
const writing = (workspace: string, chat: string, at: number, asking = false): Answering => ({
  workspace,
  chat,
  agent: null,
  turn: asked(`Question ${chat}`, at),
  asking: asking ? [{ id: "r", does: "Run the command", what: "ls", why: "" }] : [],
});
const row = (space: string, id: string, at: number, agent: string | null): ActivityRow => ({
  ...chat(id, at, agent),
  space,
  state: "done",
});
const everyone = () => true;

test("activity lists every space's conversations: those waiting first, then those at work, then the newest that finished", () => {
  const chats = { "/a": [chat("3", 300), chat("1", 100)], "/b": [chat("2", 200), chat("4", 50)] };
  const rows = activity(chats, [writing("/b", "4", 60), writing("/a", "1", 400, true)], ["/a", "/b"]);
  expect(rows.map((r) => [r.space, r.id, r.state])).toEqual([
    ["/a", "1", "waiting"],
    ["/b", "4", "working"],
    ["/a", "3", "done"],
    ["/b", "2", "done"],
  ]);
});

test("a conversation that has only started, before its first answer is kept, is in Activity too", () => {
  const rows = activity({ "/a": [chat("1", 100)] }, [writing("/a", "9", 900)], ["/a"]);
  expect(rows.map((r) => [r.id, r.title, r.state])).toEqual([
    ["9", "Question 9", "working"],
    ["1", "Chat 1", "done"],
  ]);
});

test("a space that isn't open leaves its conversations out", () => {
  expect(activity({ "/gone": [chat("1", 100)] }, [], ["/a"])).toEqual([]);
});

test("the sidebar lists every conversation that waits or is at work, and the last few that finished", () => {
  const rows: ActivityRow[] = [
    { ...row("/a", "w", 10, null), state: "waiting" },
    { ...row("/a", "x", 20, null), state: "working" },
    row("/a", "3", 300, null),
    row("/a", "2", 200, null),
    row("/a", "1", 100, null),
  ];
  expect(listed(rows, 2)).toEqual({ rows: rows.slice(0, 4), more: 1 });
  expect(listed(rows, 5)).toEqual({ rows, more: 0 });
  expect(listed([], 2)).toEqual({ rows: [], more: 0 });
});

test("a new chat is with who was talked to last, when they're still there, or Sawyer", () => {
  const rows = [row("/a", "1", 100, "coach"), row("/b", "2", 300, "mail"), row("/a", "3", 200, null)];
  expect(talkedToLast(rows, everyone)).toEqual({ space: "/b", agent: "mail" });
  const noMail = (who: Who) => who.agent !== "mail";
  expect(talkedToLast(rows, noMail)).toEqual({ space: "/a", agent: null });
  expect(talkedToLast([], everyone)).toBeNull();
  // One still making its agent is with nobody yet.
  expect(talkedToLast([row("/a", "1", 100, NEW_AGENT)], everyone)).toBeNull();
});

test("a conversation that finished since it was last seen is marked, after those at work, until it's seen", () => {
  const chats = { "/a": [chat("3", 300, null, 310), chat("2", 200, null, 210), chat("1", 100, null, 110)] };
  // Kept since 150: what ended before counts as seen.
  let seen = { since: 150, at: {} };
  const states = () => activity(chats, [writing("/a", "9", 900)], ["/a"], seen).map((r) => [r.id, r.state]);
  expect(states()).toEqual([
    ["9", "working"],
    ["3", "finished"],
    ["2", "finished"],
    ["1", "done"],
  ]);
  const three = activity(chats, [], ["/a"], seen)[0];
  seen = seeing(seen, three);
  expect(states()).toEqual([
    ["9", "working"],
    ["2", "finished"],
    ["3", "done"],
    ["1", "done"],
  ]);
  // Seen already: nothing changes.
  expect(seeing(seen, { ...three, state: "done" })).toBe(seen);
  // A new answer in it is new again.
  chats["/a"][0] = chat("3", 400, null, 410);
  expect(states()[1]).toEqual(["3", "finished"]);
  // Not kept at all: nothing is marked.
  expect(activity(chats, [], ["/a"]).every((r) => r.state === "done")).toBe(true);
});

test("the sidebar lists every conversation that finished unseen, besides the last few others", () => {
  const rows: ActivityRow[] = [{ ...row("/a", "f", 10, null), state: "finished" }, row("/a", "2", 200, null), row("/a", "1", 100, null)];
  expect(listed(rows, 1)).toEqual({ rows: rows.slice(0, 2), more: 1 });
});

test("only the last conversations seen are kept", () => {
  let seen = { since: 0, at: {} };
  for (const id of ["1", "2", "3"]) seen = seeing(seen, { ...row("/a", id, 1, null), answered: Number(id) }, 2);
  expect(seen.at).toEqual({ "/a\n3": 3, "/a\n2": 2 });
});

const task = (id: string, done: boolean): TaskSummary => ({
  id,
  title: `Task ${id}`,
  made: 1,
  done: null,
  steps: [{ id: "s", title: "Triage", agent: "mail", skill: "triage", done: done ? 5 : null, result: done ? "14 archived" : null, skipped: null }],
});
const onTask = (c: ChatSummary, failed = false): ChatSummary => ({ ...c, agent: "mail", task: "t", step: "s", failed });
const item = { task: "t" } as InboxItem;

test("a task's conversations are one row, in the place of its newest, titled after the task once there are several", () => {
  const chats = { "/a": [onTask(chat("3", 300, null, 310)), chat("2", 200, null, 210), onTask(chat("1", 100, null, 110))] };
  const rows = activity(chats, [], ["/a"], undefined, { tasks: { "/a": [task("t", false)] } });
  expect(rows.map((r) => [r.id, r.title])).toEqual([
    ["3", "Task t"],
    ["2", "Chat 2"],
  ]);
  expect(rows[0].of?.chats.map((c) => c.id)).toEqual(["3", "1"]);
  // Finished is the task's to say, not each of its conversations'.
  const unseen = activity(chats, [], ["/a"], { since: 0, at: {} }, { tasks: { "/a": [task("t", true)] } });
  expect([unseen[0].state, ...unseen[0].of!.chats.map((c) => c.state)]).toEqual(["finished", "done", "done"]);
  // One conversation looks as it does on its own.
  const one = activity({ "/a": [onTask(chat("3", 300, null, 310))] }, [], ["/a"], undefined, { tasks: { "/a": [task("t", false)] } });
  expect(one[0].title).toBe("Chat 3");
});

test("where a task stands follows from its step, its conversations and its Inbox items", () => {
  const seen = { since: 0, at: {} };
  const state = (chats: ChatSummary[], done: boolean, items: InboxItem[] = [], writing: Answering[] = []) => {
    const [row] = activity({ "/a": chats }, writing, ["/a"], seen, { tasks: { "/a": [task("t", done)] }, items: { "/a": items } });
    return [row.state, row.of?.needs];
  };
  const ended = onTask(chat("1", 100, null, 110));
  // Its items wait for the person.
  expect(state([ended], false, [item])).toEqual(["waiting", "items"]);
  // At work.
  expect(state([ended], false, [], [{ ...writing("/a", "1", 120), task: "t", step: "s" }])).toEqual(["working", null]);
  // Ended without the step being done: is it?
  expect(state([ended], false)).toEqual(["waiting", "check"]);
  // Failed with the step open.
  expect(state([onTask(chat("1", 100, null, 110), true)], false)).toEqual(["stuck", null]);
  // Done, and not seen yet.
  expect(state([ended], true)).toEqual(["finished", null]);
  // An item still open keeps a done step's task waiting.
  expect(state([ended], true, [item])).toEqual(["waiting", "items"]);
});

test("a task that's done leaves Activity once it's seen, for the list of done tasks", () => {
  const chats = { "/a": [onTask(chat("1", 100, null, 110)), chat("2", 200, null, 210)] };
  const unseen = { since: 0, at: {} };
  const tasks = (t: TaskSummary) => ({ "/a": [t] });
  // Its steps done: listed as finished until it's seen.
  let rows = activity(chats, [], ["/a"], unseen, { tasks: tasks(task("t", true)) });
  expect(rows.map((r) => [r.id, r.state])).toEqual([["2", "finished"], ["1", "finished"]]);
  expect(doneTasks(tasks(task("t", true)), ["/a"], rows)).toEqual([]);
  rows = activity(chats, [], ["/a"], undefined, { tasks: tasks(task("t", true)) });
  expect(rows.map((r) => r.id)).toEqual(["2"]);
  expect(doneTasks(tasks(task("t", true)), ["/a"], rows).map((d) => d.task.id)).toEqual(["t"]);

  // Marked done, with its step skipped: it leaves at once, its conversations with it.
  const marked: TaskSummary = { ...task("t", false), done: 9, steps: [{ ...task("t", false).steps[0], skipped: 9 }] };
  rows = activity(chats, [], ["/a"], unseen, { tasks: tasks(marked) });
  expect(rows.map((r) => r.id)).toEqual(["2"]);
  expect(doneTasks(tasks(marked), ["/a"], rows)).toEqual([{ space: "/a", task: marked }]);
  // Still at work (it was asked on another device, say): it stays until it isn't.
  rows = activity(chats, [{ ...writing("/a", "1", 120), task: "t", step: "s" }], ["/a"], unseen, { tasks: tasks(marked) });
  expect(rows.map((r) => [r.id, r.state])).toContainEqual(["1", "working"]);
  expect(doneTasks(tasks(marked), ["/a"], rows)).toEqual([]);
  // An open one is in Activity only.
  expect(doneTasks(tasks(task("t", false)), ["/a"], [])).toEqual([]);
});

test("done tasks are listed the last done first", () => {
  const at = (id: string, done: number): TaskSummary => ({ ...task(id, false), done });
  const stepDone = { ...task("s", true), made: 2 };
  expect(doneTasks({ "/a": [at("old", 3), at("new", 9)], "/b": [stepDone] }, ["/a", "/b"], []).map((d) => [d.space, d.task.id])).toEqual([
    ["/a", "new"],
    ["/b", "s"],
    ["/a", "old"],
  ]);
});

test("a conversation of a task that isn't in the space stays a row of its own", () => {
  const rows = activity({ "/a": [onTask(chat("1", 100))] }, [], ["/a"], undefined, { tasks: { "/a": [] } });
  expect(rows.map((r) => [r.id, r.of])).toEqual([["1", undefined]]);
});
