// The workspace's work, apart from how it looks: its tasks and the
// conversations of none, a row each ("Ongoing" in Work's sidebar,
// Activity.tsx), those that wait for the person first, then those at work,
// then those that finished since they were last looked at, then the rest;
// which rows the sidebar lists; the step a task opens on; and who was
// talked to last (product-design.md, "The sidebar"; tasks-design.md,
// "Ongoing lists the work"). A task that is done stays, among what's done,
// until newer work pushes it out of the sidebar's list; "All work"
// (allWork.ts) has everything.
import type { AgentSummary, ChatSummary, InboxItem, TaskStep, TaskSummary } from "./api.ts";
import { ASSISTANT, type Answering, NEW_AGENT, chatsWithAnswers } from "./chat.ts";

/**
 * A conversation, or a task, which is the row of its newest
 * conversation with `of` saying what else it holds.
 */
export interface ActivityRow extends ChatSummary {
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

/** What a task's row holds besides its newest conversation. */
export interface TaskRow {
  task: TaskSummary;
  /** Its conversations on this device, the newest first. */
  chats: ActivityRow[];
  /** The step its newest conversation is on. */
  step: TaskStep | null;
  /** The first of its steps that's open, in their order. */
  next: TaskStep | null;
  /**
   * What it waits for the person for: its open Inbox items ("items"), to be
   * told whether the step its newest conversation left open is done
   * ("check"), or, with that step done, the next one: theirs to do ("turn")
   * or an agent's to start ("start").
   */
  needs: "items" | "check" | "turn" | "start" | null;
  /** How many of its Inbox items are open. */
  items: number;
}

/**
 * When each conversation's answer was last seen, on this device: by
 * `seenKey`, the `answered` of its answer then. `since`: when this began
 * to be kept; what ended before it counts as seen.
 */
export interface Seen {
  since: number;
  at: Record<string, number>;
}

/** A conversation among every workspace's on this device, in a word: `Seen` is kept for them all. */
const seenKey = (workspace: string, chat: string) => `${workspace}\n${chat}`;

/** Whether the person has seen how `row`'s last answer ended; `workspace`: the workspace it's in. */
const seenEnd = (row: ActivityRow, seen: Seen, workspace: string) =>
  !row.answered || row.answered <= Math.max(seen.since, seen.at[seenKey(workspace, row.id)] ?? 0);

/** What the window knows of the workspace's work. */
export interface Work {
  /** Its tasks. */
  tasks?: TaskSummary[];
  /** Its open Inbox items. */
  items?: InboxItem[];
}

/**
 * The conversations of `workspace` (`chats`, the newest first)
 * with the answers being written added, in one list, those of a task as
 * one row for it: those that wait for the person, then those at work, then
 * those that finished since they were last `seen`, then the rest; the
 * newest first within each. A task without a conversation on this device
 * isn't listed (`allWork` has those too).
 */
export function activity(
  chats: ChatSummary[],
  writing: Answering[],
  workspace: string,
  seen: Seen = { since: Infinity, at: {} },
  work: Work = {},
): ActivityRow[] {
  const rank = { waiting: 0, stuck: 0, working: 1, finished: 2, done: 3 } as const;
  const rows = chatsWithAnswers(chats, writing, workspace).map(({ answering, asking, ...chat }): ActivityRow => {
    const row: ActivityRow = { ...chat, state: asking ? "waiting" : answering ? "working" : "done" };
    return row.state === "done" && !seenEnd(row, seen, workspace) ? { ...row, state: "finished" } : row;
  });
  return byTask(rows, work.tasks ?? [], work.items ?? [], seen, workspace).sort(
    (a, b) => rank[a.state] - rank[b.state] || b.asked - a.asked,
  );
}

/** `rows` (the newest first) with those of each of `tasks` as one row for it, in the place of its newest. */
function byTask(rows: ActivityRow[], tasks: TaskSummary[], items: InboxItem[], seen: Seen, workspace: string): ActivityRow[] {
  const byId = new Map<string, TaskSummary>();
  for (const task of tasks) if (!byId.has(task.id)) byId.set(task.id, task);
  // Each task's rows, in their order; under it, they say whether they work or
  // wait; that one finished is the task's to say.
  const chatsOf = new Map<string, ActivityRow[]>();
  for (const row of rows) {
    if (!row.task || !byId.has(row.task)) continue;
    const chats = chatsOf.get(row.task) ?? [];
    chats.push(row.state === "finished" ? { ...row, state: "done" } : row);
    chatsOf.set(row.task, chats);
  }
  const itemsOf = new Map<string, number>();
  for (const item of items) if (item.task) itemsOf.set(item.task, (itemsOf.get(item.task) ?? 0) + 1);
  const out: ActivityRow[] = [];
  const done = new Set<string>();
  for (const row of rows) {
    const task = row.task ? byId.get(row.task) : undefined;
    if (!task) {
      out.push(row);
      continue;
    }
    if (done.has(task.id)) continue;
    done.add(task.id);
    out.push(taskRow(task, chatsOf.get(task.id)!, itemsOf.get(task.id) ?? 0, seen, workspace));
  }
  return out;
}

/**
 * The conversations on this device of task `task`, the newest first: as
 * its row has them while there is one, otherwise from the
 * workspace's `chats` (a done task's have ended).
 */
export function taskChats(task: string, chats: ChatSummary[], rows: ActivityRow[]): ActivityRow[] {
  const row = rows.find((r) => r.of?.task.id === task);
  return row?.of?.chats ?? chats.filter((c) => c.task === task).map((c): ActivityRow => ({ ...c, state: "done" }));
}

/** Neither done nor skipped. */
export const stepOpen = (step: TaskStep) => step.done === null && step.skipped === null;

/** Every step is done or skipped, or someone marked the whole task done. */
export const taskDone = (task: TaskSummary) => task.done !== null || (task.steps.length > 0 && !task.steps.some(stepOpen));

/** Those of `chats` (a task's) on its step `step`: all of them for a task of one step. */
export const stepChats = (task: TaskSummary, step: string, chats: ActivityRow[]) =>
  task.steps.length === 1 ? chats : chats.filter((c) => c.step === step);

/** The conversation a step opens on, of those on it (the newest first): one that waits for the person, one at work, or the newest. */
export const stepChat = (chats: ActivityRow[]): ActivityRow | undefined =>
  chats.find((c) => c.state === "waiting") ?? chats.find((c) => c.state === "working") ?? chats[0];

/**
 * The step `task` opens on, from its conversations (the newest first) and
 * its open Inbox items: one that waits for the person, then one at work,
 * then the open step its newest conversation is on, then the first open
 * one. Nothing open: the step its newest conversation is on, or the last.
 */
export function currentStep(task: TaskSummary, chats: ActivityRow[], items: InboxItem[]): TaskStep | undefined {
  const find = (id: string | null | undefined) => task.steps.find((s) => s.id === id);
  const newest = find(chats[0]?.step);
  if (taskDone(task)) return newest ?? task.steps.at(-1);
  return (
    find(chats.find((c) => c.state === "waiting")?.step) ??
    find(items.find((i) => find(i.step))?.step) ??
    find(chats.find((c) => c.state === "working")?.step) ??
    (newest && stepOpen(newest) ? newest : task.steps.find(stepOpen))
  );
}

/**
 * The steps a conversation can be added to (TaskJoin.tsx): each open step
 * of the `listed` newest open tasks, named with the task, and with the
 * step where the task has several open.
 */
export function joinable(tasks: TaskSummary[], listed = 12): { on: { task: string; step: string }; title: string; step: string | null }[] {
  return tasks
    .filter((task) => !taskDone(task))
    .slice(0, listed)
    .flatMap((task) => {
      const open = task.steps.filter(stepOpen);
      return open.map((step) => ({ on: { task: task.id, step: step.id }, title: task.title || "Untitled", step: open.length > 1 ? step.title : null }));
    });
}

/** When a done task was done: when it was marked done, or its last step's. */
export const doneAt = (task: TaskSummary) => task.done ?? Math.max(task.made, ...task.steps.map((s) => s.done ?? s.skipped ?? 0));

/**
 * A task's row, from its conversations (the newest first) and how many of
 * its Inbox items are open; `workspace`: the workspace it's in.
 */
export function taskRow(task: TaskSummary, chats: ActivityRow[], items: number, seen: Seen, workspace: string): ActivityRow {
  const newest = chats[0];
  // Done since the person last saw it: its newest conversation's end, unseen.
  // Marked done by the person, it's seen as it is.
  const unseen = task.done === null && !seenEnd(newest, seen, workspace);
  const allDone = taskDone(task);
  const asks = chats.some((c) => c.state === "waiting");
  const needs = items > 0 || asks ? "items" : null;
  const working = chats.some((c) => c.state === "working");
  const step = task.steps.find((s) => s.id === newest.step) ?? null;
  // Its newest conversation's step is done or skipped: what's next is another step.
  const stepClosed = !!step && !stepOpen(step);
  const next = task.steps.find(stepOpen) ?? null;
  const state: ActivityRow["state"] =
    asks || items > 0
      ? "waiting"
      : working
        ? "working"
        : allDone
          ? unseen ? "finished" : "done"
          : newest.failed && !stepClosed
            ? "stuck"
            : "waiting";
  return {
    ...newest,
    title: task.title || newest.title,
    state,
    of: { task, chats, step, next, needs: needs ?? (state !== "waiting" ? null : !stepClosed ? "check" : next?.agent ? "start" : "turn"), items },
  };
}

/**
 * What `seen` becomes once `row` of `workspace` is looked at: its
 * answer seen as it ended. The same object when nothing changes. Keeps the
 * last `kept`.
 */
export function seeing(seen: Seen, row: ActivityRow, workspace: string, kept = 200): Seen {
  if (seenEnd(row, seen, workspace)) return seen;
  const at = Object.entries({ ...seen.at, [seenKey(workspace, row.id)]: row.answered! })
    .sort((a, b) => b[1] - a[1])
    .slice(0, kept);
  return { ...seen, at: Object.fromEntries(at) };
}

/** As much finished work as the sidebar lists; the rest is under "Show all". */
export const FINISHED_LISTED = 8;

/**
 * The rows the sidebar lists, of `rows` in their order: every one that
 * waits, is at work or finished unseen, and the last `finished` of the rest.
 */
export function listed(rows: ActivityRow[], finished = FINISHED_LISTED): ActivityRow[] {
  const done = rows.filter((row) => row.state === "done");
  return [...rows.filter((row) => row.state !== "done"), ...done.slice(0, finished)];
}

/** Who a new chat is with: an agent, or Sawyer (null). */
export interface Who {
  agent: string | null;
}

/** The agent `who` is, if it's still there. */
export function agentOf(agents: AgentSummary[], who: Who): AgentSummary | undefined {
  return who.agent ? agents.find((a) => a.id === who.agent) : undefined;
}

/** "Sawyer", an agent's name, or "New agent" for a chat still making one. */
export function whoName(agents: AgentSummary[], who: Who): string {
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
  return last ? { agent: last.agent } : null;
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
    /** `row` of `workspace` is in view: its answer is seen. */
    see: (row: ActivityRow | null | undefined, workspace: string) => {
      if (!row) return;
      const next = seeing(get(), row, workspace);
      if (next === seen) return;
      seen = next;
      save(next);
      listeners.forEach((listener) => listener());
    },
  };
})();
