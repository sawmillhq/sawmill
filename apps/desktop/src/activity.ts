// "Activity" and its new chat in Work's sidebar, apart from how they look
// (Activity.tsx): every space's conversations in one list, those that wait
// for the person first, then those at work, then those that finished; which
// of them the sidebar lists; and who was talked to last
// (product-design.md, "The sidebar").
import type { AgentSummary, ChatSummary } from "./api.ts";
import { ASSISTANT, type Answering, NEW_AGENT, chatsWithAnswers } from "./chat.ts";

/** A conversation in Activity, in its space. */
export interface ActivityRow extends ChatSummary {
  space: string;
  /** "waiting": an answer waits for the person's yes; "working": it's being written. */
  state: "waiting" | "working" | "done";
}

/**
 * Every open space's conversations (`chats`, by folder, the newest first)
 * with the answers being written added, in one list: those that wait for
 * the person, then those at work, then those that finished; the newest
 * first within each.
 */
export function activity(chats: Record<string, ChatSummary[]>, writing: Answering[], spaces: string[]): ActivityRow[] {
  const rank = { waiting: 0, working: 1, done: 2 } as const;
  return spaces
    .flatMap((space) =>
      chatsWithAnswers(chats[space] ?? [], writing, space).map(({ answering, asking, ...chat }) => ({
        ...chat,
        space,
        state: asking ? "waiting" : answering ? "working" : "done",
      })) as ActivityRow[],
    )
    .sort((a, b) => rank[a.state] - rank[b.state] || b.asked - a.asked);
}

/** As many finished conversations as the sidebar lists; the rest are in the Activity view. */
export const FINISHED_LISTED = 8;

/**
 * The rows the sidebar lists, of `rows` in Activity's order: every one that
 * waits or is at work, and the last `finished` that finished. `more`: how
 * many only the Activity view shows.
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
