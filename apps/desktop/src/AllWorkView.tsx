// "All work" in the main pane, from "Show all" under Ongoing: the
// workspace's tasks and its conversations of none in one list, the newest
// first, with a search in their titles (allWork.ts). One opens as it does
// from Ongoing; what's found inside a task opens there. A conversation of no
// task that isn't answering can be deleted.
import { Activity as ActivityIcon, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { type ActivityRow, doneAt, stepOpen, stepChats, taskDone, whoName } from "./activity.ts";
import { StateSign, WhoIcon, stateLabel } from "./Activity.tsx";
import { type WorkEntry, allWork, workTitle } from "./allWork.ts";
import type { AgentSummary, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { useKeptPlace } from "./pageScroll.ts";
import { stepState } from "./taskSteps.ts";

/** Its answer ended: it can be deleted. */
const ended = (row: ActivityRow) => row.state === "done" || row.state === "finished";

/** What a task's line says: when it was done, or where it stands. */
function taskLine(task: TaskSummary, row: ActivityRow | undefined, at: number): string {
  if (taskDone(task)) {
    const skipped = task.steps.filter((s) => s.skipped !== null).length;
    return [`Done ${chatWhen(doneAt(task) * 1000)}`, skipped ? `${skipped} skipped` : null].filter(Boolean).join(" · ");
  }
  const done = task.steps.filter((s) => !stepOpen(s)).length;
  return [row && stateLabel(row), task.steps.length > 1 ? `${done} of ${task.steps.length} done` : null, chatWhen(at)].filter(Boolean).join(" · ");
}

export function AllWorkView({
  tasks,
  rows,
  agents,
  onOpenTask,
  onOpenChat,
  onDelete,
}: {
  tasks: TaskSummary[];
  /** The workspace's tasks and conversations as rows (activity.ts). */
  rows: ActivityRow[];
  agents: AgentSummary[];
  /** A task, at `step` or the one it's at now. */
  onOpenTask: (task: TaskSummary, step?: string) => void;
  onOpenChat: (chat: ActivityRow) => void;
  onDelete: (chat: ActivityRow) => void;
}) {
  useKeptPlace("all");
  const [query, setQuery] = useState("");
  const entries = useMemo(() => allWork(tasks, rows, query), [tasks, rows, query]);
  if (!tasks.length && !rows.length) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <ActivityIcon size={20} />
        </span>
        <h2>No work yet</h2>
        <p>Your chats and tasks with Sawyer and your agents show here.</p>
      </div>
    );
  }

  /** Who it's with, what state its sign shows, and its line. */
  const about = ({ task, step, chat, row, at }: WorkEntry) => {
    if (chat) {
      const line = [task && chat.title, whoName(agents, chat), ended(chat) ? chatWhen(at) : stateLabel(chat)];
      return { who: chat, state: chat.state, line: line.filter(Boolean).join(" · ") };
    }
    if (step) {
      const { state, text } = stepState(step, stepChats(task!, step.id, row?.of?.chats ?? []));
      return { who: step, state: null, line: text || (state === "open" ? "Not started" : "") };
    }
    return { who: row ?? { agent: task!.steps[0]?.agent ?? null }, state: row?.state ?? null, line: taskLine(task!, row, at) };
  };

  return (
    <article className="page activity-page">
      <header className="page-header">
        <h1 className="page-title">All work</h1>
      </header>
      <label className="search-box all-work-search">
        <Search size={14} aria-hidden />
        <input
          className="input"
          placeholder="Search tasks and chats by title"
          aria-label="Search tasks and chats"
          value={query}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          {...{ writingsuggestions: "false" }}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || !query) return;
            e.preventDefault();
            setQuery("");
          }}
        />
      </label>
      {!entries.length && <p className="muted">No task or chat has “{query.trim()}” in its title.</p>}
      <ul className="chat-list" aria-label="All work">
        {entries.map((entry) => {
          const { task, step, chat } = entry;
          const { who, state, line } = about(entry);
          const title = workTitle(entry);
          return (
            <li key={entry.key} className="chat-list-item">
              <button className="chat-list-open" onClick={() => (chat ? onOpenChat(chat) : onOpenTask(task!, step?.id))}>
                <span className="chat-list-icon" aria-hidden>
                  <WhoIcon agents={agents} who={who} size={16} />
                </span>
                <span className="chat-list-text">
                  <span className="chat-list-title">{title}</span>
                  <span className="chat-list-line muted small">
                    {state && <StateSign state={state} />}
                    {line}
                  </span>
                </span>
              </button>
              {chat && !task && (
                <button
                  className="icon-button danger"
                  title={ended(chat) ? "Move this chat to the Trash" : "Wait for the answer, or stop it, to delete this chat"}
                  aria-label={`Delete “${title}”`}
                  disabled={!ended(chat)}
                  onClick={() => onDelete(chat)}
                >
                  <Trash2 size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </article>
  );
}
