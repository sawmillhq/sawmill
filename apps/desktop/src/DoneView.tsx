// "Done" in the main pane, from the row at the bottom of Work's sidebar:
// the workspace's tasks and conversations of none that are done, whoever
// they were with, the one done last first, with a search in their titles
// (allWork.ts). One opens as it does from the sidebar; what's found inside
// a task opens there. Saying more in one brings it back to its agent, and
// so does "Reopen"; a conversation of no task can be deleted.
import { CircleCheck, RotateCcw, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { type ActivityRow, doneAt, stepChats, whoName } from "./activity.ts";
import { StateSign, WhoIcon } from "./Activity.tsx";
import { type WorkEntry, allWork, workTitle } from "./allWork.ts";
import type { AgentSummary, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { useKeptPlace } from "./pageScroll.ts";
import { stepState } from "./taskSteps.ts";

/** What a done task's line says: when it was done, and how much of it was skipped. */
function taskLine(task: TaskSummary): string {
  const skipped = task.steps.filter((s) => s.skipped !== null).length;
  return [`Done ${chatWhen(doneAt(task) * 1000)}`, skipped ? `${skipped} skipped` : null].filter(Boolean).join(" · ");
}

export function DoneView({
  tasks,
  rows,
  agents,
  onOpenTask,
  onOpenChat,
  onReopen,
  onDelete,
}: {
  tasks: TaskSummary[];
  /** The workspace's tasks and conversations as rows (activity.ts). */
  rows: ActivityRow[];
  agents: AgentSummary[];
  /** A task, at `step` or the one it's at now. */
  onOpenTask: (task: TaskSummary, step?: string) => void;
  onOpenChat: (chat: ActivityRow) => void;
  /** Back to its agent: a conversation of no task, or a task someone marked done. */
  onReopen: (entry: WorkEntry) => void;
  onDelete: (chat: ActivityRow) => void;
}) {
  useKeptPlace("done");
  const [query, setQuery] = useState("");
  const entries = useMemo(() => allWork(tasks, rows, query).filter((entry) => entry.done), [tasks, rows, query]);
  // Nothing without a search: nothing is done.
  if (!entries.length && !query.trim()) {
    return (
      <div className="empty">
        <span className="choice-icon tint-accent" aria-hidden>
          <CircleCheck size={20} />
        </span>
        <h2>Nothing done yet</h2>
        <p>A task or a chat that you or its agent marks as done moves here from its project's list.</p>
      </div>
    );
  }

  /** Who it's with, what state its sign shows, and its line. */
  const about = ({ task, step, chat, row }: WorkEntry) => {
    if (chat) {
      const line = [task && chat.title, whoName(agents, chat), task ? chatWhen(chat.answered ?? chat.asked) : `Done ${chatWhen(chat.done ?? chat.asked)}`];
      return { who: chat, state: chat.state, line: line.filter(Boolean).join(" · ") };
    }
    if (step) {
      const { state, text } = stepState(step, stepChats(task!, step.id, row?.of?.chats ?? []));
      return { who: step, state: null, line: text || (state === "open" ? "Not started" : "") };
    }
    return { who: row ?? { agent: task!.steps[0]?.agent ?? null }, state: row?.state ?? null, line: taskLine(task!) };
  };

  return (
    <article className="page activity-page">
      <header className="page-header">
        <h1 className="page-title">Done</h1>
      </header>
      <label className="search-box all-work-search">
        <Search size={14} aria-hidden />
        <input
          className="input"
          placeholder="Search what's done by title"
          aria-label="Search what's done"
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
      {!entries.length && <p className="muted">Nothing that's done has “{query.trim()}” in its title.</p>}
      <ul className="chat-list" aria-label="Done">
        {entries.map((entry) => {
          const { task, step, chat } = entry;
          const { who, state, line } = about(entry);
          const title = workTitle(entry);
          // What's found inside a task is the task's to reopen, on its own line; one whose steps are all done reopens at a step.
          const reopens = task ? !step && task.done !== null : true;
          return (
            <li key={entry.key} className="chat-list-item">
              <button className="chat-list-open" onClick={() => (chat ? onOpenChat(chat) : onOpenTask(task!, step?.id))}>
                <span className="chat-list-icon" aria-hidden>
                  <WhoIcon agents={agents} who={who} size={16} />
                </span>
                <span className="chat-list-text">
                  <span className={"chat-list-title" + (state === "finished" ? " activity-new-answer" : "")}>{title}</span>
                  <span className="chat-list-line muted small">
                    {state === "finished" && <StateSign state={state} />}
                    {line}
                  </span>
                </span>
              </button>
              {reopens && (
                <button
                  className="icon-button"
                  title={`Reopen: back with ${whoName(agents, who)}`}
                  aria-label={`Reopen “${title}”`}
                  onClick={() => onReopen(entry)}
                >
                  <RotateCcw size={14} />
                </button>
              )}
              {chat && !task && (
                <button className="icon-button danger" title="Move this chat to the Trash" aria-label={`Delete “${title}”`} onClick={() => onDelete(chat)}>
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
