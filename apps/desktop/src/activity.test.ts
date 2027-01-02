import { expect, test } from "vitest";
import { type ActivityRow, type Who, activity, currentStep, joinable, seeing, stepChat, talkedToLast } from "./activity.ts";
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
const row = (id: string, at: number, agent: string | null): ActivityRow => ({
  ...chat(id, at, agent),
  state: "idle",
});
const everyone = () => true;

test("activity lists the workspace's conversations: those waiting first, then those at work, then the rest, the newest first", () => {
  const chats = [chat("3", 300), chat("2", 200), chat("1", 100), chat("4", 50)];
  const rows = activity(chats, [writing("/a", "4", 60), writing("/a", "1", 400, true)], "/a");
  expect(rows.map((r) => [r.id, r.state])).toEqual([
    ["1", "waiting"],
    ["4", "working"],
    ["3", "idle"],
    ["2", "idle"],
  ]);
});

test("a conversation that has only started, before its first answer is kept, is a row too", () => {
  const rows = activity([chat("1", 100)], [writing("/a", "9", 900)], "/a");
  expect(rows.map((r) => [r.id, r.title, r.state])).toEqual([
    ["9", "Question 9", "working"],
    ["1", "Chat 1", "idle"],
  ]);
});

test("an answer being written in another workspace is left out", () => {
  expect(activity([], [writing("/b", "9", 900)], "/a")).toEqual([]);
});

test("a new chat is with who was talked to last, when they're still there, or Sawyer", () => {
  const rows = [row("1", 100, "coach"), row("2", 300, "mail"), row("3", 200, null)];
  expect(talkedToLast(rows, everyone)).toEqual({ agent: "mail" });
  const noMail = (who: Who) => who.agent !== "mail";
  expect(talkedToLast(rows, noMail)).toEqual({ agent: null });
  expect(talkedToLast([], everyone)).toBeNull();
  // One still making its agent is with nobody yet.
  expect(talkedToLast([row("1", 100, NEW_AGENT)], everyone)).toBeNull();
});

test("a conversation that finished since it was last seen is marked until it's seen, and stays where it is", () => {
  const chats = [chat("3", 300, null, 310), chat("2", 200, null, 210), chat("1", 100, null, 110)];
  // Kept since 150: what ended before counts as seen.
  let seen = { since: 150, at: {} };
  const states = () => activity(chats, [writing("/a", "9", 900)], "/a", seen).map((r) => [r.id, r.state]);
  expect(states()).toEqual([
    ["9", "working"],
    ["3", "finished"],
    ["2", "finished"],
    ["1", "idle"],
  ]);
  const three = activity(chats, [], "/a", seen)[0];
  seen = seeing(seen, three, "/a");
  expect(states()).toEqual([
    ["9", "working"],
    ["3", "idle"],
    ["2", "finished"],
    ["1", "idle"],
  ]);
  // Seen already: nothing changes.
  expect(seeing(seen, { ...three, state: "idle" }, "/a")).toBe(seen);
  // The same chat id in another workspace is another conversation, not seen.
  expect(activity(chats, [], "/b", seen)[0].state).toBe("finished");
  // A new answer in it is new again.
  chats[0] = chat("3", 400, null, 410);
  expect(states()[1]).toEqual(["3", "finished"]);
  // Not kept at all: nothing is marked.
  expect(activity(chats, [], "/a").every((r) => r.state === "idle")).toBe(true);
});

test("a conversation someone marked done says when, until it's asked in again", () => {
  const chats = [{ ...chat("2", 200, null, 210), done: 500 }, chat("1", 100, null, 110)];
  expect(activity(chats, [], "/a").map((r) => [r.id, r.done ?? null])).toEqual([["2", 500], ["1", null]]);
  // Done by its agent and not seen yet: both.
  expect(activity(chats, [], "/a", { since: 0, at: {} })[0]).toMatchObject({ state: "finished", done: 500 });
  // Asked in again, before the chats are read again: it isn't done.
  expect(activity(chats, [writing("/a", "2", 600)], "/a")[0]).toMatchObject({ id: "2", state: "working", done: null });
});

test("only the last conversations seen are kept", () => {
  let seen = { since: 0, at: {} };
  for (const id of ["1", "2", "3"]) seen = seeing(seen, { ...row(id, 1, null), answered: Number(id) }, "/a", 2);
  expect(seen.at).toEqual({ "/a\n3": 3, "/a\n2": 2 });
});

