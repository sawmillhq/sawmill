// "Activity" and "New chat" in the sidebar, apart from how they look
// (Sidebar.tsx): every space's conversations in one list, those that wait
// for the person first, then those at work, then the last that finished;
// who was talked to last, and who most (product-design.md, "The sidebar").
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

/** The agents with the most conversations, at most `count`, the most first; Sawyer isn't one. */
export function talkedToMost(rows: ActivityRow[], exists: (who: Who) => boolean, count: number): Who[] {
  const tally = new Map<string, { who: Who; n: number; last: number }>();
  for (const row of rows) {
    if (!row.agent || row.agent === NEW_AGENT || !exists(row)) continue;
    const key = `${row.space}\n${row.agent}`;
    const now = tally.get(key) ?? { who: { space: row.space, agent: row.agent }, n: 0, last: 0 };
    tally.set(key, { ...now, n: now.n + 1, last: Math.max(now.last, row.asked) });
  }
  return [...tally.values()]
    .sort((a, b) => b.n - a.n || b.last - a.last)
    .slice(0, count)
    .map((t) => t.who);
}
