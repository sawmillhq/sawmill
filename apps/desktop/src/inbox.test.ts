import { expect, test, vi } from "vitest";
import type { InboxItem } from "./api.ts";
import {
  HOLD_MS,
  Held,
  answersFor,
  blockOf,
  byAgent,
  chatAbout,
  answersChat,
  chatOf,
  itemChatStart,
  chosenIn,
  decisionOf,
  needsYou,
  itemKey,
  itemWhen,
  keyAction,
  lastUpdatedFirst,
  oneStep,
  ordered,
  pickKey,
  sameItem,
  shownOne,
  stepFrom,
  wasUpdated,
} from "./inbox.ts";

const item = (id: string, more: Partial<InboxItem> = {}): InboxItem => ({
  id,
  agent: "email",
  title: id,
  summary: "",
  needs: null,
  about: [],
  blocks: [],
  decision: null,
  changed: null,
  made: 100,
  updated: 100,
  ...more,
});

test("the items are listed the last updated first", () => {
  const items = [item("b", { updated: 100 }), item("a", { updated: 300 }), item("c", { updated: 200 })];
  expect(lastUpdatedFirst(items).map((i) => i.id)).toEqual(["a", "c", "b"]);
});

test("only what waits for a person is in the Inbox: an item that's only to read is not", () => {
  expect(needsYou(item("read"))).toBe(false);
  expect(needsYou(item("do", { needs: "Sign the contract" }))).toBe(true);
  // Something to answer waits for a person too, without a line on why.
  expect(needsYou(item("ask", { decision: { question: "Send?", options: [{ label: "Send" }] } }))).toBe(true);
});

test("the Inbox lists items as they came, or the newest first", () => {
  const all = lastUpdatedFirst([item("2", { made: 200, updated: 900 }), item("1", { made: 100 }), item("3", { made: 300 })]);
  expect(ordered(all).map((i) => i.id)).toEqual(["1", "2", "3"]);
  expect(ordered(all, "newest").map((i) => i.id)).toEqual(["3", "2", "1"]);
});

test("a decision is read as written: options to choose from", () => {
  expect(decisionOf({ question: "Which hook?", options: [{ label: "Use A", detail: "Safer" }, { label: "Use B" }, { detail: "?" }] })).toEqual({
    question: "Which hook?",
    options: [{ label: "Use A", detail: "Safer" }, { label: "Use B" }],
    multiple: false,
    other: false,
  });
  expect(decisionOf({ question: "Which day?", options: [{ label: "Monday" }], other: true })?.other).toBe(true);
  // Several can be chosen only where there are several.
  const several = { question: "Which?", multiple: true, options: [{ label: "A" }, { label: "B" }] };
  expect(decisionOf(several)?.multiple).toBe(true);
  expect(decisionOf({ ...several, options: [{ label: "A" }] })?.multiple).toBe(false);
  // Nothing to choose from is nothing to answer: an answer to type is said in a chat.
  for (const none of [null, undefined, {}, { question: "What should it say?", input: "The hook" }, { options: [{ label: "No question" }] }]) {
    expect(decisionOf(none)).toBeNull();
  }
});

test("what an agent recommends is chosen until the person chooses, and all of it is sent by agent", () => {
  const ab = [{ label: "A" }, { label: "B", recommended: true }];
  // One of several, or some where several can be chosen; a lone option is no recommendation.
  expect(decisionOf({ question: "Which?", options: ab })?.options).toEqual([{ label: "A" }, { label: "B", recommended: true }]);
  const both = [{ label: "A", recommended: true }, { label: "B", recommended: true }];
  expect(decisionOf({ question: "Which?", options: both })?.options[1]).toEqual({ label: "B" });
  expect(decisionOf({ question: "Which?", options: both, multiple: true })?.options[1]).toEqual({ label: "B", recommended: true });
  expect(decisionOf({ question: "Send?", options: [{ label: "Send", recommended: true }] })?.options).toEqual([{ label: "Send" }]);

  const items = lastUpdatedFirst([
        item("hook", { agent: "coach", decision: { question: "Which?", options: ab } }),
        item("open", { agent: "coach", decision: { question: "Which?", options: [{ label: "A" }, { label: "B" }] } }),
        item("extras", { agent: "email", decision: { question: "Which ones?", options: both, multiple: true } }),
        item("agree", { agent: "email", decision: { question: "Send?", options: [{ label: "Send" }] } }),
        item("read", { agent: "email" }),
      ]);
  const [, extras, hook, open] = items;
  // Nothing is chosen where nothing is recommended, so not all can be sent yet.
  const before = answersFor(items, {});
  expect(before.answers.map((a) => [a.id, a.options])).toEqual([
    ["extras", ["A", "B"]],
    ["hook", ["B"]],
    ["open", []],
  ]);
  expect(before.ready).toBe(false);

  // The person's choice counts over the recommendation, also when it's none of them.
  const picks = { [pickKey(open)]: { options: ["A"] }, [pickKey(hook)]: { options: ["A"] }, [pickKey(extras)]: { options: ["B", "gone"] } };
  const after = answersFor(items, picks);
  expect(after.answers.map((a) => [a.id, a.options, a.said])).toEqual([
    ["extras", ["B"], "Which ones? B"],
    ["hook", ["A"], "Which? A"],
    ["open", ["A"], "Which? A"],
  ]);
  expect(after.ready).toBe(true);
  expect(answersFor(items, { ...picks, [pickKey(extras)]: { options: [] } }).ready).toBe(false);
  // An item its agent has updated since keeps the choice, while it asks the same.
  const touched = { ...hook, updated: 200, title: "Hook, with a new draft", blocks: [{ type: "text", text: "New draft" }] };
  expect(chosenIn(touched, decisionOf(hook.decision)!, picks)).toEqual({ options: ["A"] });
  // Once it asks something else, it starts from what it recommends again.
  for (const asks of [
    { question: "Which hook now?", options: ab },
    { question: "Which?", options: [...ab, { label: "C" }] },
  ]) {
    const changed = { ...touched, decision: asks };
    expect(chosenIn(changed, decisionOf(asks)!, picks)).toEqual({ options: ["B"] });
  }
  // Nothing to choose in any of them is nothing to send.
  expect(answersFor(items.slice(0, 1), {}).ready).toBe(false);

  expect(byAgent(after.answers).map((group) => group.map((a) => a.id))).toEqual([["extras"], ["hook", "open"]]);
});