const task = (id: string, done: boolean): TaskSummary => ({
  id,
  title: `Task ${id}`,
  made: 1,
  done: null,
  steps: [{ id: "s", title: "Triage", agent: "mail", skill: "triage", done: done ? 5 : null, result: done ? "14 archived" : null, pages: [], skipped: null }],
});
const onTask = (c: ChatSummary, failed = false): ChatSummary => ({ ...c, agent: "mail", task: "t", step: "s", failed });
const item = { task: "t" } as InboxItem;

test("a task's conversations are one row, in the place of its newest, titled after the task", () => {
  const chats = [onTask(chat("3", 300, null, 310)), chat("2", 200, null, 210), onTask(chat("1", 100, null, 110))];
  const rows = activity(chats, [], "/a", undefined, { tasks: [task("t", false)] });
  expect(rows.map((r) => [r.id, r.title])).toEqual([
    ["3", "Task t"],
    ["2", "Chat 2"],
  ]);
  expect(rows[0].of?.chats.map((c) => c.id)).toEqual(["3", "1"]);
  // Finished is the task's to say, not each of its conversations'.
  const unseen = activity(chats, [], "/a", { since: 0, at: {} }, { tasks: [task("t", true)] });
  expect([unseen[0].state, ...unseen[0].of!.chats.map((c) => c.state)]).toEqual(["finished", "idle", "idle"]);
  // With one conversation too: the row is the task's.
  const one = activity([onTask(chat("3", 300, null, 310))], [], "/a", undefined, { tasks: [task("t", false)] });
  expect(one[0].title).toBe("Task t");
});

