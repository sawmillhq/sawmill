// Everything under "Show all" (AllWorkView.tsx), apart from how it looks:
// the workspace's tasks and its conversations of none, and what a search in
// them finds. A task's conversation is found as the task at its step, so
// nobody has to know which of the two they're looking for
// (tasks-design.md, "Ongoing lists the work").
import { type ActivityRow, doneAt, taskDone } from "./activity.ts";
import type { TaskStep, TaskSummary } from "./api.ts";

/** One line of the list: a conversation of no task, a task, or what a search found inside a task. */
export interface WorkEntry {
  key: string;
  /** When something last happened in it, in milliseconds. */
  at: number;
  task?: TaskSummary;
  /** The step of `task` it was found at. */
  step?: TaskStep;
  /** The conversation it is, or the one of `task` that was found. */
  chat?: ActivityRow;
  /** Where `task` stands, with a conversation on this device. */
  row?: ActivityRow;
}

const chatAt = (chat: ActivityRow) => chat.answered ?? chat.asked;

/** The words of `text`, to compare. */
const wordsOf = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean);

/**
 * All of the workspace's work, the newest first: its `tasks`, also those
 * without a conversation on this device, and of `rows` (activity.ts) the
 * conversations of none. With a `query`, those whose title has every word of
 * it, and what's inside a task: a conversation, or a step without one that
 * matches, when a word is in its own title and the rest there or in the task's.
 */
export function allWork(tasks: TaskSummary[], rows: ActivityRow[], query = ""): WorkEntry[] {
  const words = wordsOf(query);
  const has = (title: string) => words.every((w) => title.toLowerCase().includes(w));
  const some = (title: string) => words.some((w) => title.toLowerCase().includes(w));

  const loose = rows.filter((row) => !row.of && has(row.title)).map((chat): WorkEntry => ({ key: chat.id, at: chatAt(chat), chat }));
  const rowOf = new Map(rows.map((row) => [row.of?.task.id, row]));
  const inTasks = tasks.flatMap((task): WorkEntry[] => {
    const row = rowOf.get(task.id);
    const at = Math.max(task.made * 1000, taskDone(task) ? doneAt(task) * 1000 : 0, row ? chatAt(row) : 0);
    const whole: WorkEntry[] = has(task.title) ? [{ key: task.id, at, task, row }] : [];
    if (!words.length) return whole;
    // One with the task's own title is the task's line already.
    const inside = (title: string) => title !== task.title && some(title) && has(`${task.title} ${title}`);
    const chats = (row?.of?.chats ?? [])
      .filter((chat) => inside(chat.title))
      .map((chat): WorkEntry => ({ key: `${task.id}\n${chat.id}`, at: chatAt(chat), task, step: task.steps.find((s) => s.id === chat.step), chat }));
    const steps = task.steps
      .filter((step) => inside(step.title) && !chats.some((c) => c.step === step))
      .map((step): WorkEntry => ({ key: `${task.id}\n${step.id}`, at, task, step, row }));
    return [...whole, ...chats, ...steps];
  });
  return [...loose, ...inTasks].sort((a, b) => b.at - a.at);
}

/** What an entry is called: "Ep. 42 › Script" for what's inside a task of several steps. */
export function workTitle({ task, step, chat }: WorkEntry): string {
  if (!task) return chat?.title || "Untitled";
  const title = task.title || "Untitled";
  return step && task.steps.length > 1 ? `${title} › ${step.title || "Untitled"}` : title;
}
