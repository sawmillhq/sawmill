// "Activity" and its new chat in Work's sidebar, apart from how they look
// (Activity.tsx): every space's conversations in one list, those that wait
// for the person first, then those at work, then those that finished since
// they were last looked at, then the rest; which of them the sidebar lists;
// and who was talked to last (product-design.md, "The sidebar").
import type { AgentSummary, ChatSummary } from "./api.ts";
import { ASSISTANT, type Answering, NEW_AGENT, chatsWithAnswers } from "./chat.ts";

/** A conversation in Activity, in its space. */
export interface ActivityRow extends ChatSummary {
  space: string;
  /**
   * "waiting": an answer waits for the person's yes; "working": it's being
   * written; "finished": its answer ended since the person last saw it.
   */
  state: "waiting" | "working" | "finished" | "done";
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

/**
 * Every open space's conversations (`chats`, by folder, the newest first)
 * with the answers being written added, in one list: those that wait for
 * the person, then those at work, then those that finished since they were
 * last `seen`, then the rest; the newest first within each.
 */
export function activity(
  chats: Record<string, ChatSummary[]>,
  writing: Answering[],
  spaces: string[],
  seen: Seen = { since: Infinity, at: {} },
): ActivityRow[] {
  const rank = { waiting: 0, working: 1, finished: 2, done: 3 } as const;
  return spaces
    .flatMap((space) =>
      chatsWithAnswers(chats[space] ?? [], writing, space).map(({ answering, asking, ...chat }): ActivityRow => {
        const row: ActivityRow = { ...chat, space, state: asking ? "waiting" : answering ? "working" : "done" };
        return row.state === "done" && !seenEnd(row, seen) ? { ...row, state: "finished" } : row;
      }),
    )
    .sort((a, b) => rank[a.state] - rank[b.state] || b.asked - a.asked);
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
