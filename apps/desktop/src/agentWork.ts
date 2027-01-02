// Work's sidebar, apart from how it looks (AgentWork.tsx): the work that
// isn't done, under who it's with, and how much of it each lists
// (product-design.md, "The sidebar"; tasks-design.md, "Work is listed by
// agent"). What's done is under "Done" (DoneView.tsx).
import type { ActivityRow } from "./activity.ts";
import type { WorkEntry } from "./allWork.ts";
import type { AgentSummary } from "./api.ts";

/**
 * Whose list `entry` is in, of `agents`: a conversation's agent; a task's,
 * the agent it started with, which is who its oldest conversation on this
 * device is with, or else the first of its steps that's an agent's. Null:
 * Sawyer's, also a conversation that makes a new agent, and what was with
 * an agent that's gone.
 */
export function entryAgent(entry: WorkEntry, agents: AgentSummary[]): string | null {
  const known = (id: string | null | undefined) => (id && agents.some((a) => a.id === id) ? id : null);
  if (!entry.task) return known(entry.chat?.agent);
  return known(entry.row?.of?.chats.at(-1)?.agent) ?? known(entry.task.steps.find((s) => known(s.agent))?.agent);
}

/**
 * Where `entry` stands: as its row says, and a task without a conversation
 * on this device as idle, since this device can't tell whether it's at work
 * on another.
 */
export const entryState = (entry: WorkEntry): ActivityRow["state"] => entry.row?.state ?? entry.chat?.state ?? "idle";

/** What moves comes first; what only finished stays where it is among the rest, seen or not. */
const RANK = { waiting: 0, stuck: 0, working: 1, finished: 2, idle: 2 } as const;

/**
 * Of `entries` (allWork.ts, without a search), those that aren't done, by
 * who they're with (`entryAgent`): those that wait for the person or are
 * stuck, then those at work, then the rest, the newest first within each.
 */
export function workByAgent(entries: WorkEntry[], agents: AgentSummary[]): Map<string | null, WorkEntry[]> {
  const by = new Map<string | null, WorkEntry[]>();
  const open = entries
    .filter((entry) => !entry.done)
    .sort((a, b) => RANK[entryState(a)] - RANK[entryState(b)] || b.at - a.at);
  for (const entry of open) {
    const agent = entryAgent(entry, agents);
    by.set(agent, [...(by.get(agent) ?? []), entry]);
  }
  return by;
}

/** As much of an agent's work that doesn't move as its list shows; the rest is under "Show more". */
export const QUIET_LISTED = 6;

/**
 * What an agent's list shows of its `entries`, in their order: everything
 * that waits, is stuck or at work, and the newest `quiet` of the rest,
 * whether seen or not, so looking at one never takes it from the list.
 * `more`: what's left out.
 */
export function listedWork(entries: WorkEntry[], quiet = QUIET_LISTED): { listed: WorkEntry[]; more: WorkEntry[] } {
  const moving = entries.filter((entry) => RANK[entryState(entry)] < RANK.idle);
  const rest = entries.filter((entry) => RANK[entryState(entry)] === RANK.idle);
  return { listed: [...moving, ...rest.slice(0, quiet)], more: rest.slice(quiet) };
}