test("Other is an answer in the person's own words, once something is typed there", () => {
  const asks = { question: "Which day?", options: [{ label: "Monday", recommended: true }, { label: "Tuesday" }], other: true };
  const items = [item("day", { decision: asks }), item("agree", { decision: { question: "Send?", options: [{ label: "Send" }], other: true } })];
  const [day, agree] = items;
  // Chosen, but empty: not yet.
  const empty = { [pickKey(day)]: { options: [], other: "" }, [pickKey(agree)]: { options: ["Send"] } };
  expect(answersFor(items, empty).ready).toBe(false);
  const typed = { ...empty, [pickKey(day)]: { options: [], other: "  Friday after 3 " } };
  const all = answersFor(items, typed);
  expect(all.ready).toBe(true);
  // With Other, even a lone option is one to choose, sent with the rest.
  expect(all.answers).toMatchObject([
    { id: "day", options: [], other: "Friday after 3", said: "Which day? Friday after 3" },
    { id: "agree", options: ["Send"], said: "Send? Send" },
  ]);
  expect(all.answers[1].other).toBeUndefined();
  // Not where the item doesn't offer it.
  const without = item("plain", { decision: { ...asks, other: false } });
  expect(chosenIn(without, decisionOf(without.decision)!, { [pickKey(without)]: { options: [], other: "x" } })).toEqual({ options: [] });

  // Its number is the one after the last option: in place of an option, or beside them where several can be chosen.
  const on = (key: string, of: InboxItem, picks = {}) => keyAction(key, false, [of], itemKey(of), picks);
  expect(on("3", day)).toEqual({ kind: "pick", item: day, pick: { options: [], other: "" } });
  expect(on("1", day, typed)).toEqual({ kind: "pick", item: day, pick: { options: ["Monday"] } });
  expect(on("enter", day, typed)).toMatchObject({ kind: "send", answers: [{ other: "Friday after 3" }] });
  expect(on("enter", day, empty)).toBeNull();
  const several = item("extras", { decision: { ...asks, multiple: true } });
  expect(on("3", several)).toEqual({ kind: "pick", item: several, pick: { options: ["Monday"], other: "" } });
  expect(on("3", several, { [pickKey(several)]: { options: ["Monday"], other: "x" } })).toEqual({
    kind: "pick",
    item: several,
    pick: { options: ["Monday"] },
  });
});

test("an item's chat is found again: one being answered, or the last asked in", () => {
  const hook = item("hook", { agent: "coach" });
  const chat = (id: string, more = {}) => ({ id, title: "", asked: 0, agent: "coach", item: "hook", ...more });
  expect(chatOf(hook, "/ws", [], [])).toBeNull();
  // Another agent's item of the same id, or a chat about nothing, isn't it.
  expect(chatOf(hook, "/ws", [chat("1", { agent: "email" }), chat("2", { item: null })], [])).toBeNull();
  expect(chatOf(hook, "/ws", [chat("3"), chat("2")], [])).toBe("3");
  const writing = (workspace: string) => ({
    workspace,
    chat: "9",
    agent: "coach",
    item: "hook",
    turn: { question: "", asked: 0, answer: "", steps: [], stopped: false },
    asking: [],
  });
  expect(chatOf(hook, "/ws", [chat("3")], [writing("/ws")])).toBe("9");
  expect(chatOf(hook, "/ws", [chat("3")], [writing("/other")])).toBe("3");
});

