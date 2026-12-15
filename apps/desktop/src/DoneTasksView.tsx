// The done tasks in the main pane, from "Done tasks" under Activity: the
// workspace's tasks that are done, which leave Activity (activity.ts), the last
// done first. One opens as the task, where it can be opened again.
import { CircleCheckBig } from "lucide-react";
import { type DoneTask, doneAt } from "./activity.ts";
import { WhoIcon } from "./Activity.tsx";
import type { AgentSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { useKeptPlace } from "./pageScroll.ts";

export function DoneTasksView({
  tasks,
  agents,
  onOpen,
}: {
  tasks: DoneTask[];
  agents: Record<string, AgentSummary[]>;
  onOpen: (space: string, task: string) => void;
}) {
  useKeptPlace("done");
  if (!tasks.length) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <CircleCheckBig size={20} />
        </span>
        <h2>No done tasks yet</h2>
        <p>A task shows here once it's done, or once you mark it as done.</p>
      </div>
    );
  }
  return (
    <article className="page activity-page">
      <header className="page-header">
        <h1 className="page-title">Done tasks</h1>
      </header>
      <ul className="chat-list" aria-label="Done tasks">
        {tasks.map(({ space, task }) => {
          const skipped = task.steps.filter((s) => s.skipped !== null).length;
          const who = { space, agent: task.steps[0]?.agent ?? null };
          return (
            <li key={`${space}\n${task.id}`} className="chat-list-item">
              <button className="chat-list-open" onClick={() => onOpen(space, task.id)}>
                <span className="chat-list-icon" aria-hidden>
                  <WhoIcon agents={agents} who={who} size={16} />
                </span>
                <span className="chat-list-text">
                  <span className="chat-list-title">{task.title || "Untitled"}</span>
                  <span className="chat-list-line muted small">
                    {[`Done ${chatWhen(doneAt(task) * 1000)}`, skipped ? `${skipped} skipped` : null].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </article>
  );
}
