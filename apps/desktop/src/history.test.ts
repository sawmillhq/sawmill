import { describe, expect, it } from "vitest";
import { type History, type Place, NO_HISTORY, step, visit } from "./history.ts";

const page = (id: string): Place => ({ kind: "page", page: id });
const project: Place = { kind: "project", project: "mail" };
const skill: Place = { kind: "page", page: "reply", project: "mail" };
const inbox: Place = { kind: "inbox", item: null };
const all = () => true;

const visited = (...places: Place[]) => places.reduce(visit, NO_HISTORY);

describe("visit", () => {
  it("keeps the places in order, without the same one twice in a row", () => {
    const h = visited(page("a"), page("a"), project, skill, inbox);
    expect(h.places).toEqual([page("a"), project, skill, inbox]);
    expect(h.at).toBe(3);
  });

  it("drops what was ahead when something new opens after going back", () => {
    const back: History = { ...visited(page("a"), page("b"), page("c")), at: 0 };
    expect(visit(back, page("d")).places).toEqual([page("a"), page("d")]);
    // Going back itself shows the history's place: nothing changes.
    expect(visit(back, page("a"))).toBe(back);
  });

  it("keeps a page in its place once it's known to be a project's", () => {
    const h = visited(project, page("reply"), skill);
    expect(h.places).toEqual([project, skill]);
    expect(h.at).toBe(1);
  });

  it("puts the conversation a task opens on in the task's place, and keeps the task's own view in its own", () => {
    const task = (more: object = {}): Place => ({ kind: "page", page: "ep42", task: true, ...more });
    const chat: Place = { kind: "chat", chat: "c1" };
    // Back doesn't lead to the task itself, which would only lead on again.
    expect(visited(inbox, task(), chat).places).toEqual([inbox, chat]);
    expect(visited(inbox, task(), task({ notes: true })).places).toEqual([inbox, task({ notes: true })]);
    expect(visited(inbox, chat, task({ notes: true })).places).toHaveLength(3);
  });

  it("keeps each chat in a place of its own, once it's known which it is", () => {
    const chat = (id?: string, agent?: string): Place => ({ kind: "chat", ...(id && { chat: id, agent }) });
    // A new chat learns its id, and who it's with: still the one place.
    expect(visited(inbox, chat(), chat("c1"), chat("c1", "mail")).places).toEqual([inbox, chat("c1", "mail")]);
    // Another chat, with a moment between where it isn't known yet.
    const h = visited(inbox, chat("c1"), chat(), chat("c2"));
    expect(h.places).toEqual([inbox, chat("c1"), chat("c2")]);
    expect(step(h, -1, chat("c2"), all)).toBe(1);
    // From a new chat, back leads to the chat it was started from.
    expect(step(h, -1, chat(), all)).toBe(2);
  });

  it("puts what's chosen in a new tab in its place", () => {
    const blank: Place = { kind: "new", mode: "library" };
    expect(visited(page("a"), blank, page("b"))).toEqual({ places: [page("a"), page("b")], at: 1 });
  });

  it("keeps the last hundred", () => {
    const h = visited(...Array.from({ length: 120 }, (_, i) => page(String(i))));
    expect(h.places).toHaveLength(100);
    expect(h.places[0]).toEqual(page("20"));
    expect(h.at).toBe(99);
  });
});

describe("step", () => {
  const h = visited(page("a"), project, inbox);

  it("goes back to the conversation that filled the window, and on from it", () => {
    const chat: Place = { kind: "chat" };
    const withChat = visited(page("a"), chat, chat, page("b"));
    expect(withChat.places).toEqual([page("a"), chat, page("b")]);
    expect(step(withChat, -1, page("b"), all)).toBe(1);
    expect(step({ ...withChat, at: 1 }, -1, chat, all)).toBe(0);
    expect(step({ ...withChat, at: 1 }, 1, chat, all)).toBe(2);
  });

  it("goes back and forward", () => {
    expect(step(h, -1, inbox, all)).toBe(1);
    expect(step(h, 1, inbox, all)).toBeNull();
    const back = { ...h, at: 1 };
    expect(step(back, -1, project, all)).toBe(0);
    expect(step(back, 1, project, all)).toBe(2);
    expect(step({ ...h, at: 0 }, -1, page("a"), all)).toBeNull();
    expect(step(NO_HISTORY, -1, null, all)).toBeNull();
  });

  it("skips places that are gone", () => {
    expect(step(h, -1, inbox, (p) => p.kind !== "project")).toBe(0);
    expect(step(h, -1, inbox, (p) => p.kind === "inbox")).toBeNull();
  });

  it("goes back to the last place from nothing open", () => {
    expect(step(h, -1, null, all)).toBe(2);
    // The open page was deleted: the place before it.
    expect(step(h, -1, null, (p) => p.kind !== "inbox")).toBe(1);
    expect(step(h, 1, null, all)).toBeNull();
  });
});
