// The Inbox by task, apart from how it looks (InboxView.tsx): items of one
// task together under it, and the empty Inbox's overview of the tasks
// (tasks-design.md, "In the Inbox").
import type { ActivityRow } from "./activity.ts";
import type { InboxItem, TaskStep, TaskSummary } from "./api.ts";
import { devicePref } from "./devicePref.ts";

/** Whether the Inbox shows items of one task together, under it, on this device: it does unless the person chose one list, from the Inbox's header. */
export const inboxByTask = devicePref<"on" | "off">(
  "sawmill.inboxByTask",
  (saved) => (saved === "off" ? "off" : "on"),
  () => {},
);

/** Items the Inbox lists together: those of one task, or an item of none alone. */
export interface ItemGroup {
  /** Null for an item of no task, or of one that's gone. */
  task: TaskSummary | null;
  items: InboxItem[];
}

/** The task `item` came from, if it's still there. */
export function taskOf(item: InboxItem, tasks: TaskSummary[]): TaskSummary | null {
  return (item.task && tasks.find((task) => task.id === item.task)) || null;
}

/**
 * `items` (in the order they're listed) with those of one task together,
 * where its first one is; an item of no task stands alone where it is.
 */
export function byTask(items: InboxItem[], tasks: TaskSummary[]): ItemGroup[] {
  const groups: ItemGroup[] = [];
  const found = new Map<string, ItemGroup>();
  for (const item of items) {
    const task = taskOf(item, tasks);
    const group = task ? found.get(task.id) : undefined;
    if (group) group.items.push(item);
    else {
      const made: ItemGroup = { task, items: [item] };
      groups.push(made);
      if (task) found.set(task.id, made);
    }
  }
  return groups;
}

/** How far a task is, for its line: "2 of 5 steps"; nothing for one with a single step. */
export function stepsDone(task: TaskSummary): string | null {
  if (task.steps.length < 2) return null;
  return `${task.steps.filter((step) => step.done !== null).length} of ${task.steps.length} steps`;
}

/** A task in the empty Inbox's overview, with a line on where it stands. */
export interface TaskLine {
  task: TaskSummary;
  line: string;
}

/** The empty Inbox's overview: tasks at work, those ready for their next step, and those done today. */
export interface Overview {
  working: TaskLine[];
  next: TaskLine[];
  done: TaskLine[];
  /** How many more are ready for their next step than `next` lists. */
  moreNext: number;
}

/** As many tasks ready for their next step as the overview lists, the newest. */
export const NEXT_LISTED = 8;

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/**
 * The overview of the workspace's `tasks`, from their
 * `rows` (activity.ts), which say which are at work and which stopped; the newest first.
 * A task done before today isn't in it.
 */
export function overview(
  tasks: TaskSummary[],
  rows: ActivityRow[],
  now = Date.now(),
  listed = NEXT_LISTED,
): Overview {
  const today = new Date(now);
  const rowOf = (task: TaskSummary) => rows.find((row) => row.of?.task.id === task.id);
  const working: TaskLine[] = [];
  const next: TaskLine[] = [];
  const done: TaskLine[] = [];
  const all = [...tasks].sort((a, b) => b.made - a.made);
  for (const task of all) {
    const row = rowOf(task);
    const open = task.steps.find((step) => step.done === null);
    if (row?.state === "working") working.push({ task, line: atWork(row.of?.step ?? open ?? null) });
    else if (open) next.push({ task, line: row?.state === "stuck" ? `Stopped at ${open.title}` : `Next: ${open.title}` });
    else if (task.steps.length) {
      const last = Math.max(...task.steps.map((step) => step.done ?? 0));
      if (sameDay(new Date(last * 1000), today)) {
        const result = [...task.steps].reverse().find((step) => step.result)?.result;
        done.push({ task, line: result ?? "Done" });
      }
    }
  }
  return { working, next: next.slice(0, listed), done, moreNext: Math.max(0, next.length - listed) };
}

const atWork = (step: TaskStep | null) => (step ? `Working on ${step.title}` : "Working");
