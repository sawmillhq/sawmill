// The empty Inbox (InboxView.tsx): nothing waits for the person, so it
// shows where the work stands instead, as tasks: those at work, those
// ready for their next step, and those done today (inboxTasks.ts); and
// the skills that start by themselves next (schedules.ts), each leading
// to its page, where its schedule is.
import { useContext } from "react";
import { CircleCheck, Inbox, ListChecks } from "lucide-react";
import { SawSpinner } from "./Graphics.tsx";
import { AgentIcon } from "./IconPicker.tsx";
import type { Overview, TaskLine } from "./inboxTasks.ts";
import { type ScheduleRow, startsNext } from "./schedules.ts";
import { WorkspaceContext } from "./workspace.ts";

export function InboxOverview({
  overview,
  scheduled,
  device,
  onOpenTask,
  onOpenSkill,
}: {
  overview: Overview;
  /** The skills that start by themselves, the next first. */
  scheduled: ScheduleRow[];
  /** This device's id: a schedule says where it runs. */
  device: string;
  onOpenTask: (task: string) => void;
  onOpenSkill: (skill: string) => void;
}) {
  const workspace = useContext(WorkspaceContext);
  const { working, next, done, moreNext } = overview;
  const now = Date.now();
  if (!working.length && !next.length && !done.length && !scheduled.length) {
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
  const group = (title: string, lines: TaskLine[], sign: "working" | "next" | "done", more = 0) =>
    lines.length > 0 && (
      <section aria-label={title}>
        <h2 className="inbox-group">
          {title} <span className="muted">{lines.length + more}</span>
        </h2>
        <ul className="chat-list">
          {lines.map(({ task, line }) => (
            <li key={task.id} className="chat-list-item">
              <button className="chat-list-open" onClick={() => onOpenTask(task.id)}>
                <span className="chat-list-icon" aria-hidden>
                  <ListChecks size={16} />
                </span>
                <span className="chat-list-text">
                  <span className="chat-list-title">{task.title || "Untitled"}</span>
                  <span className="chat-list-line muted small">
                    {sign === "working" && <SawSpinner size={12} />}
                    {sign === "done" && <CircleCheck className="activity-finished" size={13} aria-hidden />}
                    {line}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        {more > 0 && <p className="muted small inbox-more-tasks">And {more} more, under their projects.</p>}
      </section>
    );
  return (
    <article className="page inbox-page">
      <header className="page-header">
        <h1 className="page-title">Inbox</h1>
      </header>
      <p className="muted">Nothing waits for you. Where the work stands:</p>
      {group("At work", working, "working")}
      {group("Ready for their next step", next, "next", moreNext)}
      {group("Done today", done, "done")}
      {scheduled.length > 0 && (
        <section aria-label="Scheduled next">
          <h2 className="inbox-group">Scheduled next</h2>
          <ul className="chat-list">
            {scheduled.map((row) => (
              <li key={`${row.agent.id}\n${row.skill.id}`} className="chat-list-item">
                <button className="chat-list-open" onClick={() => onOpenSkill(row.skill.id)}>
                  <span className="chat-list-icon" aria-hidden>
                    {workspace && <AgentIcon icon={row.agent.icon} agent={row.agent.id} workspace={workspace} size={16} />}
                  </span>
                  <span className="chat-list-text">
                    <span className="chat-list-title">{row.skill.title || "Untitled"}</span>
                    <span className="chat-list-line muted small">{[row.agent.name, startsNext(row, device, now)].join(" · ")}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
