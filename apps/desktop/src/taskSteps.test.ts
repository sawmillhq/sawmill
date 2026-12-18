import { expect, test } from "vitest";
import type { ActivityRow } from "./activity.ts";
import type { PageSummary, TaskStep, TaskSummary } from "./api.ts";
import { chatsByStep, startQuestion, stepActions, stepState } from "./taskSteps.ts";

const step = (id: string, agent: string | null, more: Partial<TaskStep> = {}): TaskStep => ({
  id,
  title: `Step ${id}`,
  agent,
  skill: null,
  done: null,
  result: null,
  pages: [],
  skipped: null,
  ...more,
});
const task = (...steps: TaskStep[]): TaskSummary => ({ id: "t", title: "Ep. 42", made: 1, done: null, steps });
const chat = (id: string, on: string, state: ActivityRow["state"] = "done", failed = false): ActivityRow => ({
  id,
  title: `Chat ${id}`,
  asked: 1,
  agent: "cutter",
  task: "t",
  step: on,
  state,
  failed,
});

test("where a step stands follows from whether it's done and its conversations", () => {
  const edit = step("edit", "cutter");
  expect(stepState(edit, [])).toEqual({ state: "open", text: "" });
  expect(stepState(edit, [chat("1", "edit")])).toEqual({ state: "open", text: "Not done yet" });
  expect(stepState(edit, [chat("2", "edit", "working"), chat("1", "edit")]).state).toBe("working");
  expect(stepState(edit, [chat("2", "edit", "working"), chat("1", "edit", "waiting")]).state).toBe("waiting");
  expect(stepState(edit, [chat("1", "edit", "done", true)]).state).toBe("stuck");
  expect(stepState(step("edit", "cutter", { done: 5, result: "Rough cut ready" }), [])).toEqual({ state: "done", text: "Done: Rough cut ready" });
  expect(stepState(step("edit", "cutter", { skipped: 5 }), [chat("1", "edit", "done", true)]).state).toBe("skipped");
  expect([...chatsByStep([chat("1", "edit"), chat("2", "record"), chat("3", "edit")]).get("edit")!.map((c) => c.id)]).toEqual(["1", "3"]);
});

test("an agent's step that hasn't started has Start; a person's, or one with a conversation, is said to be done", () => {
  const steps = task(step("record", null), step("edit", "cutter"), step("upload", "cutter"));
  const can = (index: number, state: Parameters<typeof stepActions>[2] = "open", chats = 0) => stepActions(steps, index, state, chats);
  expect(can(0)).toMatchObject({ start: false, done: true, skip: true, reopen: false, up: false, down: true, remove: true });
  expect(can(1)).toMatchObject({ start: true, done: true, up: true, down: true });
  // Once it has a conversation it isn't started again, or removed.
  expect(can(1, "open", 1)).toMatchObject({ start: false, done: true, remove: false });
  // At work: nothing is said of it meanwhile.
  expect(can(1, "working", 1)).toMatchObject({ start: false, done: false, skip: false });
  expect(can(2)).toMatchObject({ up: true, down: false });
});

test("a step that's done or skipped can only be opened again, and the last step stays", () => {
  const steps = task(step("record", null, { done: 5 }), step("edit", "cutter", { skipped: 6 }));
  expect(stepActions(steps, 0, "done", 0)).toMatchObject({ start: false, done: false, skip: false, reopen: true, remove: false });
  expect(stepActions(steps, 1, "skipped", 0)).toMatchObject({ start: false, done: false, skip: false, reopen: true, remove: false });
  // One step: "Mark as done" on the task says it's done, and it can't be skipped or removed.
  expect(stepActions(task(step("triage", "mail")), 0, "open", 0)).toMatchObject({ start: true, done: false, skip: false, remove: false });
});

test("Start asks the agent for its skill, or for the step when it's none of its skills", () => {
  const pages = [{ id: "cut", title: "Rough cut", kind: "skill", agent: "cutter" }] as PageSummary[];
  expect(startQuestion(step("edit", "cutter", { skill: "cut" }), pages)).toBe("Do your skill “Rough cut” now.");
  expect(startQuestion(step("edit", "cutter", { skill: "gone" }), pages)).toBe("Do the step “Step edit” of this task now.");
  expect(startQuestion(step("edit", "cutter"), pages)).toBe("Do the step “Step edit” of this task now.");
});
