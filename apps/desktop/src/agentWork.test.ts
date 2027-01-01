// @vitest-environment jsdom
// Work's sidebar: the work that isn't done under who it's with, how much
// of it each list shows, and what a row and its menu do.
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { type ActivityRow, activity } from "./activity.ts";
import { AgentWork } from "./AgentWork.tsx";
import { entryAgent, entryState, listedWork, workByAgent } from "./agentWork.ts";
import { type WorkEntry, allWork, workTitle } from "./allWork.ts";
import type { AgentSummary, ChatSummary, TaskStep, TaskSummary, WorkspaceInfo } from "./api.ts";
import { type Answering, NEW_AGENT, asked } from "./chat.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const workspace = { path: "/workspaces/team", name: "Team", deviceId: "mac" } as WorkspaceInfo;
const agent = (id: string, name: string): AgentSummary => ({ id, name, description: "", icon: null, schedules: [] });
const agents = [agent("video", "Video"), agent("mail", "Mail")];
const chat = (id: string, title: string, at: number, who: string | null, more: Partial<ChatSummary> = {}): ChatSummary => ({
  id,
  title,
  asked: at,
  answered: at + 10,
  agent: who,
  ...more,
});
const step = (id: string, who: string | null, done: number | null = null): TaskStep => ({ id, title: id, agent: who, skill: null, done, result: null, pages: [], skipped: null });
const task = (id: string, title: string, steps: TaskStep[], done: number | null = null): TaskSummary => ({ id, title, made: 1, done, steps });
const writing = (id: string, at: number, who: string | null, asking = false): Answering => ({
  workspace: "/a",
  chat: id,
  agent: who,
  turn: asked(`Question ${id}`, at),
  asking: asking ? [{ id: "r", does: "Run the command", what: "ls", why: "" }] : [],
});
/** The sidebar's lists, as titles by who they're with. */
const lists = (entries: WorkEntry[]) => Object.fromEntries([...workByAgent(entries, agents)].map(([who, its]) => [who ?? "sawyer", its.map(workTitle)]));

test("work that isn't done is listed under who it's with: a chat's agent, and a task's the one it started with", () => {
  const tasks = [
    // The person records first: it's the editor's, whose step is the first an agent has.
    task("ep", "Ep. 42", [step("record", null), step("edit", "video"), step("mail", "mail")]),
    // Started in a chat with Mail, though its first step is the editor's.
    task("launch", "Launch", [step("cut", "video"), step("send", "mail")]),
    task("old", "Ep. 41", [step("edit", "video", 5)]),
  ];
  const chats = [
    chat("5", "Send the launch mail", 500, "mail", { task: "launch", step: "send" }),
    chat("4", "Cut the teaser", 400, "video", { task: "launch", step: "cut" }),
    chat("3", "Plan the launch", 300, "mail", { task: "launch", step: "send" }),
    chat("2", "Title ideas", 200, null),
    chat("1", "Make a coach", 100, NEW_AGENT),
    chat("0", "Old question", 50, "gone"),
    chat("d", "Sorted", 40, "mail", { done: 60 }),
  ];
  const entries = allWork(tasks, activity(chats, [], "/a", undefined, { tasks }));
  expect(lists(entries)).toEqual({
    mail: ["Launch"],
    sawyer: ["Title ideas", "Make a coach", "Old question"],
    video: ["Ep. 42"],
  });
  // What's done is nobody's in the sidebar: the task whose steps are done, and the chat marked done.
  expect(entries.filter((e) => e.done).map(workTitle)).toEqual(["Ep. 41", "Sorted"]);
  const of = (title: string) => entries.find((e) => workTitle(e) === title)!;
  expect([entryAgent(of("Ep. 42"), agents), entryAgent(of("Ep. 42"), [])]).toEqual(["video", null]);
  // A task without a conversation here can't say whether it's at work elsewhere.
  expect(entryState(of("Ep. 42"))).toBe("idle");
});

test("what waits or is stuck comes first, then what's at work, then the rest by when, whether seen or not", () => {
  const chats = [chat("4", "Newest", 400, "mail"), chat("3", "Unseen", 300, "mail"), chat("2", "Asks", 200, "mail"), chat("1", "Works", 100, "mail")];
  const answering = [writing("2", 210, "mail", true), writing("1", 110, "mail")];
  const seen = { since: 0, at: { "/a\n4": 410 } };
  const order = (rows: ActivityRow[]) => lists(allWork([], rows)).mail;
  const before = activity(chats, answering, "/a", seen);
  expect(before.map((r) => r.state)).toEqual(["waiting", "working", "idle", "finished"]);
  expect(order(before)).toEqual(["Asks", "Works", "Newest", "Unseen"]);
  // Looking at the one that finished changes its sign, not where it is.
  const after = activity(chats, answering, "/a", { since: 0, at: { ...seen.at, "/a\n3": 310 } });
  expect(after.map((r) => r.state)).toEqual(["waiting", "working", "idle", "idle"]);
  expect(order(after)).toEqual(order(before));
});

test("a list shows everything that moves and the newest few of the rest, seen or not", () => {
  const chats = [chat("w", "Works", 10, "mail"), ...[5, 4, 3, 2, 1].map((n) => chat(`${n}`, `Chat ${n}`, n * 100, "mail"))];
  const unseen = { since: 0, at: {} };
  const entries = workByAgent(allWork([], activity(chats, [writing("w", 20, "mail")], "/a", unseen)), agents).get("mail")!;
  const shown = (quiet: number) => {
    const { listed, more } = listedWork(entries, quiet);
    return [listed.map(workTitle), more.map(workTitle)];
  };
  expect(shown(2)).toEqual([["Works", "Chat 5", "Chat 4"], ["Chat 3", "Chat 2", "Chat 1"]]);
  expect(shown(6)).toEqual([["Works", "Chat 5", "Chat 4", "Chat 3", "Chat 2", "Chat 1"], []]);
});

