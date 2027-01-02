// @vitest-environment jsdom
// A project's skills are on its page, each with its schedule and "Run", and
// not in the sidebar, where its row only says when one starts next (its
// work under it is in projectWork.test.ts); the
// empty Inbox says that for every project.
import { clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProjectSkills } from "./ProjectSkills.tsx";
import { ProjectWork } from "./ProjectWork.tsx";
import type { ProjectSummary, PageSummary, Schedule, WorkspaceInfo } from "./api.ts";
import { InboxOverview } from "./InboxOverview.tsx";
import { allSchedules, upcoming } from "./schedules.ts";
import { WorkspaceContext } from "./workspace.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const workspace = { path: "/workspaces/team", name: "Team", deviceId: "mac" } as WorkspaceInfo;
const daily: Schedule = { skill: "triage", days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"], times: ["08:00"], device: "mac", deviceName: "Mac", prompt: "" };
const mail = (schedules: Schedule[] = []): ProjectSummary => ({ id: "mail", name: "Mail", description: "", icon: null, schedules });
const page = (id: string, title: string, kind: PageSummary["kind"], parent: string | null = null): PageSummary => ({
  id,
  title,
  parent,
  kind,
  project: "mail",
  database: null,
  position: null,
  icon: null,
});
const triage = page("triage", "Triage", "skill");
const reply = page("reply", "Reply", "skill");
const policy = page("policy", "Policy", "page", "triage");
const pages = [triage, policy, reply];

let root: Root;
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearMocks();
});

const noop = () => {};
const text = (selector: string) => [...document.querySelectorAll(selector)].map((el) => el.textContent?.trim());

it("lists a project's skills on its page, each to open, to run and with its schedule", () => {
  const [onOpen, onNew, onRun] = [vi.fn(), vi.fn(), vi.fn()];
  act(() =>
    root.render(createElement(ProjectSkills, { workspace, project: mail([daily]), pages, onOpen, onNew, onRun, onMove: noop, onChanged: noop, onError: noop })),
  );
  // The skills, not the page under one: that's on the skill's own page.
  expect(text(".project-skill-open")).toEqual(["Triage", "Reply"]);
  expect(text(".skill-schedule-value")).toEqual(["Every day at 8:00, on this device", "Not scheduled"]);
  act(() => document.querySelector<HTMLButtonElement>("[aria-label='Run Reply']")!.click());
  expect(onRun).toHaveBeenCalledWith(reply);
  act(() => document.querySelector<HTMLButtonElement>(".project-skill-open")!.click());
  expect(onOpen).toHaveBeenCalledWith("triage");
  act(() => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === "New skill")!.click());
  expect(onNew).toHaveBeenCalled();
});

it("shows a project in the sidebar without its skills, with a clock when one starts by itself", () => {
  const actions = { open: noop, openInNewTab: noop, markDone: noop, remove: noop };
  const list = (project: ProjectSummary) =>
    act(() =>
      root.render(createElement(ProjectWork, { workspace, projects: [project], pages, work: [], openProject: null, openWork: null, onSelect: noop, onNew: noop, onChat: noop, actions })),
    );
  list(mail());
  expect(text(".tree-title")).toEqual(["Mail"]);
  expect(document.querySelector(".tree-scheduled")).toBeNull();
  list(mail([daily]));
  expect(text(".tree-title")).toEqual(["Mail"]);
  expect(document.querySelector(".tree-scheduled")?.getAttribute("aria-label")).toMatch(/^“Triage” starts next: (Today|Tomorrow) at 8:00, on this device$/);
});

it("says in the empty Inbox which skills start by themselves next, each leading to its page", () => {
  const onOpenSkill = vi.fn();
  const scheduled = upcoming(allSchedules([mail([daily])], pages, Date.now()));
  act(() =>
    root.render(
      createElement(
        WorkspaceContext.Provider,
        { value: workspace.path },
        createElement(InboxOverview, { overview: { working: [], open: [], done: [], moreOpen: 0 }, scheduled, device: "laptop", onOpenTask: noop, onOpenSkill }),
      ),
    ),
  );
  expect(text("section[aria-label='Scheduled next'] .chat-list-title")).toEqual(["Triage"]);
  expect(text("section[aria-label='Scheduled next'] .chat-list-line")[0]).toMatch(/^Mail · (Today|Tomorrow) at 8:00, on Mac$/);
  act(() => document.querySelector<HTMLButtonElement>("section[aria-label='Scheduled next'] button")!.click());
  expect(onOpenSkill).toHaveBeenCalledWith("triage");
});
