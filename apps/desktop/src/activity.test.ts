import { expect, test } from "vitest";
import { type ActivityRow, type Who, activity, listed, talkedToLast } from "./activity.ts";
import type { ChatSummary } from "./api.ts";
import { type Answering, NEW_AGENT, asked } from "./chat.ts";

const chat = (id: string, asked: number, agent: string | null = null): ChatSummary => ({ id, title: `Chat ${id}`, asked, agent });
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
