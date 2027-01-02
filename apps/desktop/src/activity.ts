// The workspace's work, apart from how it looks: its tasks and the
// conversations of none, a row each, those that wait for the person first,
// then those at work, then the rest; which of them are done; the
// conversation a task opens on; and who was talked to last (product-design.md, "The
// sidebar"; tasks-design.md, "Work is listed by project"). Work's sidebar
// lists what isn't done under its project (projectWork.ts), and "Done" the
// rest (allWork.ts). Looking at a row never moves it: that it was seen
// only takes its sign away.
import type { ProjectSummary, ChatSummary, InboxItem, TaskSummary } from "./api.ts";
import { ASSISTANT, type Answering, NEW_PROJECT, chatsWithAnswers } from "./chat.ts";

/**
 * A conversation, or a task, which is the row of its newest
 * conversation with `of` saying what else it holds.
 */
export interface ActivityRow extends ChatSummary {
  /**
   * "waiting": an answer waits for the person's yes, or a task has
   * something for them in the Inbox; "working": it's being written;
   * "stuck": an open task's last conversation failed or was stopped;
   * "finished": its answer ended, or its task was done, since the person
   * last saw it; "idle": nothing moves, and the person saw how it ended.
   */
  state: "waiting" | "working" | "stuck" | "finished" | "idle";
  /**
   * When it was done, in milliseconds: it's listed under "Done", not under
   * its project. A conversation someone said is done, or a task that is
   * (`taskDone`); null while it's at work or waits for the person.
   */
  done?: number | null;
  /** The task it is the row of. */
  of?: TaskRow;
}

/** What a task's row holds besides its newest conversation. */
export interface TaskRow {
  task: TaskSummary;
  /** Its conversations on this device, the newest first. */
  chats: ActivityRow[];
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
 * the rest; the newest first within each. Whether one was `seen` since it
 * finished changes its state, never its place. A task without a
 * conversation on this device has no row (`allWork` has those too).
 */
export function activity(
  chats: ChatSummary[],
  writing: Answering[],
  workspace: string,
  seen: Seen = { since: Infinity, at: {} },
  work: Work = {},
): ActivityRow[] {
  const rank = { waiting: 0, stuck: 0, working: 1, finished: 2, idle: 2 } as const;
  const rows = chatsWithAnswers(chats, writing, workspace).map(({ answering, asking, ...chat }): ActivityRow => {
    // Asked in again, it isn't done any more, also before it's read again.
    if (asking || answering) return { ...chat, state: asking ? "waiting" : "working", done: null };
    const row: ActivityRow = { ...chat, state: "idle" };
    return seenEnd(row, seen, workspace) ? row : { ...row, state: "finished" };
  });
  return byTask(rows, work.tasks ?? [], work.items ?? [], seen, workspace).sort(
    (a, b) => rank[a.state] - rank[b.state] || b.asked - a.asked,
  );
}

/** `rows` (the newest first) with those of each of `tasks` as one row for it, in the place of its newest. */
function byTask(rows: ActivityRow[], tasks: TaskSummary[], items: InboxItem[], seen: Seen, workspace: string): ActivityRow[] {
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
    const chats = rows.filter((r) => r.task === task.id).map((r): ActivityRow => (r.state === "finished" ? { ...r, state: "idle" } : r));
    out.push(taskRow(task, chats, items.filter((i) => i.task === task.id).length, seen, workspace));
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
  return row?.of?.chats ?? chats.filter((c) => c.task === task).map((c): ActivityRow => ({ ...c, state: "idle" }));
}

/** Someone said it's done. Its checklist never does. */
export const taskDone = (task: TaskSummary) => task.done !== null;

/** The conversation a task opens on, of its own (the newest first): one that waits for the person, one at work, or the newest. */
export const taskChat = (chats: ActivityRow[]): ActivityRow | undefined =>
  chats.find((c) => c.state === "waiting") ?? chats.find((c) => c.state === "working") ?? chats[0];

/**
 * How far a task is, for a line about it: "2 of 5 ticked", counted from the
 * to-do items in its page; null when it has none. The items of the
 * checklist it has beside its page count too, until they move into it (#551).
 */
export function ticked(task: TaskSummary): string | null {
  const total = task.todos.total + task.checklist.length;
  const done = task.todos.ticked + task.checklist.filter((item) => item.done !== null).length;
  return total ? `${done} of ${total} ticked` : null;
}

/**
 * The tasks a conversation in `project` can be added to (TaskJoin.tsx):
 * the `listed` newest open tasks of that project. A task never moves to
 * another.
 */
export function joinable(tasks: TaskSummary[], project: string | null, listed = 12): { task: string; title: string }[] {
  return tasks
    .filter((task) => !taskDone(task) && !!project && task.project === project)
    .slice(0, listed)
    .map((task) => ({ task: task.id, title: task.title || "Untitled" }));
}

/** When a done task was done. */
export const doneAt = (task: TaskSummary) => task.done ?? task.made;

/**
 * A task's row, from its conversations (the newest first) and how many of
 * its Inbox items are open; `workspace`: the workspace it's in. Where it
 * stands comes from those, as a conversation's does: its checklist says
 * nothing of it.
 */
function taskRow(task: TaskSummary, chats: ActivityRow[], items: number, seen: Seen, workspace: string): ActivityRow {
  const newest = chats[0];
  const done = taskDone(task);
  const state: ActivityRow["state"] =
    items > 0 || chats.some((c) => c.state === "waiting")
      ? "waiting"
      : chats.some((c) => c.state === "working")
        ? "working"
        : newest.failed && !done
          ? "stuck"
          : seenEnd(newest, seen, workspace)
            ? "idle"
            : "finished";
  return {
    ...newest,
    title: task.title || newest.title,
    state,
    // Done, with nothing of it at work or waiting any more.
    done: done && (state === "finished" || state === "idle") ? doneAt(task) * 1000 : null,
    of: { task, chats, items },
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

/** Who a new chat is with: an agent, or Sawyer (null). */
export interface Who {
  agent: string | null;
}

/** The project of the agent `who` is, if it's still there. */
export function agentOf(projects: ProjectSummary[], who: Who): ProjectSummary | undefined {
  return who.agent ? projects.find((a) => a.id === who.agent) : undefined;
}

/** "Sawyer", an agent's name, or "New project" for a chat still making one. */
export function whoName(projects: ProjectSummary[], who: Who): string {
  if (!who.agent) return ASSISTANT;
  if (who.agent === NEW_PROJECT) return "New project";
  return agentOf(projects, who)?.name ?? "An agent";
}

/**
 * Who was talked to last, of those still there (`exists`): the person of
 * the newest conversation. Null when there's none: then Sawyer.
 */
export function talkedToLast(rows: ActivityRow[], exists: (who: Who) => boolean): Who | null {
  const last = [...rows]
    .sort((a, b) => b.asked - a.asked)
    .find((row) => row.agent !== NEW_PROJECT && exists(row));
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