test("the keyboard moves between cards, chooses, sends, opens, chats and marks done", () => {
  const items = lastUpdatedFirst([
        item("a", { updated: 400, decision: { question: "Which?", options: [{ label: "A" }, { label: "B", recommended: true }, { label: "C" }] } }),
        item("b", { updated: 300, decision: { question: "Which ones?", options: [{ label: "X" }, { label: "Y" }], multiple: true } }),
        item("c", { updated: 200, decision: { question: "Send?", options: [{ label: "Send it" }] } }),
        item("d", { updated: 100 }),
      ]);
  const [a, b, c, d] = items;
  const on = (key: string, cursor: InboxItem | null, picks = {}, mod = false) =>
    keyAction(key, mod, items, cursor && itemKey(cursor), picks);

  // The first key lands on the first card; the ends hold.
  expect(on("j", null)).toEqual({ kind: "move", to: a });
  expect(on("arrowdown", a)).toEqual({ kind: "move", to: b });
  expect(on("k", b)).toEqual({ kind: "move", to: a });
  expect(on("arrowup", a)).toEqual({ kind: "move", to: a });
  expect(on("j", d)).toEqual({ kind: "move", to: d });
  // Without a card under it, a key does nothing.
  for (const key of ["1", "enter", "o", "c", "d"]) expect(on(key, null)).toBeNull();

  // A number chooses one, or ticks and unticks where several can be chosen.
  expect(on("3", a)).toEqual({ kind: "pick", item: a, pick: { options: ["C"] } });
  expect(on("4", a)).toBeNull();
  expect(on("2", b)).toEqual({ kind: "pick", item: b, pick: { options: ["Y"] } });
  expect(on("2", b, { [pickKey(b)]: { options: ["X", "Y"] } })).toEqual({ kind: "pick", item: b, pick: { options: ["X"] } });
  expect(on("1", c)).toBeNull();

  // Enter sends what's chosen: the recommendation, the person's choice, or the one thing to agree to.
  expect(on("enter", a)).toMatchObject({ kind: "send", answers: [{ id: "a", options: ["B"], said: "Which? B" }] });
  expect(on("enter", a, { [pickKey(a)]: { options: ["C"] } })).toMatchObject({ kind: "send", answers: [{ options: ["C"] }] });
  expect(on("enter", b)).toBeNull();
  expect(on("enter", c)).toMatchObject({ kind: "send", answers: [{ id: "c", options: ["Send it"] }] });
  expect(on("enter", d)).toBeNull();
  // ⌘Enter sends all, once something is chosen in each.
  expect(on("enter", null, {}, true)).toBeNull();
  expect(on("enter", null, { [pickKey(b)]: { options: ["X"] } }, true)).toMatchObject({
    kind: "send",
    answers: [{ id: "a", options: ["B"] }, { id: "b", options: ["X"] }],
  });
  expect(on("j", a, {}, true)).toBeNull();

  expect(on("o", a)).toEqual({ kind: "open", item: a });
  expect(on("arrowright", d)).toEqual({ kind: "open", item: d });
  expect(on("c", a)).toEqual({ kind: "chat", item: a });
  // Done is for an item with nothing to answer: a decision is answered, or left.
  expect(on("d", d)).toEqual({ kind: "done", item: d });
  expect(on("d", a)).toBeNull();
});

test("answers wait a moment before they go, and can be taken back", () => {
  vi.useFakeTimers();
  const sent: string[][] = [];
  const held = new Held((answers) => sent.push(answers.map((a) => a.id)));
  let changes = 0;
  held.subscribe(() => changes++);
  const answer = (id: string) => ({ agent: "email", id, options: ["A"], said: "Which? A" });

  held.hold([answer("a"), answer("b")]);
  expect(held.all().map((a) => a.id)).toEqual(["a", "b"]);
  vi.advanceTimersByTime(HOLD_MS - 1);
  expect(sent).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(sent).toEqual([["a", "b"]]);
  expect(held.all()).toEqual([]);

  // Taken back, they never go.
  held.hold([answer("c")]);
  held.undo();
  vi.advanceTimersByTime(HOLD_MS * 2);
  expect(sent).toEqual([["a", "b"]]);

  // A new round sends the one before it right away.
  held.hold([answer("d")]);
  held.hold([answer("e")]);
  expect(sent).toEqual([["a", "b"], ["d"]]);
  vi.advanceTimersByTime(HOLD_MS);
  expect(sent).toEqual([["a", "b"], ["d"], ["e"]]);
  // Each round shows, and goes.
  expect(changes).toBe(8);
  vi.useRealTimers();
});

