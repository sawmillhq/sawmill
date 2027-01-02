// A task's steps apart from how they look (TaskTop.tsx, TaskDots.tsx, TaskView.tsx):
// where each stands, what can be done with it, and what "Start" asks its
// agent (tasks-design.md, "The task").
import { type ActivityRow, stepOpen } from "./activity.ts";
import type { PageSummary, TaskStep, TaskSummary } from "./api.ts";
import { runQuestion } from "./schedules.ts";

/** Where a step stands: as a conversation that moves does, or "open" (nothing moves), "done" or "skipped". */
export type StepState = Exclude<ActivityRow["state"], "finished" | "idle"> | "open" | "done" | "skipped";

/** Where `step` stands, from whether it's done and its conversations on this device (`chats`, the newest first). */
export function stepState(step: TaskStep, chats: ActivityRow[]): { state: StepState; text: string } {
  if (step.done !== null) return { state: "done", text: step.result ? `Done: ${step.result}` : "Done" };
  if (step.skipped !== null) return { state: "skipped", text: "Skipped" };
  if (chats.some((c) => c.state === "waiting")) return { state: "waiting", text: "Waits for you" };
  if (chats.some((c) => c.state === "working")) return { state: "working", text: "Working" };
  if (chats[0]?.failed) return { state: "stuck", text: "Stuck" };
  return { state: "open", text: chats.length ? "Not done yet" : "" };
}

/** A task's conversations by the step they're on. */
export function chatsByStep(chats: ActivityRow[]): Map<string, ActivityRow[]> {
  const by = new Map<string, ActivityRow[]>();
  for (const chat of chats) if (chat.step) by.set(chat.step, [...(by.get(chat.step) ?? []), chat]);
  return by;
}

/**
 * What can be done with step `index` of `task`, which stands at `state`
 * and has `chats` conversations on this device.
 * - `start`: an agent's that hasn't started: its skill, or the step itself, in a new conversation;
 * - `done`: said to be done by the person (one step: "Mark as done" on the task says so);
 * - `skip`, `reopen`: left out, or open again once it's done or skipped;
 * - `remove`: only one nothing was done for, and never the last.
 */
export function stepActions(task: TaskSummary, index: number, state: StepState, chats: number) {
  const step = task.steps[index];
  const open = stepOpen(step);
  const idle = open && state !== "working";
  return {
    start: state === "open" && chats === 0 && step.agent !== null,
    done: idle && task.steps.length > 1,
    skip: idle && task.steps.length > 1,
    reopen: !open,
    up: index > 0,
    down: index < task.steps.length - 1,
    remove: open && chats === 0 && task.steps.length > 1,
  };
}

/** What "Start" on `step` asks its agent, as the chat shows it: its skill (one of `pages`) if it's one, else the step. */
export function startQuestion(step: TaskStep, pages: PageSummary[]): string {
  const skill = step.skill ? pages.find((p) => p.id === step.skill && p.kind === "skill") : undefined;
  return skill ? runQuestion(skill.title) : `Do the step “${step.title || "Untitled"}” of this task now.`;
}
