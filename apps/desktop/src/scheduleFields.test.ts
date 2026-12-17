// @vitest-environment jsdom
// A schedule's times and prompt: set in "New schedule" and in the schedule
// menu on a skill's page, and saved with its days.
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AgentSummary, PageSummary, Schedule, WorkspaceInfo } from "./api.ts";
import { NewSchedule } from "./NewSchedule.tsx";
import { SkillSchedule } from "./SkillSchedule.tsx";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const WORKSPACE = "/workspaces/team";
const scheduled: Schedule = {
  skill: "triage",
  days: ["mon"],
  times: ["08:00"],
  device: "mac",
  deviceName: "Mac",
  prompt: "",
};
const agent = (schedules: Schedule[]): AgentSummary => ({ id: "mail", name: "Mail", description: "", icon: null, schedules, keep: "90d" });
const triage: PageSummary = {
  id: "triage",
  title: "Triage",
  parent: null,
  kind: "skill",
  agent: "mail",
  database: null,
  position: null,
  icon: null,
};

let root: Root;
let saved: Record<string, unknown>[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  saved = [];
  mockIPC((cmd, args) => {
    if (cmd === "agent_set_schedule") saved.push(args as Record<string, unknown>);
    return null;
  });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  clearMocks();
});

/** Type `text` into a field (the prompt unless named), as a person would. */
function type(text: string, label = "Prompt sent with each run") {
  const field = document.querySelector<HTMLTextAreaElement | HTMLInputElement>(`[aria-label='${label}']`)!;
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const set = Object.getOwnPropertyDescriptor(proto, "value")!.set!;
  act(() => {
    field.focus();
    set.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  return field;
}

const button = (text: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === text)!;

function newSchedule() {
  const noop = () => {};
  act(() =>
    root.render(
      createElement(NewSchedule, {
        workspace: { path: WORKSPACE, name: "Team", deviceId: "mac" } as WorkspaceInfo,
        agents: [agent([])],
        pages: [triage],
        onSaved: noop,
        onClose: noop,
      }),
    ),
  );
}

it("saves a new schedule with its prompt", async () => {
  newSchedule();
  const field = type("Only the mail from customers.");
  // Typing keeps the field focused.
  expect(document.activeElement).toBe(field);
  act(() => button("Save").click());
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ id: "mail", skill: "triage", prompt: "Only the mail from customers." });
});

it("shows each time as a field of its own, with no other box to fill", async () => {
  newSchedule();
  // One time to start with, which can't be removed: there's always a time.
  expect(document.querySelectorAll("input[type=time]")).toHaveLength(1);
  expect(document.querySelector("[aria-label^='Remove']")).toBeNull();
  act(() => button("Add a time").click());
  expect([...document.querySelectorAll<HTMLInputElement>("input[type=time]")].map((i) => i.value)).toEqual(["09:00", "10:00"]);
  type("07:30", "Time 2");
  // An emptied field isn't a time: with none left, there's nothing to save.
  act(() => document.querySelector<HTMLButtonElement>("[aria-label='Remove 9:00']")!.click());
  type("", "Time");
  expect(button("Save").disabled).toBe(true);
  expect(document.querySelector(".skill-schedule-note")?.textContent).toBe("Give it a time.");
  type("16:00", "Time");
  act(() => button("Add a time").click());
  act(() => button("Save").click());
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ times: ["16:00", "17:00"] });
});

it("saves the prompt on a skill's page once, when it's left", async () => {
  const noop = () => {};
  act(() =>
    root.render(
      createElement(SkillSchedule, {
        workspace: WORKSPACE,
        here: "mac",
        agent: agent([scheduled]),
        skill: "triage",
        onChanged: noop,
        onError: noop,
      }),
    ),
  );
  act(() => document.querySelector<HTMLButtonElement>(".skill-schedule-value")!.click());
  const field = type("Only the mail from customers.");
  expect(saved).toHaveLength(0);
  act(() => field.blur());
  // Leaving the menu after the field saves nothing more.
  act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ days: ["mon"], times: ["08:00"], prompt: "Only the mail from customers." });
});

it("saves a changed time on a skill's page when its field is left", async () => {
  const noop = () => {};
  act(() =>
    root.render(
      createElement(SkillSchedule, {
        workspace: WORKSPACE,
        here: "mac",
        agent: agent([scheduled]),
        skill: "triage",
        onChanged: noop,
        onError: noop,
      }),
    ),
  );
  act(() => document.querySelector<HTMLButtonElement>(".skill-schedule-value")!.click());
  const field = type("07:00", "Time");
  expect(saved).toHaveLength(0);
  act(() => field.blur());
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ days: ["mon"], times: ["07:00"] });
});
