import { expect, test } from "vitest";
import { type ActivityRow, type Who, activity, joinable, seeing, talkedToLast, taskChat, ticked } from "./activity.ts";
import type { ChatSummary, InboxItem, TaskSummary } from "./api.ts";
import { type Answering, NEW_PROJECT, asked } from "./chat.ts";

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
  // One still making its project is with nobody yet.
  expect(talkedToLast([row("1", 100, NEW_PROJECT)], everyone)).toBeNull();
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

const task = (id: string, done: number | null = null, project: string | null = "mail"): TaskSummary => ({
  id,
  title: `Task ${id}`,
  made: 1,
  project,
  done,
  checklist: [{ id: "s", title: "Triage", done: null }],
  todos: { ticked: 0, total: 0 },
});
const onTask = (c: ChatSummary, failed = false): ChatSummary => ({ ...c, agent: "mail", task: "t", failed });
const item = { task: "t" } as InboxItem;

test("a task's conversations are one row, in the place of its newest, titled after the task", () => {
  const chats = [onTask(chat("3", 300, null, 310)), chat("2", 200, null, 210), onTask(chat("1", 100, null, 110))];
  const rows = activity(chats, [], "/a", undefined, { tasks: [task("t")] });
  expect(rows.map((r) => [r.id, r.title])).toEqual([
    ["3", "Task t"],
    ["2", "Chat 2"],
  ]);
  expect(rows[0].of?.chats.map((c) => c.id)).toEqual(["3", "1"]);
  // Finished is the task's to say, not each of its conversations'.
  const unseen = activity(chats, [], "/a", { since: 0, at: {} }, { tasks: [task("t", 5)] });
  expect([unseen[0].state, ...unseen[0].of!.chats.map((c) => c.state)]).toEqual(["finished", "idle", "idle"]);
  // With one conversation too: the row is the task's.
  const one = activity([onTask(chat("3", 300, null, 310))], [], "/a", undefined, { tasks: [task("t")] });
  expect(one[0].title).toBe("Task t");
});

test("where a task stands follows from its conversations and its Inbox items, as a conversation's does, never from its checklist", () => {
  const seen = { since: 0, at: {} };
  const state = (chats: ChatSummary[], of: TaskSummary, items: InboxItem[] = [], writing: Answering[] = [], by = seen) =>
    activity(chats, writing, "/a", by, { tasks: [of], items })[0].state;
  const ended = onTask(chat("1", 100, null, 110));
  // Its items wait for the person.
  expect(state([ended], task("t"), [item])).toBe("waiting");
  // At work.
  expect(state([ended], task("t"), [], [{ ...writing("/a", "1", 120), task: "t" }])).toBe("working");
  // Its answer ended: finished until it's seen, then nothing moves.
  expect(state([ended], task("t"))).toBe("finished");
  expect(state([ended], task("t"), [], [], { since: 200, at: {} })).toBe("idle");
  // Every item ticked changes nothing: it's open until someone says it's done.
  const ticked = { ...task("t"), checklist: [{ id: "s", title: "Triage", done: 4 }] };
  const [row] = activity([ended], [], "/a", { since: 200, at: {} }, { tasks: [ticked] });
  expect([row.state, row.done]).toEqual(["idle", null]);
  // Failed while it's open.
  expect(state([onTask(chat("1", 100, null, 110), true)], task("t"))).toBe("stuck");
  expect(state([onTask(chat("1", 100, null, 110), true)], task("t", 5))).toBe("finished");
  // An item still open keeps a done task waiting.
  expect(state([ended], task("t", 5), [item])).toBe("waiting");
});

test("a task that's done says when, once nothing of it is at work or waits", () => {
  const chats = [onTask(chat("1", 100, null, 110)), chat("2", 200, null, 210)];
  const unseen = { since: 0, at: {} };
  const standing = (rows: ActivityRow[]) => rows.map((r) => [r.id, r.state, r.done ?? null]);
  // Finished until it's seen, and done when someone said so.
  let rows = activity(chats, [], "/a", unseen, { tasks: [task("t", 5)] });
  expect(standing(rows)).toEqual([["2", "finished", null], ["1", "finished", 5000]]);
  rows = activity(chats, [], "/a", undefined, { tasks: [task("t", 5)] });
  expect(standing(rows)).toEqual([["2", "idle", null], ["1", "idle", 5000]]);
  // An item of it still open, or a conversation at work: not yet.
  rows = activity(chats, [], "/a", undefined, { tasks: [task("t", 5)], items: [item] });
  expect(standing(rows)).toContainEqual(["1", "waiting", null]);
  rows = activity(chats, [{ ...writing("/a", "1", 120), task: "t" }], "/a", undefined, { tasks: [task("t", 5)] });
  expect(standing(rows)).toContainEqual(["1", "working", null]);
  // One still open isn't.
  rows = activity(chats, [], "/a", undefined, { tasks: [task("t")] });
  expect(standing(rows)).toContainEqual(["1", "idle", null]);
});

test("a conversation of a task that isn't in the workspace stays a row of its own", () => {
  const rows = activity([onTask(chat("1", 100))], [], "/a", undefined, { tasks: [] });
  expect(rows.map((r) => [r.id, r.of])).toEqual([["1", undefined]]);
});

test("a conversation can join an open task of its own project, the newest first", () => {
  const tasks: TaskSummary[] = [
    { ...task("new"), title: "", made: 3 },
    { ...task("one"), title: "Reply", made: 2 },
    { ...task("other", null, "coach"), made: 2 },
    { ...task("loose", null, null), made: 2 },
    { ...task("done", 5), title: "Old" },
  ];
  expect(joinable(tasks, "mail")).toEqual([
    { task: "new", title: "Untitled" },
    { task: "one", title: "Reply" },
  ]);
  expect(joinable(tasks, "mail", 1).map((j) => j.task)).toEqual(["new"]);
  // Sawyer's conversations are of no project: they join no task.
  expect(joinable(tasks, null)).toEqual([]);
});

test("a task opens on its conversation that waits for the person, then the one at work, then its newest", () => {
  const on = (id: string, state: ActivityRow["state"] = "idle"): ActivityRow => ({ ...row(id, 1, "mail"), task: "t", state });
  const chats = [on("3"), on("2", "working"), on("1", "waiting")];
  expect([taskChat(chats)?.id, taskChat(chats.slice(0, 2))?.id, taskChat(chats.slice(0, 1))?.id, taskChat([])]).toEqual(["1", "2", "3", undefined]);
});

test("a task's line says how many of its page's to-dos are ticked, when it has some", () => {
  const none = { ...task("t"), checklist: [] };
  expect(ticked({ ...none, todos: { ticked: 3, total: 7 } })).toBe("3 of 7 ticked");
  expect(ticked({ ...none, todos: { ticked: 2, total: 2 } })).toBe("2 of 2 ticked");
  expect(ticked(none)).toBeNull();
  // The checklist it still has beside its page counts with them.
  const items = [{ id: "a", title: "Script", done: 3 }, { id: "b", title: "Edit", done: null }];
  expect(ticked({ ...none, checklist: items })).toBe("1 of 2 ticked");
  expect(ticked({ ...none, checklist: items, todos: { ticked: 3, total: 7 } })).toBe("4 of 9 ticked");
});
