// @vitest-environment jsdom
// Snooze: the times to choose from, when work that was put away is back,
// and the sidebar's "Snoozed" with a row's menu.
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { activity } from "./activity.ts";
import { type WorkEntry, allWork } from "./allWork.ts";
import type { ChatSummary, ProjectSummary, TaskSummary, WorkspaceInfo } from "./api.ts";
import { type Answering, asked } from "./chat.ts";
import { ProjectWork } from "./ProjectWork.tsx";
import { asleep, canSnooze, over, snoozeChoices, snoozeKey, snoozedUntil } from "./snooze.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const workspace = { path: "/a", name: "Team", deviceId: "mac" } as WorkspaceInfo;
const projects: ProjectSummary[] = [{ id: "mail", name: "Mail", description: "", icon: null, schedules: [] }];
const chat = (id: string, title: string, at: number, more: Partial<ChatSummary> = {}): ChatSummary => ({ id, title, asked: at, answered: at + 10, agent: "mail", ...more });
const task = (id: string, title: string): TaskSummary => ({ id, title, made: 1, project: "mail", done: null, checklist: [], todos: { ticked: 0, total: 0 } });
const asking = (id: string, at: number): Answering => ({
  workspace: "/a",
  chat: id,
  agent: "mail",
  turn: asked("May I?", at),
  asking: [{ id: "r", does: "Run the command", what: "ls", why: "" }],
});
const at = (day: number, hour: number, minute = 0) => new Date(2027, 0, day, hour, minute).getTime();

test("the times to choose from: in three hours, tomorrow morning, and Monday morning", () => {
  // Saturday 2 January 2027, 14:30.
  const choices = snoozeChoices(at(2, 14, 30));
  expect(choices.map((c) => c.label)).toEqual(["Snooze for 3 hours", "Snooze until tomorrow", "Snooze until Monday"]);
  expect(choices.map((c) => c.until)).toEqual([at(2, 17, 30), at(3, 9), at(4, 9)]);
  // On a Monday, Monday is the next one.
  expect(snoozeChoices(at(4, 8)).at(-1)!.until).toBe(at(11, 9));
  expect(snoozeChoices(at(3, 23)).map((c) => c.until)).toEqual([at(4, 2), at(4, 9), at(4, 9)]);
});

test("when it's back is said in a few words", () => {
  const now = at(2, 14, 30);
  expect(snoozedUntil(at(2, 17, 30), now, "en-GB")).toBe("17:30");
  expect(snoozedUntil(at(3, 9), now, "en-GB")).toBe("tomorrow, 9:00");
  expect(snoozedUntil(at(4, 9), now, "en-GB")).toBe("Mon 4 Jan, 9:00");
});

test("work that was put away is back at its time, when it needs the person, and when something is asked in it", () => {
  const tasks = [task("ep", "Ep. 42")];
  const entries = (chats: ChatSummary[], writing: Answering[] = [], items: { task: string }[] = []) =>
    allWork(tasks, activity(chats, writing, "/a", { since: 0, at: {} }, { tasks, items: items as never }));
  const of = (work: WorkEntry[], key: string) => work.find((e) => e.key === key)!;
  const snooze = { until: 5000, since: 1000 };
  const quiet = entries([chat("1", "Plan", 500), chat("2", "Cut", 600, { task: "ep" })]);
  expect([asleep(of(quiet, "1"), snooze, 2000), asleep(of(quiet, "ep"), snooze, 2000)]).toEqual([true, true]);
  // Its time came.
  expect(asleep(of(quiet, "1"), snooze, 5000)).toBe(false);
  // Never put away.
  expect(asleep(of(quiet, "1"), undefined, 2000)).toBe(false);
  // It waits for a yes, or has something in the Inbox: nothing that needs the person is away, or can be put away.
  const needs = entries([chat("1", "Plan", 500), chat("2", "Cut", 600, { task: "ep" })], [asking("1", 700)], [{ task: "ep" }]);
  expect([asleep(of(needs, "1"), snooze, 2000), asleep(of(needs, "ep"), snooze, 2000)]).toEqual([false, false]);
  expect([canSnooze(of(needs, "1")), canSnooze(of(quiet, "1"))]).toEqual([false, true]);
  // Something was asked in it since, in the chat or in the task's newest.
  const said = entries([chat("1", "Plan", 1500), chat("3", "Teaser", 1600, { task: "ep" }), chat("2", "Cut", 600, { task: "ep" })]);
  expect([asleep(of(said, "1"), snooze, 2000), asleep(of(said, "ep"), snooze, 2000)]).toEqual([false, false]);
  // Done, it's under "Done".
  expect(asleep(of(entries([chat("1", "Plan", 500, { done: 800 })]), "1"), snooze, 2000)).toBe(false);

  // What's over is forgotten: what came back, and what's past its time, also of work that isn't listed.
  const key = (id: string) => snoozeKey("/a", of(quiet, id));
  const snoozed = { [key("1")]: snooze, [key("ep")]: snooze, "/a\ngone": { until: 1500, since: 1 }, "/a\nlater": snooze, "/b\nother": snooze };
  expect(over(snoozed, quiet, "/a", 2000)).toEqual(["/a\ngone"]);
  expect(over(snoozed, needs, "/a", 2000).sort()).toEqual(["/a\n1", "/a\nep", "/a\ngone"]);
});

