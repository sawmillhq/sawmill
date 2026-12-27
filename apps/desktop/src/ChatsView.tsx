// "Chats" in the main pane, from Work's sidebar: the workspace's
// conversations of no task, those that wait for the person first, then those
// at work, then those that finished since they were seen, then the rest
// (activity.ts). One opens filling the window; one that isn't answering can
// be deleted. A task's conversations are in the task.
import { MessagesSquare, Trash2 } from "lucide-react";
import { type ActivityRow, whoName } from "./activity.ts";
import { StateSign, WhoIcon } from "./Activity.tsx";
import type { AgentSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { useKeptPlace } from "./pageScroll.ts";

/** Its answer ended: it can be deleted, and says when. */
const done = (row: ActivityRow) => row.state === "done" || row.state === "finished";

const GROUPS = [
  { state: "waiting", title: "Waiting for you" },
  { state: "working", title: "At work" },
  { state: "finished", title: "Just finished" },
  { state: "done", title: "Earlier" },
] as const;

export function ChatsView({
  rows,
  agents,
  onOpen,
  onDelete,
}: {
  rows: ActivityRow[];
  agents: AgentSummary[];
  onOpen: (row: ActivityRow) => void;
  onDelete: (row: ActivityRow) => void;
}) {
  useKeptPlace("chats");
  if (!rows.length) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <MessagesSquare size={20} />
        </span>
        <h2>No chats yet</h2>
        <p>Your chats with Sawyer and your agents show here. Those on a task are in the task.</p>
      </div>
    );
  }
  return (
    <article className="page activity-page">
      <header className="page-header">
        <h1 className="page-title">Chats</h1>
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
                <li key={row.id} className="chat-list-item">
                  <button className="chat-list-open" onClick={() => onOpen(row)}>
                    <span className="chat-list-icon" aria-hidden>
                      <WhoIcon agents={agents} who={row} size={16} />
                    </span>
                    <span className="chat-list-text">
                      <span className="chat-list-title">{row.title || "Untitled"}</span>
                      <span className="chat-list-line muted small">
                        <StateSign state={row.state} />
                        {[whoName(agents, row), done(row) ? chatWhen(row.answered ?? row.asked) : title]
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
