// "Done" in the main pane, from the row at the bottom of Work's sidebar:
// the workspace's tasks and conversations of none that are done, whoever
// they were with, the one done last first, with a search in their titles
// (allWork.ts). One opens as it does from the sidebar; what's found inside
// a task opens there. Saying more in one brings it back under its project, and
// so does "Reopen"; a conversation of no task can be deleted.
import { CircleCheck, RotateCcw, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { type ActivityRow, doneAt, whoName } from "./activity.ts";
import { StateSign, WhoIcon } from "./Activity.tsx";
import { type WorkEntry, allWork, workTitle } from "./allWork.ts";
import type { ProjectSummary, TaskSummary } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { useKeptPlace } from "./pageScroll.ts";

export function DoneView({
  tasks,
  rows,
  projects,
  onOpenTask,
  onOpenChat,
  onReopen,
  onDelete,
}: {
  tasks: TaskSummary[];
  /** The workspace's tasks and conversations as rows (activity.ts). */
  rows: ActivityRow[];
  projects: ProjectSummary[];
  onOpenTask: (task: TaskSummary) => void;
  onOpenChat: (chat: ActivityRow) => void;
  /** Back under its project: a conversation of no task, or a task someone marked done. */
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
  const about = ({ task, chat, row }: WorkEntry) => {
    if (chat) {
      const line = [whoName(projects, chat), task ? chatWhen(chat.answered ?? chat.asked) : `Done ${chatWhen(chat.done ?? chat.asked)}`];
      return { who: chat, state: chat.state, line: line.join(" · ") };
    }
    const who = { agent: task!.project };
    return { who, state: row?.state ?? null, line: `${whoName(projects, who)} · Done ${chatWhen(doneAt(task!) * 1000)}` };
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
          const { task, chat } = entry;
          const { who, state, line } = about(entry);
          const title = workTitle(entry);
          // What's found inside a task is the task's to reopen, on its own line.
          const reopens = !task || !chat;
          return (
            <li key={entry.key} className="chat-list-item">
              <button className="chat-list-open" onClick={() => (chat ? onOpenChat(chat) : onOpenTask(task!))}>
                <span className="chat-list-icon" aria-hidden>
                  <WhoIcon projects={projects} who={who} size={16} />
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
                  title={`Reopen: back with ${whoName(projects, who)}`}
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
