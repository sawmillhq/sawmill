// The empty Inbox (InboxView.tsx): nothing waits for the person, so it
// shows where the work stands instead, as tasks: those at work, those
// ready for their next step, and those done today (inboxTasks.ts).
import { CircleCheck, Inbox, ListChecks } from "lucide-react";
import type { WorkspaceInfo } from "./api.ts";
import { SawSpinner } from "./Graphics.tsx";
import type { Overview, TaskLine } from "./inboxTasks.ts";

export function InboxOverview({
  overview,
  spaces,
  onOpenTask,
}: {
  overview: Overview;
  /** The open spaces: each task says which it's in when there are several. */
  spaces: WorkspaceInfo[];
  onOpenTask: (space: string, task: string) => void;
}) {
  const { working, next, done, moreNext } = overview;
  if (!working.length && !next.length && !done.length) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <Inbox size={20} />
        </span>
        <h2>Nothing in your Inbox</h2>
        <p>What your agents need you to decide or do shows here.</p>
      </div>
    );
  }
  const spaceName = (path: string) => (spaces.length > 1 ? spaces.find((s) => s.path === path)?.name : undefined);
  const group = (title: string, lines: TaskLine[], sign: "working" | "next" | "done", more = 0) =>
    lines.length > 0 && (
      <section aria-label={title}>
        <h2 className="inbox-group">
          {title} <span className="muted">{lines.length + more}</span>
        </h2>
        <ul className="chat-list">
          {lines.map(({ space, task, line }) => (
            <li key={`${space}\n${task.id}`} className="chat-list-item">
              <button className="chat-list-open" onClick={() => onOpenTask(space, task.id)}>
                <span className="chat-list-icon" aria-hidden>
                  <ListChecks size={16} />
                </span>
                <span className="chat-list-text">
                  <span className="chat-list-title">{task.title || "Untitled"}</span>
                  <span className="chat-list-line muted small">
                    {sign === "working" && <SawSpinner size={12} />}
                    {sign === "done" && <CircleCheck className="activity-finished" size={13} aria-hidden />}
                    {[line, spaceName(space)].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {more > 0 && <p className="muted small inbox-more-tasks">And {more} more, in Activity.</p>}
      </section>
    );
  return (
    <article className="page inbox-page">
      <header className="page-header">
        <h1 className="page-title">Inbox</h1>
      </header>
      <p className="muted">Nothing waits for you. Where your tasks stand:</p>
      {group("At work", working, "working")}
      {group("Ready for their next step", next, "next", moreNext)}
      {group("Done today", done, "done")}
    </article>
  );
}
