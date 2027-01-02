// The Inbox by task, apart from how it looks (InboxView.tsx): items of one
// task together under it, and the empty Inbox's overview of the tasks
// (tasks-design.md, "In the Inbox").
import { type ActivityRow, doneAt, taskDone, ticked } from "./activity.ts";
import type { InboxItem, TaskSummary } from "./api.ts";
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

/** A task in the empty Inbox's overview, with a line on where it stands. */
export interface TaskLine {
  task: TaskSummary;
  line: string;
}

/** The empty Inbox's overview: tasks at work, those that are open without anything at work, and those done today. */
export interface Overview {
  working: TaskLine[];
  open: TaskLine[];
  done: TaskLine[];
  /** How many more are open than `open` lists. */
  moreOpen: number;
}

/** As many open tasks as the overview lists, the newest. */
const OPEN_LISTED = 8;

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
  listed = OPEN_LISTED,
): Overview {
  const today = new Date(now);
  const rowOf = (task: TaskSummary) => rows.find((row) => row.of?.task.id === task.id);
  const working: TaskLine[] = [];
  const open: TaskLine[] = [];
  const done: TaskLine[] = [];
  const all = [...tasks].sort((a, b) => b.made - a.made);
  for (const task of all) {
    const row = rowOf(task);
    if (row?.state === "working") working.push({ task, line: ticked(task) ?? "Working" });
    else if (!taskDone(task)) open.push({ task, line: [row?.state === "stuck" ? "Stopped" : null, ticked(task)].filter(Boolean).join(" · ") || "Open" });
    else if (sameDay(new Date(doneAt(task) * 1000), today)) done.push({ task, line: "Done" });
  }
  return { working, open: open.slice(0, listed), done, moreOpen: Math.max(0, open.length - listed) };
}
