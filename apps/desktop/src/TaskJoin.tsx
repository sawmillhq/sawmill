// "Add to a task" in a conversation with an agent that works on none:
// put it on one of its project's open tasks, or make a task of it
// (tasks-design.md, "When there is a task"). The Rust side does it
// (`chat_join_task`).
import { ListChecks, ListPlus, Plus } from "lucide-react";
import { joinable } from "./activity.ts";
import type { TaskSummary } from "./api.ts";
import { Popover } from "./Popover.tsx";

/** `project`: the one the conversation is in; `onJoin`: with a task's id, or null for a new one. */
export function TaskJoin({ tasks, project, onJoin }: { tasks: TaskSummary[]; project: string; onJoin: (task: string | null) => void }) {
  const open = joinable(tasks, project);
  return (
    <Popover
      label="Add to a task"
      trigger={(toggle, expanded) => (
        <button
          className="icon-button"
          title="Add this conversation to a task"
          aria-label="Add to a task"
          aria-haspopup="menu"
          aria-expanded={expanded}
          onClick={toggle}
        >
          <ListPlus size={15} />
        </button>
      )}
    >
      {(close) => (
        <>
          <button
            role="menuitem"
            className="menu-item"
            onClick={() => {
              close();
              onJoin(null);
            }}
          >
            <span className="menu-check">
              <Plus size={14} />
            </span>
            <span className="menu-label">New task</span>
          </button>
          {open.length > 0 && <div className="menu-separator" role="separator" />}
          {open.map(({ task, title }) => (
            <button
              key={task}
              role="menuitem"
              className="menu-item chat-picker-item"
              onClick={() => {
                close();
                onJoin(task);
              }}
            >
              <span className="menu-check">
                <ListChecks size={14} />
              </span>
              <span className="menu-label">{title}</span>
            </button>
          ))}
        </>
      )}
    </Popover>
  );
}
