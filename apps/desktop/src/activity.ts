// "Activity" and its new chat in Work's sidebar, apart from how they look
// (Activity.tsx): every space's tasks and the conversations of none in one
// list, those that wait for the person first, then those at work, then
// those that finished since they were last looked at, then the rest; which
// of them the sidebar lists; and who was talked to last (product-design.md,
// "The sidebar"; tasks-design.md, "Activity lists the work"). A task that is
// done leaves Activity for the list of done tasks.
import type { AgentSummary, ChatSummary, InboxItem, TaskStep, TaskSummary } from "./api.ts";
import { ASSISTANT, type Answering, NEW_AGENT, chatsWithAnswers } from "./chat.ts";

/**
 * A conversation in Activity, in its space, or a task, which is the row of
 * its newest conversation with `of` saying what else it holds.
 */
export interface ActivityRow extends ChatSummary {
  space: string;
  /**
   * "waiting": an answer waits for the person's yes, or a task waits for
   * them (`of.needs`); "working": it's being written; "stuck": a task's last
   * conversation failed or was stopped, with its step left open;
   * "finished": its answer ended, or its task was done, since the person
   * last saw it.
   */
  state: "waiting" | "working" | "stuck" | "finished" | "done";
  /** The task it is the row of. */
  of?: TaskRow;
}

/** What a task's row in Activity holds besides its newest conversation. */
export interface TaskRow {
  task: TaskSummary;
  /** Its conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** The step its newest conversation is on. */
  step: TaskStep | null;
  /** What it waits for the person for: its open Inbox items, or to be told whether it's done. */
  needs: "items" | "check" | null;
  /** How many of its Inbox items are open. */
  items: number;
}

/**
 * When each conversation's answer was last seen, on this device: by
 * `chatKey`, the `answered` of its answer then. `since`: when this began
 * to be kept; what ended before it counts as seen.
 */
export interface Seen {
  since: number;
  at: Record<string, number>;
}

/** A conversation among every space's, in a word. */
export const chatKey = (row: { space: string; id: string }) => `${row.space}\n${row.id}`;

/** Whether the person has seen how `row`'s last answer ended. */
const seenEnd = (row: ActivityRow, seen: Seen) => !row.answered || row.answered <= Math.max(seen.since, seen.at[chatKey(row)] ?? 0);

/** What the window knows of each open space's work, by folder. */
export interface Work {
  /** Its tasks. */
  tasks?: Record<string, TaskSummary[]>;
  /** Its open Inbox items. */
  items?: Record<string, InboxItem[]>;
}

/**
 * Every open space's conversations (`chats`, by folder, the newest first)
 * with the answers being written added, in one list, those of a task as
 * one row for it: those that wait for the person, then those at work, then
 * those that finished since they were last `seen`, then the rest; the
 * newest first within each. A task without a conversation on this device
 * isn't listed, nor one that's done and seen (`doneTasks` lists those).
 */
export function activity(
  chats: Record<string, ChatSummary[]>,
  writing: Answering[],
  spaces: string[],
  seen: Seen = { since: Infinity, at: {} },
  work: Work = {},
): ActivityRow[] {
  const rank = { waiting: 0, stuck: 0, working: 1, finished: 2, done: 3 } as const;
  return spaces
    .flatMap((space) => {
      const rows = chatsWithAnswers(chats[space] ?? [], writing, space).map(({ answering, asking, ...chat }): ActivityRow => {
        const row: ActivityRow = { ...chat, space, state: asking ? "waiting" : answering ? "working" : "done" };
        return row.state === "done" && !seenEnd(row, seen) ? { ...row, state: "finished" } : row;
      });
      return byTask(rows, work.tasks?.[space] ?? [], work.items?.[space] ?? [], seen);
    })
    .sort((a, b) => rank[a.state] - rank[b.state] || b.asked - a.asked);
}

