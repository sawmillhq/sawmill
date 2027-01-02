// All of the workspace's work, apart from how it looks: its tasks and its
// conversations of none, each saying whether it's done, and what a search
// in them finds. Work's sidebar lists what isn't done under its project
// (projectWork.ts), and "Done" the rest (DoneView.tsx). A task's conversation
// is found too, under its task's name, so nobody has to know which of the
// two they're looking for (tasks-design.md, "Work is listed by project").
import { type ActivityRow, doneAt, taskDone } from "./activity.ts";
import type { TaskSummary } from "./api.ts";

/** One line of the list: a conversation of no task, a task, or what a search found inside a task. */
export interface WorkEntry {
  key: string;
  /** When something last happened in it, in milliseconds: for what's done, when it was. */
  at: number;
  /** It's done, or what was found is inside a task that is: it's under "Done". */
  done: boolean;
  task?: TaskSummary;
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
 * it, and a task's conversation, when a word is in its own title and the
 * rest there or in the task's.
 */
export function allWork(tasks: TaskSummary[], rows: ActivityRow[], query = ""): WorkEntry[] {
  const words = wordsOf(query);
  const has = (title: string) => words.every((w) => title.toLowerCase().includes(w));
  const some = (title: string) => words.some((w) => title.toLowerCase().includes(w));

  const loose = rows
    .filter((row) => !row.of && has(row.title))
    .map((chat): WorkEntry => ({ key: chat.id, at: Math.max(chatAt(chat), chat.done ?? 0), done: chat.done != null, chat }));
  const rowOf = new Map(rows.map((row) => [row.of?.task.id, row]));
  const inTasks = tasks.flatMap((task): WorkEntry[] => {
    const row = rowOf.get(task.id);
    const at = Math.max(task.made * 1000, taskDone(task) ? doneAt(task) * 1000 : 0, row ? chatAt(row) : 0);
    // Its row knows whether something of it still is at work or waits.
    const done = row ? row.done != null : taskDone(task);
    const whole: WorkEntry[] = has(task.title) ? [{ key: task.id, at, done, task, row }] : [];
    if (!words.length) return whole;
    // One with the task's own title is the task's line already.
    const inside = (title: string) => title !== task.title && some(title) && has(`${task.title} ${title}`);
    const chats = (row?.of?.chats ?? [])
      .filter((chat) => inside(chat.title))
      .map((chat): WorkEntry => ({ key: `${task.id}\n${chat.id}`, at: chatAt(chat), done, task, chat }));
    return [...whole, ...chats];
  });
  return [...loose, ...inTasks].sort((a, b) => b.at - a.at);
}

/** What an entry is called: "Ep. 42 › Script" for a conversation found inside a task. */
export function workTitle({ task, chat }: WorkEntry): string {
  if (!task) return chat?.title || "Untitled";
  const title = task.title || "Untitled";
  return chat ? `${title} › ${chat.title || "Untitled"}` : title;
}
