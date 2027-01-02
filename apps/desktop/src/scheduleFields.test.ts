// @vitest-environment jsdom
// A schedule's days, times and prompt: set in the schedule menu, on a
// skill's page and with the skill on its project's page, and saved as they
// change.
import { mockIPC, clearMocks } from "@tauri-apps/api/mocks";
import { act, createElement } from "react";
import { type Root, createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProjectSummary, Schedule } from "./api.ts";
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
const project = (schedules: Schedule[]): ProjectSummary => ({ id: "mail", name: "Mail", description: "", icon: null, schedules });
let root: Root;
let saved: Record<string, unknown>[];
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  saved = [];
  mockIPC((cmd, args) => {
    if (cmd === "project_set_schedule") saved.push(args as Record<string, unknown>);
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

/** The schedule menu of the skill, open. */
function openMenu(schedules: Schedule[]) {
  const noop = () => {};
  act(() =>
    root.render(
      createElement(SkillSchedule, { workspace: WORKSPACE, here: "mac", project: project(schedules), skill: "triage", onChanged: noop, onError: noop }),
    ),
  );
  act(() => document.querySelector<HTMLButtonElement>(".skill-schedule-value")!.click());
}

const times = () => [...document.querySelectorAll<HTMLInputElement>("input[type=time]")].map((i) => i.value);
const notes = () => [...document.querySelectorAll(".skill-schedule-note")].map((n) => n.textContent);

it("gives a skill without a schedule one once it has a day, and then its prompt", async () => {
  openMenu([]);
  expect(document.querySelector(".skill-schedule-value")?.textContent).toBe("Not scheduled");
  expect(notes()).toContain("Pick at least one day.");
  act(() => document.querySelector<HTMLButtonElement>("[aria-label='Monday']")!.click());
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ id: "mail", skill: "triage", days: ["mon"], times: ["09:00"] });
  const field = type("Only the mail from customers.");
  // Typing keeps the field focused.
  expect(document.activeElement).toBe(field);
  act(() => field.blur());
  await vi.waitFor(() => expect(saved).toHaveLength(2));
  expect(saved[1]).toMatchObject({ days: ["mon"], prompt: "Only the mail from customers." });
});

it("shows each time as a field of its own, with no other box to fill", async () => {
  openMenu([scheduled]);
  // One time to start with, which can't be removed: there's always a time.
  expect(times()).toEqual(["08:00"]);
  expect(document.querySelector("[aria-label^='Remove ']")).toBeNull();
  act(() => button("Add a time").click());
  expect(times()).toEqual(["08:00", "09:00"]);
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ times: ["08:00", "09:00"] });
  act(() => document.querySelector<HTMLButtonElement>("[aria-label='Remove 8:00']")!.click());
  await vi.waitFor(() => expect(saved).toHaveLength(2));
  expect(saved[1]).toMatchObject({ times: ["09:00"] });
  // An emptied field isn't a time: with none left, there's nothing to save.
  const field = type("", "Time");
  act(() => field.blur());
  expect(notes()).toContain("Give it a time.");
  expect(saved).toHaveLength(2);
});

it("saves the prompt on a skill's page once, when it's left", async () => {
  openMenu([scheduled]);
  const field = type("Only the mail from customers.");
  expect(saved).toHaveLength(0);
  act(() => field.blur());
  // Leaving the menu after the field saves nothing more.
  act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ days: ["mon"], times: ["08:00"], prompt: "Only the mail from customers." });
});

it("saves a changed time on a skill's page when its field is left", async () => {
  openMenu([scheduled]);
  const field = type("07:00", "Time");
  expect(saved).toHaveLength(0);
  act(() => field.blur());
  await vi.waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toMatchObject({ days: ["mon"], times: ["07:00"] });
});
