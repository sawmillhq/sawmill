// Activity in the main pane, from "All activity" in Work's sidebar: every space's
// conversations, those that wait for the person first, then those at work,
// then all that finished (activity.ts). One opens filling the window; one
// that isn't answering can be deleted.
import { Activity as ActivityIcon, Trash2 } from "lucide-react";
import { type ActivityRow, whoName } from "./activity.ts";
import { WhoIcon } from "./Activity.tsx";
import type { AgentSummary, WorkspaceInfo } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { SawSpinner } from "./Graphics.tsx";
import { useKeptPlace } from "./pageScroll.ts";

const GROUPS = [
  { state: "waiting", title: "Waiting for you" },
  { state: "working", title: "At work" },
  { state: "done", title: "Finished" },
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
                        {row.state === "working" && <SawSpinner size={12} />}
                        {[whoName(agents, row), spaceName(row.space), row.state === "done" ? chatWhen(row.asked) : title]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </span>
                  </button>
                  <button
                    className="icon-button danger"
                    title={row.state === "done" ? "Delete this chat" : "Wait for the answer, or stop it, to delete this chat"}
                    aria-label={`Delete “${row.title}”`}
                    disabled={row.state !== "done"}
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