test("a chat about an item starts by saying which", () => {
  expect(chatAbout(item("a", { title: "9 replies to approve" }))).toBe("About “9 replies to approve”: ");
});

test("a block is read as written, and one this version can't draw says so", () => {
  expect(blockOf({ type: "text", text: "Three need you." })).toEqual({ type: "text", text: "Three need you." });
  expect(blockOf({ type: "facts", facts: [{ label: "New", value: "23" }, { label: "Odd", value: 6 }] })).toEqual({
    type: "facts",
    facts: [{ label: "New", value: "23" }],
  });
  for (const odd of [{ type: "chart", series: [] }, { type: "text" }, { type: "facts", facts: [] }, "text", null]) {
    expect(blockOf(odd)).toEqual({ type: "unknown" });
  }
});

test("an item says when it was last written, and whether that was an update", () => {
  const now = new Date(2026, 11, 1, 18, 0).getTime();
  const at = (hour: number, day = 1) => new Date(2026, 11, day, hour, 0).getTime() / 1000;
  const made = item("a", { made: at(8), updated: at(8) });
  expect(wasUpdated(made)).toBe(false);
  expect(itemWhen(made, now, "en-GB")).toBe("8:00");
  const updated = item("a", { made: at(16, 0), updated: at(16, 0) + 60 });
  expect(wasUpdated(updated)).toBe(true);
  expect(itemWhen(updated, now, "en-GB")).toBe("Yesterday");
});

test("an open item is found again by its agent and id", () => {
  const ref = { agent: "email", id: "a" };
  expect(sameItem(ref, { ...ref })).toBe(true);
  expect(sameItem(ref, { ...ref, agent: "coach" })).toBe(false);
  expect(sameItem(ref, { ...ref, id: "b" })).toBe(false);
});

test("one at a time shows the item open, or the one where the person left off", () => {
  const items: InboxItem[] = ["a", "b", "c"].map((id) => item(id));
  expect(shownOne(items, { agent: "email", id: "b" }, 0)?.id).toBe("b");
  expect(shownOne(items, null, 1)?.id).toBe("b");
  // The last one was answered: the one before takes its place.
  expect(shownOne(items, null, 3)?.id).toBe("c");
  // The open one has gone: the one now where it was.
  expect(shownOne(items, { agent: "email", id: "gone" }, 1)?.id).toBe("b");
  expect(shownOne([], null, 0)).toBeNull();
});

test("one at a time steps to the item before or after, and stops at either end", () => {
  const items: InboxItem[] = ["a", "b", "c"].map((id) => item(id));
  expect(stepFrom(items, items[1], 1)?.id).toBe("c");
  expect(stepFrom(items, items[1], -1)?.id).toBe("a");
  expect(stepFrom(items, items[0], -1)).toBeNull();
  expect(stepFrom(items, items[2], 1)).toBeNull();
  expect([oneStep("arrowleft"), oneStep("k"), oneStep("arrowright"), oneStep("j"), oneStep("d")]).toEqual([-1, -1, 1, 1, 0]);
});

test("a chat about an item is on the item's task, and answers carry on where the items were reported", () => {
  const hook = item("hook", { agent: "coach", title: "Hook", task: "ep42", step: "s1" });
  expect(itemChatStart(hook, "/ws", [], [])).toEqual({ agent: "coach", draft: "About “Hook”: ", item: "hook", task: { task: "ep42", step: "s1" } });
  expect(itemChatStart({ ...hook, task: null, step: null }, "/ws", [], []).task).toBeUndefined();
  const chat = (id: string, more = {}) => ({ id, title: "", asked: 0, agent: "coach", ...more });
  expect(itemChatStart(hook, "/ws", [chat("5", { item: "hook" })], [])).toEqual({ agent: "coach", chat: "5" });

  const answer = (id: string) => ({ agent: "coach", id, options: ["A"], said: "" });
  const chats = [chat("1", { reported: ["hook"] }), chat("2", { reported: ["hook", "title"] })];
  expect(answersChat([answer("hook"), answer("title")], "/ws", chats, [])).toBe("2");
  expect(answersChat([answer("hook")], "/ws", chats, [])).toBe("1");
  // Not one where they weren't all reported, nor another agent's.
  expect(answersChat([answer("other")], "/ws", chats, [])).toBeNull();
  expect(answersChat([{ ...answer("hook"), agent: "mail" }], "/ws", chats, [])).toBeNull();
  // Not while it's answering: a new one then.
  const busy = { workspace: "/ws", chat: "1", agent: "coach", turn: { question: "", asked: 0, answer: "", steps: [], stopped: false }, asking: [] };
  expect(answersChat([answer("hook")], "/ws", chats, [busy])).toBeNull();
});