let root: Root;
beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(at(2, 14, 30));
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const titles = (within = "") => [...document.querySelectorAll<HTMLButtonElement>(`${within} .work-row > .row-button`)].map((row) => row.textContent);
const press = (target: Element | null | undefined) => act(() => (target as HTMLElement).click());
const menuItem = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=menuitem]")].find((b) => b.textContent === label);
const more = (title: string) => document.querySelector(`button[aria-label='More for “${title}”']`);
/** The rows under Mail, without those under "Snoozed". */
const listed = () => titles("ul[aria-label=\"Mail's work\"]");

test("a row is put away from its menu, is under “Snoozed” until it's back, and comes back with “Unsnooze”", async () => {
  const tasks = [task("ep", "Ep. 42")];
  const chats = [chat("2", "Reply to Anna", 200), chat("1", "Plan", 100)];
  const show = (writing: Answering[] = []) => {
    const work = allWork(tasks, activity(chats, writing, "/a", { since: 0, at: {} }, { tasks }));
    const actions = { open: vi.fn(), openInNewTab: vi.fn(), markDone: vi.fn(), remove: vi.fn() };
    act(() => root.render(createElement(ProjectWork, { workspace, projects, pages: [], work, openProject: null, openWork: null, onSelect: vi.fn(), onNew: vi.fn(), onChat: vi.fn(), actions })));
  };
  show();
  expect(titles()).toEqual(["Ep. 42", "Reply to Anna", "Plan"]);
  expect(document.querySelector(".snoozed-work")).toBeNull();

  await press(more("Plan"));
  await press(menuItem("Snooze until tomorrow"));
  await press(more("Ep. 42"));
  await press(menuItem("Snooze for 3 hours"));
  // Away from its project's list, and counted under "Snoozed", which is folded.
  expect(titles()).toEqual(["Reply to Anna"]);
  const snoozed = () => document.querySelector<HTMLButtonElement>(".snoozed-work > .row-button");
  expect(snoozed()!.textContent).toBe("Snoozed2");
  await press(snoozed());
  // The first back first, each saying when.
  const away = titles(".snoozed-work");
  expect(away).toHaveLength(2);
  expect([away[0].startsWith("Ep. 42"), away[1].startsWith("Plantomorrow, ")]).toEqual([true, true]);
  expect(document.querySelector(".snoozed-work .work-row > .row-button")!.getAttribute("aria-label")).toMatch(/^Ep\. 42, snoozed until \d/);
  // Kept on the device.
  expect(Object.keys(JSON.parse(localStorage.getItem("sawmill.snoozed")!)).sort()).toEqual(["/a\n1", "/a\nep"]);

  // It can't be put away again while it's away: it's brought back.
  await press(more("Plan"));
  expect(menuItem("Snooze until tomorrow")).toBeUndefined();
  await press(menuItem("Unsnooze"));
  expect(listed()).toEqual(["Reply to Anna", "Plan"]);

  // At its time the other is back by itself, and "Snoozed" is gone.
  await act(() => vi.advanceTimersByTime(3 * 3_600_000 + 1000));
  expect(titles()).toEqual(["Ep. 42", "Reply to Anna", "Plan"]);
  expect(document.querySelector(".snoozed-work")).toBeNull();
  expect(localStorage.getItem("sawmill.snoozed")).toBe("{}");

  // One that comes to need the person is back sooner, and stays once that's answered.
  await press(more("Plan"));
  await press(menuItem("Snooze until Monday"));
  expect(listed()).toEqual(["Ep. 42", "Reply to Anna"]);
  show([asking("1", Date.now())]);
  expect(listed()).toEqual(["Plan", "Ep. 42", "Reply to Anna"]);
  show();
  expect(listed()).toContain("Plan");
  expect(document.querySelector(".snoozed-work")).toBeNull();
  // What needs the person can't be put away.
  show([asking("2", Date.now())]);
  await press(more("Reply to Anna"));
  expect(menuItem("Snooze until tomorrow")).toBeUndefined();
});
