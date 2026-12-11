import { expect, test } from "vitest";
import { type ActivityRow, type Who, activity, listed, seeing, talkedToLast } from "./activity.ts";
import type { ChatSummary } from "./api.ts";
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