let root: Root;
beforeEach(() => {
  localStorage.clear();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

const rows = () => [...document.querySelectorAll<HTMLButtonElement>(".work-row > .row-button")];
const titles = () => rows().map((row) => row.textContent);
const press = (target: Element | null | undefined) => act(() => (target as HTMLElement).click());
const menuItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((b) => b.textContent === label);

test("the sidebar lists the chats with Sawyer, then each agent with its work under it, which opens, folds away, and is marked done from its menu", async () => {
  const tasks = [task("ep", "Ep. 42", [step("edit", "video")])];
  const chats = [
    chat("9", "Cut the teaser", 900, "video", { task: "ep", step: "edit" }),
    ...[8, 7, 6, 5, 4, 3, 2].map((n) => chat(`${n}`, `Mail ${n}`, n * 100, "mail")),
    chat("1", "Title ideas", 100, null),
  ];
  const work = allWork(tasks, activity(chats, [writing("2", 250, "mail")], "/a", { since: 0, at: {} }, { tasks }));
  const actions = { open: vi.fn(), openInNewTab: vi.fn(), markDone: vi.fn(), remove: vi.fn() };
  const [onSelect, onNew, onChat] = [vi.fn(), vi.fn(), vi.fn()];
  const show = (openWork: string | null = null) =>
    act(() => root.render(createElement(AgentWork, { workspace, agents, pages: [], work, openAgent: null, openWork, onSelect, onNew, onChat, actions })));
  show();
  // The chats with Sawyer first, with no row over them, then the agents by name; Mail's shows what's at work and its newest six.
  expect([...document.querySelectorAll(".agents ul[aria-label]")].map((list) => list.getAttribute("aria-label"))).toEqual(["Chats with Sawyer", "Mail's work", "Video's work"]);
  expect([...document.querySelectorAll(".agents .tree-row:not(.work-row) .tree-title")].map((t) => t.textContent)).toEqual(["Mail", "Video"]);
  expect(document.querySelectorAll(".work-row .who-sawyer")).toHaveLength(1);
  expect(titles()).toEqual(["Title ideas", "Mail 2", "Mail 8", "Mail 7", "Mail 6", "Mail 5", "Mail 4", "Mail 3", "Ep. 42"]);
  expect(rows().map((row) => row.getAttribute("aria-label"))).toContain("Mail 2, at work");
  expect(document.querySelector(".work-more")).toBeNull();

  await press(rows().at(-1));
  expect(actions.open).toHaveBeenCalledWith(expect.objectContaining({ key: "ep" }));
  show("ep");
  expect(rows().at(-1)!.getAttribute("aria-current")).toBe("page");

  // A task is marked done from its menu; a chat whose answer ended also goes to the Trash from it.
  await press(document.querySelector("button[aria-label='More for “Ep. 42”']"));
  expect(menuItem("Move to Trash")).toBeUndefined();
  await press(menuItem("Mark as done"));
  expect(actions.markDone).toHaveBeenCalledWith(expect.objectContaining({ key: "ep" }));
  await press(document.querySelector("button[aria-label='More for “Mail 8”']"));
  await press(menuItem("Move to Trash"));
  expect(actions.remove).toHaveBeenCalledWith(expect.objectContaining({ id: "8" }));
  // One still at work is neither.
  await press(document.querySelector("button[aria-label='More for “Mail 2”']"));
  expect([menuItem("Mark as done"), menuItem("Move to Trash")]).toEqual([undefined, undefined]);
  await press(menuItem("Open in new tab"));
  expect(actions.openInNewTab).toHaveBeenCalledWith(expect.objectContaining({ key: "2" }));

  // An agent's row opens its page, and has a button for a new chat with it.
  await press([...document.querySelectorAll(".tree-title")].find((t) => t.textContent === "Mail"));
  expect(onSelect).toHaveBeenCalledWith("mail");
  await press(document.querySelector("button[aria-label='New chat with Video']"));
  expect(onChat).toHaveBeenLastCalledWith("video");
  await press([...document.querySelectorAll("button")].find((b) => b.textContent === "New project"));
  expect(onNew).toHaveBeenCalled();

  // Folded away, its row has the signs of its work, and it stays folded.
  await press(document.querySelector("button[aria-label=\"Hide Mail's work\"]"));
  expect(titles()).toEqual(["Title ideas", "Ep. 42"]);
  expect(document.querySelector(".activity-signs .saw-spinner")).not.toBeNull();
  expect(JSON.parse(localStorage.getItem("sawmill.foldedAgents")!)).toEqual(["mail"]);
  await press(document.querySelector("button[aria-label=\"Show Mail's work\"]"));
  expect(titles()).toHaveLength(9);
});

test("a long list ends in “Show more”, which shows the rest", async () => {
  const chats = [9, 8, 7, 6, 5, 4, 3, 2].map((n) => chat(`${n}`, `Mail ${n}`, n * 100, "mail"));
  const work = allWork([], activity(chats, [], "/a"));
  const actions = { open: vi.fn(), openInNewTab: vi.fn(), markDone: vi.fn(), remove: vi.fn() };
  act(() => root.render(createElement(AgentWork, { workspace, agents, pages: [], work, openAgent: null, openWork: null, onSelect: vi.fn(), onNew: vi.fn(), onChat: vi.fn(), actions })));
  expect(titles()).toHaveLength(6);
  const more = () => document.querySelector<HTMLButtonElement>(".work-more")!;
  expect(more().textContent).toBe("Show 2 more");
  await press(more());
  expect(titles()).toHaveLength(8);
  expect(more().textContent).toBe("Show less");
});
