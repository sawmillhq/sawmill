// Activity in the main pane, from "All activity" in Work's sidebar: every space's
// conversations, those that wait for the person first, then those at work,
// then those that finished since they were seen, then the rest (activity.ts). One opens filling the window; one
// that isn't answering can be deleted.
import { Activity as ActivityIcon, Trash2 } from "lucide-react";
import { type ActivityRow, whoName } from "./activity.ts";
import { StateSign, WhoIcon } from "./Activity.tsx";
import type { AgentSummary, WorkspaceInfo } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { useKeptPlace } from "./pageScroll.ts";

/** Its answer ended: it can be deleted, and says when. */
const done = (row: ActivityRow) => row.state === "done" || row.state === "finished";

const GROUPS = [
  { state: "waiting", title: "Waiting for you" },
  { state: "stuck", title: "Stuck" },
  { state: "working", title: "At work" },
  { state: "finished", title: "Just finished" },
  { state: "done", title: "Earlier" },
] as const;

export function ActivityView({
  rows,
  agents,
  spaces,
  onOpen,
  onDelete,
}: {
  rows: ActivityRow[];
  agents: Record<string, AgentSummary[]>;
  /** The open spaces: each row says which it's in when there are several. */
  spaces: WorkspaceInfo[];
  onOpen: (row: ActivityRow) => void;
  onDelete: (row: ActivityRow) => void;
}) {
  useKeptPlace("activity");
  if (!rows.length) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <ActivityIcon size={20} />
        </span>
        <h2>No conversations yet</h2>
        <p>Your conversations with Sawyer and your agents show here, in every workspace.</p>
      </div>
    );
  }
  const spaceName = (path: string) => (spaces.length > 1 ? spaces.find((s) => s.path === path)?.name : undefined);
  return (
    <article className="page activity-page">
      <header className="page-header">
        <h1 className="page-title">Activity</h1>
      </header>
      {GROUPS.map(({ state, title }) => {
        const group = rows.filter((row) => row.state === state);
        if (!group.length) return null;
        return (
          <section key={state} aria-label={title}>
            <h2 className="inbox-group">
              {title} <span className="muted">{group.length}</span>
            </h2>
            <ul className="chat-list">
              {group.map((row) => (
                <li key={`${row.space}\n${row.id}`} className="chat-list-item">
                  <button className="chat-list-open" onClick={() => onOpen(row)}>
                    <span className="chat-list-icon" aria-hidden>
                      <WhoIcon agents={agents} who={row} size={16} />
                    </span>
                    <span className="chat-list-text">
                      <span className="chat-list-title">{row.title || "Untitled"}</span>
                      <span className="chat-list-line muted small">
                        <StateSign state={row.state} />
                        {[whoName(agents, row), spaceName(row.space), done(row) ? chatWhen(row.answered ?? row.asked) : title]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                  <button
                    className="icon-button danger"
                    title={done(row) ? "Move this chat to the Trash" : "Wait for the answer, or stop it, to delete this chat"}
                    aria-label={`Delete “${row.title}”`}
                    disabled={!done(row)}
                    onClick={() => onDelete(row)}
                  >
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </article>
  );
}
