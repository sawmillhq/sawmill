// Over a task's page in Work's main pane, when the task has no
// conversation on this device (tasks-design.md, "The task"): how to start
// one. With a conversation, the page is beside that, or its top leads back.
import { MessageSquarePlus } from "lucide-react";
import { whoName } from "./activity.ts";
import type { ProjectSummary, TaskSummary } from "./api.ts";

interface TaskStartProps {
  /** A task of the workspace at hand, without a conversation on this device. */
  task: TaskSummary;
  projects: ProjectSummary[];
  onNewChat: (start: { agent: string | null; task: string }) => void;
}

export function TaskStart({ task, projects, onNewChat }: TaskStartProps) {
  return (
    <p className="task-start small" role="note">
      <span className="muted">This task has no conversation on this device.</span>
      <button className="button chat-task-button" onClick={() => onNewChat({ agent: task.project, task: task.id })}>
        <MessageSquarePlus size={14} aria-hidden /> New chat with {whoName(projects, { agent: task.project })}
      </button>
    </p>
  );
}