/** `rows` (the newest first) with those of each of `tasks` as one row for it, in the place of its newest. */
function byTask(rows: ActivityRow[], tasks: TaskSummary[], items: InboxItem[], seen: Seen): ActivityRow[] {
  const out: ActivityRow[] = [];
  const done = new Set<string>();
  for (const row of rows) {
    const task = row.task ? tasks.find((t) => t.id === row.task) : undefined;
    if (!task) {
      out.push(row);
      continue;
    }
    if (done.has(task.id)) continue;
    done.add(task.id);
    // Under it, they say whether they work or wait; that one finished is the task's to say.
    const chats = rows.filter((r) => r.task === task.id).map((r): ActivityRow => (r.state === "finished" ? { ...r, state: "done" } : r));
    const line = taskRow(task, chats, items.filter((i) => i.task === task.id).length, seen);
    // Done and seen: it's in the list of done tasks.
    if (line.state !== "done") out.push(line);
  }
  return out;
}

/**
 * The conversations on this device of task `task` in `space`, the newest
 * first: as Activity has them while it lists the task, otherwise from the
 * space's `chats` (a done task's have ended).
 */
export function taskChats(task: string, space: string, chats: ChatSummary[], rows: ActivityRow[]): ActivityRow[] {
  const row = rows.find((r) => r.space === space && r.of?.task.id === task);
  return row?.of?.chats ?? chats.filter((c) => c.task === task).map((c): ActivityRow => ({ ...c, space, state: "done" }));
}

/**
 * The conversation a task of one step opens as, which shows the task at its
 * top: its newest on this device. None for a task of several steps, or one
 * without a conversation here: those open as the task.
 */
export function oneStepChat(tasks: TaskSummary[] = [], chats: ChatSummary[] = [], id: string): ChatSummary | undefined {
  return tasks.find((t) => t.id === id)?.steps.length === 1 ? chats.find((c) => c.task === id) : undefined;
}

/** Every step is done or skipped, or someone marked the whole task done. */
export const taskDone = (task: TaskSummary) =>
  task.done !== null || (task.steps.length > 0 && task.steps.every((s) => s.done !== null || s.skipped !== null));

/** When a done task was done: when it was marked done, or its last step's. */
export const doneAt = (task: TaskSummary) => task.done ?? Math.max(task.made, ...task.steps.map((s) => s.done ?? s.skipped ?? 0));

/** A task that is done, in its space. */
export interface DoneTask {
  space: string;
  task: TaskSummary;
}

/**
 * Every open space's done tasks that Activity doesn't list (`rows`): those
 * just finished and not seen yet stay there until they are. The last done
 * first.
 */
export function doneTasks(tasks: Record<string, TaskSummary[]>, spaces: string[], rows: ActivityRow[]): DoneTask[] {
  const listed = new Set(rows.filter((r) => r.of).map((r) => chatKey({ space: r.space, id: r.of!.task.id })));
  return spaces
    .flatMap((space) => (tasks[space] ?? []).filter((task) => taskDone(task) && !listed.has(chatKey({ space, id: task.id }))).map((task) => ({ space, task })))
    .sort((a, b) => doneAt(b.task) - doneAt(a.task));
}

/** A task's row, from its conversations (the newest first) and how many of its Inbox items are open. */
export function taskRow(task: TaskSummary, chats: ActivityRow[], items: number, seen: Seen): ActivityRow {
  const newest = chats[0];
  // Done since the person last saw it: its newest conversation's end, unseen.
  // Marked done by the person, it's seen as it is.
  const unseen = task.done === null && !seenEnd(newest, seen);
  const allDone = taskDone(task);
  const asks = chats.some((c) => c.state === "waiting");
  const needs = items > 0 || asks ? "items" : null;
  const working = chats.some((c) => c.state === "working");
  const state: ActivityRow["state"] =
    asks || items > 0
      ? "waiting"
      : working
        ? "working"
        : allDone
          ? unseen ? "finished" : "done"
          : newest.failed
            ? "stuck"
            : "waiting";
  const step = task.steps.find((s) => s.id === newest.step) ?? null;
  return {
    ...newest,
    // One conversation looks as it does on its own; more are the task's.
    title: chats.length > 1 ? task.title || newest.title : newest.title,
    state,
    of: { task, chats, step, needs: needs ?? (state === "waiting" ? "check" : null), items },
  };
}

