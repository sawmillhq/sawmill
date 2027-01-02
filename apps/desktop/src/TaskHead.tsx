// The task's header, over its chats and its page (tasks-design.md, "The
// task"): its name, which a click renames; how many of the to-do items in
// its page are ticked; "Mark as done" or "Reopen"; and a line on whose it
// is and where it stands, with a link to what it has in the Inbox. Its
// chats and its page are under it (TaskTabs.tsx). The task is done when
// someone says so, whatever is ticked.
import { type ReactNode, useContext, useState } from "react";
import { ArrowRight, Ellipsis, Trash2 } from "lucide-react";
import { type ActivityRow, taskDone, whoName } from "./activity.ts";
import { StateSign, stateWord } from "./Activity.tsx";
import { type InboxItem, type ProjectSummary, type TaskSummary, failed } from "./api.ts";
import { chatWhen } from "./chat.ts";
import { Popover } from "./Popover.tsx";
import { WorkspaceContext, useWorkspace } from "./workspace.ts";
import { finishTask, reopenTask } from "./taskActions.ts";

/**
 * Where `task` stands, in a few words: from its row (activity.ts) while it
 * has a conversation on this device. What it has in the Inbox is the link
 * beside it.
 */
function taskStanding(task: TaskSummary, row: ActivityRow | undefined): string {
  if (taskDone(task)) return "Done";
  const label = row ? stateWord(row.state) : "";
  return label ? label[0].toUpperCase() + label.slice(1) : "Open";
}

export interface TaskHeadProps {
  task: TaskSummary;
  projects: ProjectSummary[];
  /** The task's row, while it has one. */
  row: ActivityRow | undefined;
  /** The task's conversations on this device. */
  chats: ActivityRow[];
  /** The conversation that shows under it; null: a new one, or its page. */
  chat: string | null;
  /** The task's open Inbox items. */
  items: InboxItem[];
  /** To the Trash. */
  onDeleteChat: (chat: ActivityRow) => void;
  onOpenItem: (item: InboxItem) => void;
  /** Something of the task changed: the workspace is read again. */
  onChanged: () => void;
  onError: (message: string) => void;
}

export function TaskHead(props: TaskHeadProps) {
  const { task, row, chats, items, onChanged, onError } = props;
  const workspace = useContext(WorkspaceContext)!;
  const done = taskDone(task);
  const title = task.title || "Untitled";
  const showing = chats.find((c) => c.id === props.chat);
  // Only a conversation that isn't answering goes to the Trash.
  const removable = showing && (showing.state === "idle" || showing.state === "finished") ? showing : null;
  const { ticked, total } = task.todos;

  const about = [whoName(props.projects, { agent: task.project }), taskStanding(task, row), `started ${chatWhen(task.made * 1000)}`];
  return (
    <section className="task-head" aria-label={`Task “${title}”`}>
      <div className="task-head-row">
        <TaskName task={task} onChanged={onChanged} onError={onError} />
        {total > 0 && (
          <span className="task-progress muted small" title="The to-do items ticked in its page">
            <span className="task-progress-bar" aria-hidden>
              <i style={{ width: `${(100 * ticked) / total}%` }} />
            </span>
            {ticked} of {total}
          </span>
        )}
        {done ? (
          <button className="button task-head-button" title="Open this task again" onClick={() => reopenTask(workspace, task.id, onChanged, onError)}>
            Reopen
          </button>
        ) : (
          <button
            className="button task-head-button"
            title="Say this task is finished, whatever is ticked"
            onClick={() => void finishTask(workspace, task, { items: items.length, chats }, onChanged, onError)}
          >
            Mark as done
          </button>
        )}
        {removable && (
          <Popover
            label={`Task “${title}”`}
            trigger={(toggle, expanded) => (
              <button className="icon-button" title="More for this task" aria-label={`More for “${title}”`} aria-haspopup="menu" aria-expanded={expanded} onClick={toggle}>
                <Ellipsis size={15} />
              </button>
            )}
          >
            {(close) => menuItem(close, <Trash2 size={14} />, "Move this chat to the Trash", () => props.onDeleteChat(removable))}
          </Popover>
        )}
      </div>
      <p className="task-standing muted small" role="status">
        {/* What waits in the Inbox has its dot on the link there. */}
        {row && !done && !(items.length > 0 && row.state === "waiting") && <StateSign state={row.state} />}
        <span>{about.join(" · ")}</span>
        {items.length > 0 && (
          <button className="task-inbox" title="Show them in the Inbox" onClick={() => props.onOpenItem(items[0])}>
            <span className="activity-waiting" aria-hidden />
            {items.length} waiting in the Inbox
            <ArrowRight size={12} aria-hidden />
          </button>
        )}
      </p>
    </section>
  );
}

/** The task's name: a click makes it a field, and Enter or leaving it renames the task, which is its page. */
function TaskName({ task, onChanged, onError }: Pick<TaskHeadProps, "task" | "onChanged" | "onError">) {
  const api = useWorkspace();
  const [draft, setDraft] = useState<string | null>(null);
  const rename = () => {
    const next = draft?.trim();
    setDraft(null);
    if (!next || next === task.title) return;
    api.renamePage(task.id, next).then(onChanged, (e) => onError(failed("rename the task", e)));
  };
  if (draft === null) {
    return (
      <h2 className="task-name">
        <button title="Rename this task" onClick={() => setDraft(task.title)}>
          {task.title || "Untitled"}
        </button>
      </h2>
    );
  }
  return (
    <input
      className="task-name task-name-field"
      aria-label="The task's name"
      value={draft}
      autoFocus
      maxLength={80}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={rename}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        // Esc leaves the name as it was; the key goes no further, to what closes the page beside.
        else if (e.key === "Escape") {
          e.preventDefault();
          setDraft(null);
        }
      }}
    />
  );
}

/** A line of the task's menu, which closes it. */
const menuItem = (close: () => void, icon: ReactNode, label: string, run: () => void) => (
  <button
    role="menuitem"
    className="menu-item"
    onClick={() => {
      close();
      run();
    }}
  >
    <span className="menu-check">{icon}</span>
    <span className="menu-label">{label}</span>
  </button>
);
