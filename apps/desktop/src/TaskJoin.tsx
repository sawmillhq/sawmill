// "Add to a task" in a conversation with an agent that works on none:
// put it on one of the workspace's open tasks, at one of its open steps,
// or make a task of it (tasks-design.md, "When there is a task"). The
// Rust side does it (`chat_join_task`).
import { ListChecks, ListPlus, Plus } from "lucide-react";
import { joinable } from "./activity.ts";
import type { OnTask, TaskSummary } from "./api.ts";
import { Popover } from "./Popover.tsx";

export function TaskJoin({ tasks, onJoin }: { tasks: TaskSummary[]; onJoin: (on: OnTask | null) => void }) {
  const steps = joinable(tasks);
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
          {steps.length > 0 && <div className="menu-separator" role="separator" />}
          {steps.map(({ on, title, step }) => (
            <button
              key={`${on.task}\n${on.step}`}
              role="menuitem"
              className="menu-item chat-picker-item"
              onClick={() => {
                close();
                onJoin(on);
              }}
            >
              <span className="menu-check">
                <ListChecks size={14} />
              </span>
              <span className="menu-label">
                {title}
                {step && <span className="muted small">{step}</span>}
              </span>
            </button>
          ))}
        </>
      )}
    </Popover>
  );
}