/**
 * What `seen` becomes once `row` is looked at: its answer seen as it
 * ended. The same object when nothing changes. Keeps the last `kept`.
 */
export function seeing(seen: Seen, row: ActivityRow, kept = 200): Seen {
  if (seenEnd(row, seen)) return seen;
  const at = Object.entries({ ...seen.at, [chatKey(row)]: row.answered! })
    .sort((a, b) => b[1] - a[1])
    .slice(0, kept);
  return { ...seen, at: Object.fromEntries(at) };
}

/** As many finished conversations as the sidebar lists; the rest are in the Activity view. */
export const FINISHED_LISTED = 8;

/**
 * The rows the sidebar lists, of `rows` in Activity's order: every one that
 * waits, is at work or finished unseen, and the last `finished` of the
 * rest. `more`: how many only the Activity view shows.
 */
export function listed(rows: ActivityRow[], finished = FINISHED_LISTED): { rows: ActivityRow[]; more: number } {
  const active = rows.filter((row) => row.state !== "done");
  const done = rows.filter((row) => row.state === "done");
  return { rows: [...active, ...done.slice(0, finished)], more: Math.max(0, done.length - finished) };
}

/** Who a new chat is with, in which space: an agent, or Sawyer (null). */
export interface Who {
  space: string;
  agent: string | null;
}

/** The agent `who` is, if it's still there. */
export function agentOf(agents: Record<string, AgentSummary[]>, who: Who): AgentSummary | undefined {
  return who.agent ? agents[who.space]?.find((a) => a.id === who.agent) : undefined;
}

/** "Sawyer", an agent's name, or "New agent" for a chat still making one. */
export function whoName(agents: Record<string, AgentSummary[]>, who: Who): string {
  if (!who.agent) return ASSISTANT;
  if (who.agent === NEW_AGENT) return "New agent";
  return agentOf(agents, who)?.name ?? "An agent";
}

/**
 * Who was talked to last, of those still there (`exists`): the person of
 * the newest conversation. Null when there's none: then Sawyer.
 */
export function talkedToLast(rows: ActivityRow[], exists: (who: Who) => boolean): Who | null {
  const last = [...rows]
    .sort((a, b) => b.asked - a.asked)
    .find((row) => row.agent !== NEW_AGENT && exists(row));
  return last ? { space: last.space, agent: last.agent } : null;
}

/** Which conversations' answers were seen, kept in the window's local storage: chats live on this device too. */
export const seenChats = (() => {
  const KEY = "sawmill.chatsSeen";
  const listeners = new Set<() => void>();
  let seen: Seen | undefined;
  const get = (): Seen => {
    if (seen) return seen;
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Seen | null;
      if (saved && typeof saved.since === "number" && saved.at && typeof saved.at === "object") seen = saved;
    } catch {
      // Read as new.
    }
    if (!seen) {
      // Kept from now: what ended before counts as seen.
      seen = { since: Date.now(), at: {} };
      save(seen);
    }
    return seen;
  };
  const save = (value: Seen) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(value));
    } catch {
      // Not kept: it shows as unseen again after a restart, nothing worse.
    }
  };
  return {
    get,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** `row` is in view: its answer is seen. */
    see: (row: ActivityRow | null | undefined) => {
      if (!row) return;
      const next = seeing(get(), row);
      if (next === seen) return;
      seen = next;
      save(next);
      listeners.forEach((listener) => listener());
    },
  };
})();