test("where a task stands follows from its step, its conversations and its Inbox items", () => {
  const seen = { since: 0, at: {} };
  const state = (chats: ChatSummary[], done: boolean, items: InboxItem[] = [], writing: Answering[] = []) => {
    const [row] = activity(chats, writing, "/a", seen, { tasks: [task("t", done)], items });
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

test("with its conversation's step done, a task of several steps waits for the next one: the person's turn, or an agent's to start", () => {
  const seen = { since: 0, at: {} };
  const step = (id: string, agent: string | null, done = false) => ({ ...task("t", done).steps[0], id, title: `Step ${id}`, agent });
  const standing = (steps: TaskSummary["steps"], failed = false) => {
    const [row] = activity([onTask(chat("1", 100, null, 110), failed)], [], "/a", seen, { tasks: [{ ...task("t", false), steps }] });
    return [row.state, row.of?.needs, row.of?.next?.id];
  };
  // The conversation's own step, "s", is done.
  expect(standing([step("s", "mail", true), step("record", null), step("edit", "cutter")])).toEqual(["waiting", "turn", "record"]);
  expect(standing([step("s", "mail", true), step("edit", "cutter"), step("record", null)])).toEqual(["waiting", "start", "edit"]);
  // A step before it is still open: that one is next.
  expect(standing([step("script", null), step("s", "mail", true)])).toEqual(["waiting", "turn", "script"]);
  // Its own step still open: is it done? And stuck only while it is.
  expect(standing([step("s", "mail"), step("edit", "cutter")])).toEqual(["waiting", "check", "s"]);
  expect(standing([step("s", "mail"), step("edit", "cutter")], true)).toEqual(["stuck", null, "s"]);
  expect(standing([step("s", "mail", true), step("edit", "cutter")], true)).toEqual(["waiting", "start", "edit"]);
});

test("a task that's done says when, once nothing of it is at work or waits", () => {
  const chats = [onTask(chat("1", 100, null, 110)), chat("2", 200, null, 210)];
  const unseen = { since: 0, at: {} };
  const tasks = (t: TaskSummary) => [t];
  const standing = (rows: ActivityRow[]) => rows.map((r) => [r.id, r.state, r.done ?? null]);
  // Its steps done: finished until it's seen, and done when its last step was.
  let rows = activity(chats, [], "/a", unseen, { tasks: tasks(task("t", true)) });
  expect(standing(rows)).toEqual([["2", "finished", null], ["1", "finished", 5000]]);
  rows = activity(chats, [], "/a", undefined, { tasks: tasks(task("t", true)) });
  expect(standing(rows)).toEqual([["2", "idle", null], ["1", "idle", 5000]]);
  // An item of it still open, or a conversation at work: not yet.
  rows = activity(chats, [], "/a", undefined, { tasks: tasks(task("t", true)), items: [item] });
  expect(standing(rows)).toContainEqual(["1", "waiting", null]);
  rows = activity(chats, [{ ...writing("/a", "1", 120), task: "t", step: "s" }], "/a", undefined, { tasks: tasks(task("t", true)) });
  expect(standing(rows)).toContainEqual(["1", "working", null]);
  // One still open isn't.
  rows = activity(chats, [], "/a", undefined, { tasks: tasks(task("t", false)) });
  expect(standing(rows)).toContainEqual(["1", "waiting", null]);

  // Marked done, with its step skipped: done at once, when it was marked.
  const marked: TaskSummary = { ...task("t", false), done: 9, steps: [{ ...task("t", false).steps[0], skipped: 9 }] };
  rows = activity(chats, [], "/a", unseen, { tasks: tasks(marked) });
  expect(standing(rows)).toContainEqual(["1", "idle", 9000]);
});

test("a conversation of a task that isn't in the workspace stays a row of its own", () => {
  const rows = activity([onTask(chat("1", 100))], [], "/a", undefined, { tasks: [] });
  expect(rows.map((r) => [r.id, r.of])).toEqual([["1", undefined]]);
});

test("a conversation can join an open step of an open task, the newest task first", () => {
  const step = (id: string, done: number | null = null) => ({ id, title: `Step ${id}`, agent: "mail", skill: null, done, result: null, pages: [], skipped: null });
  const tasks: TaskSummary[] = [
    { id: "new", title: "", made: 3, done: null, steps: [step("a", 1), step("b"), step("c")] },
    { id: "one", title: "Reply", made: 2, done: null, steps: [step("s")] },
    { id: "done", title: "Old", made: 1, done: 5, steps: [step("x")] },
  ];
  expect(joinable(tasks)).toEqual([
    { on: { task: "new", step: "b" }, title: "Untitled", step: "Step b" },
    { on: { task: "new", step: "c" }, title: "Untitled", step: "Step c" },
    { on: { task: "one", step: "s" }, title: "Reply", step: null },
  ]);
  expect(joinable(tasks, 1).map((j) => j.on.task)).toEqual(["new", "new"]);
});

test("a task opens on the step that waits for the person, then the one at work, then where it was left, then the next open one", () => {
  const step = (id: string, done: number | null = null) => ({ id, title: id, agent: "mail", skill: null, done, result: null, pages: [], skipped: null });
  const ep: TaskSummary = { id: "t", title: "Ep. 42", made: 1, done: null, steps: [step("script", 1), step("edit"), step("thumb"), step("upload")] };
  const on = (id: string, of: string, state: ActivityRow["state"] = "idle"): ActivityRow => ({ ...row(id, 1, "mail"), task: "t", step: of, state });
  const at = (chats: ActivityRow[], items: InboxItem[] = [], task = ep) => currentStep(task, chats, items)?.id;
  const waits = [{ task: "t", step: "edit" } as InboxItem];
  expect(at([])).toBe("edit");
  expect(at([on("1", "script")])).toBe("edit");
  expect(at([on("2", "thumb"), on("1", "script")])).toBe("thumb");
  expect(at([on("2", "thumb"), on("1", "upload", "working")])).toBe("upload");
  expect(at([on("2", "thumb"), on("1", "upload", "working")], waits)).toBe("edit");
  expect(at([on("2", "thumb", "waiting"), on("1", "upload", "working")], waits)).toBe("thumb");
  // An item of a step that's gone says nothing.
  expect(at([], [{ task: "t", step: "gone" } as InboxItem])).toBe("edit");
  // Done: where it ended.
  expect(at([on("1", "edit")], [], { ...ep, done: 9 })).toBe("edit");
  expect(at([], [], { ...ep, done: 9 })).toBe("upload");
  // On a step, the conversation that waits comes before one at work, and that before the newest.
  const chats = [on("3", "edit"), on("2", "edit", "working"), on("1", "edit", "waiting")];
  expect([stepChat(chats)?.id, stepChat(chats.slice(0, 2))?.id, stepChat(chats.slice(0, 1))?.id, stepChat([])]).toEqual(["1", "2", "3", undefined]);
});
