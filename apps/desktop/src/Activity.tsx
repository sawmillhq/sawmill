// "New chat" and "Activity" in the sidebar (product-design.md, "The
// sidebar"): a conversation started with whoever was talked to last, or one
// of those talked to most with one click; and "Activity", which opens every
// space's conversations (ActivityView.tsx). The logic is in activity.ts.
import { Activity as ActivityIcon, SquarePen, Sparkles } from "lucide-react";
import { type ActivityRow, type Who, agentOf, whoName } from "./activity.ts";
import type { AgentSummary } from "./api.ts";
import { ASSISTANT } from "./chat.ts";
import { SawSpinner } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";

type Agents = Record<string, AgentSummary[]>;

/** Sawyer's picture, or an agent's. */
export function WhoIcon({ agents, who, size }: { agents: Agents; who: Who; size: number }) {
  const agent = agentOf(agents, who);
  return agent ? (
    <AgentIcon icon={agent.icon} agent={agent.id} workspace={who.space} size={size} />
  ) : (
    <Sparkles className="who-sawyer" size={size} />
  );
}

/** "New chat", with whoever was talked to last, and the pictures of those talked to most beside it. */
export function NewChat({
  agents,
  last,
  most,
  onStart,
}: {
  agents: Agents;
  /** Who was talked to last; null: Sawyer. */
  last: Who | null;
  most: Who[];
  /** Start a chat with `who`; null: with whoever was talked to last. */
  onStart: (who: Who | null) => void;
}) {
  return (
    <div className="sidebar-row new-chat">
      <button
        className="new-chat-start"
        title={`A new conversation, with ${last ? whoName(agents, last) : ASSISTANT}`}
        onClick={() => onStart(null)}
      >
        <SquarePen size={14} aria-hidden />
        <span>New chat</span>
      </button>
      {most.map((who) => (
        <button
          key={`${who.space}\n${who.agent}`}
          className="icon-button new-chat-with"
          title={`Talk to ${whoName(agents, who)}`}
          aria-label={`New chat with ${whoName(agents, who)}`}
          onClick={() => onStart(who)}
        >
          <WhoIcon agents={agents} who={who} size={16} />
        </button>
      ))}
    </div>
  );
}

/**
 * "Activity": one row that opens every space's conversations
 * (ActivityView.tsx), with a sign while one is at work or waits for the
 * person.
 */
export function ActivityRowButton({ rows, open, onOpen }: { rows: ActivityRow[]; open: boolean; onOpen: () => void }) {
  const working = rows.some((r) => r.state === "working");
  const waiting = rows.some((r) => r.state === "waiting");
  return (
    <button
      className={"sidebar-row" + (open ? " selected" : "")}
      title="Every conversation, in every workspace"
      aria-current={open ? "page" : undefined}
      onClick={onOpen}
    >
      <ActivityIcon size={14} aria-hidden />
      <span>Activity</span>
      {working && <SawSpinner size={12} />}
      {waiting && <span className="activity-waiting" aria-label="A conversation waits for you" />}
    </button>
  );
}
